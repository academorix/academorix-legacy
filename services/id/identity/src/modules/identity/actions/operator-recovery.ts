import { fromPublicId, toPublicId, tryFromPublicId, uuidv7 } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { support } from "~encore/clients";

import { caller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../../platform/service-kit/idempotency";
import { hasFreshStrongSecondFactor } from "../../../../../../platform/service-kit/step-up";
import { idempotencyStore } from "../../../infra/cache";
import { db } from "../../../database/database";
import {
  RECOVERY_USABLE_MS,
  RECOVERY_WAIT_HOURS_MAX,
  RECOVERY_WAIT_HOURS_MIN,
  RECOVERY_WAIT_SETTING,
  recoveryCancellable,
  recoveryDecisionVerdict,
  recoveryLetsSessionEnrol,
  recoveryStatusNow,
  recoveryStatusOf,
  recoveryWaitHours,
  type RecoveryRefusal,
  type RecoveryStatus,
} from "./operator-recovery-rule";
import {
  resetOperatorFactorIn,
  tellFactorsRemoved,
  type OperatorFactorResetResult,
} from "../../operator/actions/operator-factor-reset.action";
import { platformInteger } from "../functions/platform-settings.function";
import { recordAccountChange } from "./account-change";
import { notifyRequester } from "./recovery-notice";
import { asSecondFactor } from "../functions/second-factor.function";
import {
  recordSecurityEvent,
  recordSecurityEventIn,
} from "../../security/services/security-events-store.service";
import { sessionIdOf } from "./session-ref";

/*
 * Operator recovery (ACA-2707; rules in operator-recovery-rule.ts, migration 38):
 *
 *   GET  /identity/me/operator-recovery      the caller's own latest request, if any, and whether
 *                                             THIS session may enrol a new factor with it
 *   POST /identity/me/operator-recovery      ask for recovery ("Can't use any of these?" after the
 *                                             Ops email link); asking again returns the open one
 *   POST /identity/me/operator-recovery/cancel   withdraw one's own pending request (ACA-2707 w0)
 *   internal list / decide                   for the Support Service's Ops endpoints
 *                                             (support/operator-recovery.ts), which check the
 *                                             roster capability `platform_config` and a fresh
 *                                             second factor first; decide checks both again here
 *
 * Asking restores nothing and grants nothing. Only an operator on the roster may ask (anyone else
 * gets not_found, as for every operator surface). The wait is the platform setting
 * `identity.operatorRecovery.waitHours` (24 hours by default, never fewer). An approval clears the
 * requester's factors in the same transaction (operator-factor-reset.ts) and the Support Service
 * reopens their enrolment window, so the next sign-in can enrol even on an account that had a
 * factor it never proved (the wave 0 deadlock). The requester and every operator holding
 * `platform_config` (except the requester) are emailed, without any secret. Every step, refusals
 * included, is a security event in the Ops realm.
 */

export interface OperatorRecoveryWire {
  id: string;
  status: RecoveryStatus;
  createdAt: string;
  /** No approval before this time (ISO): the waiting period, shown to the requester. */
  waitUntil: string;
  decidedAt: string | null;
  /** An approval can be used until this time (ISO). */
  usableUntil: string | null;
}

export interface MyOperatorRecoveryResponse {
  /** The latest request (null: never asked). */
  request: OperatorRecoveryWire | null;
  /** This session may enrol a new passkey or authenticator app now (an approved request). */
  canEnrolNow: boolean;
  /** The waiting period in hours (24). */
  waitHours: number;
}

interface Row {
  id: string;
  user_id: string;
  status: string;
  created_at: Date;
  wait_until: Date;
  decided_by: string | null;
  decided_at: Date | null;
  usable_until: Date | null;
}

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);

const OPS_REALM = { kind: "ops", id: null } as const;

/** The wait before an approval, in hours (the platform setting, bounded to 24..168; unreadable: 24). */
export async function recoveryWaitHoursNow(): Promise<number> {
  return recoveryWaitHours(
    await platformInteger(RECOVERY_WAIT_SETTING, RECOVERY_WAIT_HOURS_MIN, {
      min: RECOVERY_WAIT_HOURS_MIN,
      max: RECOVERY_WAIT_HOURS_MAX,
    }),
  );
}

/** The stored row as it reads now; an unused approval past its window is recorded as lapsed. */
async function settle(row: Row, now = Date.now()): Promise<Row> {
  const status = recoveryStatusNow({
    status: recoveryStatusOf(row.status),
    usableUntil: row.usable_until,
    now,
  });
  if (status !== "lapsed" || row.status === "lapsed") return row;
  const moved = await db.queryRow<{ id: string }>`
    UPDATE operator_recovery_requests SET status = 'lapsed'
    WHERE id = ${row.id} AND status = 'approved' RETURNING id`;
  if (moved)
    await recordSecurityEvent({
      action: "operator_recovery.lapsed",
      subjectId: toPublicId("user", row.user_id),
      realm: OPS_REALM,
      details: { request: row.id },
    });
  return { ...row, status: "lapsed" };
}

const wireOf = (r: Row): OperatorRecoveryWire => ({
  id: r.id,
  status: recoveryStatusOf(r.status),
  createdAt: new Date(r.created_at).toISOString(),
  waitUntil: new Date(r.wait_until).toISOString(),
  decidedAt: iso(r.decided_at),
  usableUntil: iso(r.usable_until),
});

async function latestOf(userUuid: string): Promise<Row | null> {
  const row = await db.queryRow<Row>`
    SELECT id, user_id, status, created_at, wait_until, decided_by, decided_at, usable_until
    FROM operator_recovery_requests WHERE user_id = ${userUuid}
    ORDER BY created_at DESC LIMIT 1`;
  return row ? settle(row) : null;
}

async function onRosterNow(userId: string): Promise<{ operator: boolean; capabilities: string[] }> {
  try {
    const r = await support.isOperator({ userId });
    return { operator: r.operator, capabilities: r.capabilities };
  } catch (e) {
    warn("operator recovery: roster unavailable; treating the account as not an operator", {
      error: e instanceof Error ? e.name : "error",
    });
    return { operator: false, capabilities: [] };
  }
}

function ownCaller() {
  const a = caller();
  if (a.actingFor)
    throw coded.permissionDenied(
      "identity_not_available_in_support_session",
      "not available in a support session",
    );
  return a;
}

const notAvailable = () => coded.notFound("identity_operator_recovery_not_available", "not found");

/** `GET /identity/me/operator-recovery` — the caller's own request and whether they may enrol now. */
export const myOperatorRecovery = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/identity/me/operator-recovery",
    tags: ["personal"],
  },
  async (): Promise<MyOperatorRecoveryResponse> =>
    guard(async () => {
      const a = ownCaller();
      if (!(await onRosterNow(a.userID)).operator) throw notAvailable();
      const uid = fromPublicId("user", a.userID);
      const row = await latestOf(uid);
      const session = sessionIdOf(a)
        ? await db.queryRow<{ createdAt: Date }>`
            SELECT "createdAt" FROM session WHERE id = ${sessionIdOf(a)} AND "userId" = ${uid}`
        : null;
      const canEnrolNow =
        !!row &&
        !!session &&
        recoveryLetsSessionEnrol({
          status: recoveryStatusOf(row.status),
          decidedAt: row.decided_at,
          usableUntil: row.usable_until,
          sessionCreatedAt: session.createdAt,
          now: Date.now(),
        });
      return {
        request: row ? wireOf(row) : null,
        canEnrolNow,
        waitHours: await recoveryWaitHoursNow(),
      };
    }),
);

/**
 * `POST /identity/me/operator-recovery` — ask for recovery. Returns the open request when there is
 * one (pending or approved and usable), else makes a new pending one with the waiting period.
 */
export const requestOperatorRecovery = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/identity/me/operator-recovery",
    tags: ["personal"],
  },
  async (req: { idempotencyKey: Header<"Idempotency-Key"> }): Promise<OperatorRecoveryWire> =>
    guard(async () => {
      const a = ownCaller();
      if (!(await onRosterNow(a.userID)).operator) throw notAvailable();
      const uid = fromPublicId("user", a.userID);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `requestOperatorRecovery:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const open = await latestOf(uid);
          if (open && (open.status === "pending" || open.status === "approved"))
            return wireOf(open);
          const id = uuidv7();
          const waitSeconds = (await recoveryWaitHoursNow()) * 3_600;
          const created = await db.queryRow<Row>`
            INSERT INTO operator_recovery_requests (id, user_id, status, wait_until)
            VALUES (${id}, ${uid}, 'pending', now() + make_interval(secs => ${waitSeconds}))
            ON CONFLICT DO NOTHING
            RETURNING id, user_id, status, created_at, wait_until, decided_by, decided_at, usable_until`;
          // Another request of the same account won the race: answer with that one.
          const row = created ?? (await latestOf(uid));
          if (!row) throw coded.aborted("identity_operator_recovery_retry", "try again");
          if (created) {
            await recordSecurityEvent({
              action: "operator_recovery.requested",
              actorId: a.userID,
              realm: OPS_REALM,
              details: { request: row.id },
            });
            // ACA-2772: the request is an account change (`recovery.started` in the account-event
            // table): the security email in the account's language (the change, time, device, place
            // and "This wasn't me", which leads to Ops, where a pending request is withdrawn), the
            // push, the audit lines and the operator trail. The event above is the caller's.
            await recordAccountChange({
              event: "recovery.started",
              userUuid: uid,
              dedupe: row.id,
              details: { request: row.id },
            });
            await support
              .notifyRecoveryApprovers({ requestId: row.id, requesterId: a.userID })
              .catch((e: unknown) =>
                warn("operator recovery: approvers not notified", {
                  error: e instanceof Error ? e.name : "error",
                }),
              );
          }
          return wireOf(row);
        },
      );
    }),
);

/**
 * `POST /identity/me/operator-recovery/cancel` — withdraw one's own request while it is pending
 * (found the device again, or asked by mistake). Recorded (`operator_recovery.cancelled`); the
 * requester may ask again later. A request that was already decided can't be withdrawn.
 */
export const cancelMyOperatorRecovery = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/identity/me/operator-recovery/cancel",
    tags: ["personal"],
  },
  async (req: { idempotencyKey: Header<"Idempotency-Key"> }): Promise<OperatorRecoveryWire> =>
    guard(async () => {
      const a = ownCaller();
      if (!(await onRosterNow(a.userID)).operator) throw notAvailable();
      const uid = fromPublicId("user", a.userID);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `cancelOperatorRecovery:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const open = await latestOf(uid);
          if (!open || !recoveryCancellable(recoveryStatusOf(open.status)))
            throw REFUSALS.not_pending();
          const cancelled = await db.queryRow<Row>`
            UPDATE operator_recovery_requests SET status = 'cancelled', decided_by = ${a.userID},
                   decided_at = now()
            WHERE id = ${open.id} AND user_id = ${uid} AND status = 'pending'
            RETURNING id, user_id, status, created_at, wait_until, decided_by, decided_at, usable_until`;
          // An approver decided it a moment earlier.
          if (!cancelled) throw REFUSALS.not_pending();
          await recordSecurityEvent({
            action: "operator_recovery.cancelled",
            actorId: a.userID,
            realm: OPS_REALM,
            details: { request: cancelled.id },
          });
          return wireOf(cancelled);
        },
      );
    }),
);

export interface OperatorRecoveryListItem extends OperatorRecoveryWire {
  requesterId: string;
  requesterName: string;
  decidedBy: string | null;
}

/** Internal: the open and recent requests, newest first (the Support Service's Ops list). */
export const listOperatorRecovery = api(
  { expose: false, method: "POST", path: "/internal/identity/operator-recovery/list" },
  async (): Promise<{ requests: OperatorRecoveryListItem[] }> =>
    guard(async () => {
      const rows = await db.queryAll<Row & { name: string }>`
        SELECT r.id, r.user_id, r.status, r.created_at, r.wait_until, r.decided_by, r.decided_at,
               r.usable_until, u.name
        FROM operator_recovery_requests r JOIN "user" u ON u.id = r.user_id
        WHERE r.status IN ('pending', 'approved') OR r.created_at > now() - interval '30 days'
        ORDER BY r.created_at DESC LIMIT 100`;
      const settled = await Promise.all(
        rows.map(async (r) => ({ ...(await settle(r)), name: r.name })),
      );
      return {
        requests: settled.map((r) => ({
          ...wireOf(r),
          requesterId: toPublicId("user", r.user_id),
          requesterName: r.name,
          decidedBy: r.decided_by,
        })),
      };
    }),
);

const REFUSALS: Record<RecoveryRefusal, () => Error> = {
  not_allowed: () => coded.notFound("identity_operator_recovery_not_available", "not found"),
  stale_factor: () =>
    coded.permissionDenied(
      "identity_operator_recovery_stale_factor",
      "confirm your own second factor first",
    ),
  self: () =>
    coded.permissionDenied(
      "identity_operator_recovery_self",
      "you can't decide your own recovery request; another operator must",
    ),
  not_pending: () =>
    coded.failedPrecondition(
      "identity_operator_recovery_not_pending",
      "this request was already decided",
    ),
  waiting: () =>
    coded.failedPrecondition(
      "identity_operator_recovery_waiting",
      "the waiting period has not passed yet",
    ),
};

export interface OperatorRecoveryDecisionResult extends OperatorRecoveryWire {
  requesterId: string;
  /** What an approval cleared (null for a decline). */
  reset: OperatorFactorResetResult | null;
}

/**
 * Internal: approve or decline one request. The Support Service passes the deciding operator's
 * own facts from their AuthData (who, and their session's second factor); identity re-reads the
 * roster for `platform_config` and re-checks freshness, self-approval, the state and the waiting
 * period. A refusal is recorded too. An approval clears the requester's factors in the same
 * transaction; the Support Service then reopens their enrolment window until `usableUntil`.
 */
export const decideOperatorRecovery = api(
  { expose: false, method: "POST", path: "/internal/identity/operator-recovery/decide" },
  async (req: {
    requestId: string;
    decision: "approve" | "decline";
    approverId: string;
    approverSecondFactor: string | null;
    approverSecondFactorAt: string | null;
    approverActingFor: boolean;
  }): Promise<OperatorRecoveryDecisionResult> =>
    guard(async () => {
      if (!tryFromPublicId("user", req.approverId))
        throw coded.invalidArgument("identity_operator_recovery_not_available", "bad approver");
      const row = await db.queryRow<Row>`
        SELECT id, user_id, status, created_at, wait_until, decided_by, decided_at, usable_until
        FROM operator_recovery_requests WHERE id = ${req.requestId}`.catch(() => null);
      if (!row)
        throw coded.notFound("identity_operator_recovery_not_found", "recovery request not found");
      const current = await settle(row);
      const roster = await onRosterNow(req.approverId);
      const verdict = recoveryDecisionVerdict({
        decision: req.decision,
        status: recoveryStatusOf(current.status),
        requesterId: toPublicId("user", current.user_id),
        approverId: req.approverId,
        approverHasPlatformConfig:
          roster.operator && roster.capabilities.includes("platform_config"),
        approverFactorFresh:
          !req.approverActingFor &&
          hasFreshStrongSecondFactor({
            secondFactor: asSecondFactor(req.approverSecondFactor),
            secondFactorAt: req.approverSecondFactorAt,
            actingFor: null,
          }),
        waitUntil: current.wait_until,
        now: Date.now(),
      });
      if (!verdict.ok) {
        await recordSecurityEvent({
          action: "operator_recovery.refused",
          actorId: req.approverId,
          subjectId: toPublicId("user", current.user_id),
          realm: OPS_REALM,
          details: { request: current.id, decision: req.decision, reason: verdict.refusal },
        });
        throw REFUSALS[verdict.refusal]();
      }
      // One transaction: the decision, (for an approval) clearing the requester's factors, and the
      // record. An approval that could not clear them is not recorded as given, and the other way round.
      const tx = await db.begin();
      let decided: Row | null = null;
      let reset: OperatorFactorResetResult | null = null;
      try {
        decided =
          req.decision === "approve"
            ? await tx.queryRow<Row>`
                UPDATE operator_recovery_requests
                SET status = 'approved', decided_by = ${req.approverId}, decided_at = now(),
                    usable_until = now() + make_interval(secs => ${RECOVERY_USABLE_MS / 1000})
                WHERE id = ${current.id} AND status = 'pending' AND wait_until <= now()
                RETURNING id, user_id, status, created_at, wait_until, decided_by, decided_at, usable_until`
            : await tx.queryRow<Row>`
                UPDATE operator_recovery_requests
                SET status = 'declined', decided_by = ${req.approverId}, decided_at = now()
                WHERE id = ${current.id} AND status = 'pending'
                RETURNING id, user_id, status, created_at, wait_until, decided_by, decided_at, usable_until`;
        if (!decided) throw REFUSALS.not_pending();
        if (req.decision === "approve") reset = await resetOperatorFactorIn(tx, decided.user_id);
        await recordSecurityEventIn(tx, {
          action:
            req.decision === "approve"
              ? "operator_recovery.approved"
              : "operator_recovery.declined",
          actorId: req.approverId,
          subjectId: toPublicId("user", decided.user_id),
          realm: OPS_REALM,
          details: {
            request: decided.id,
            ...(reset
              ? {
                  totp: reset.totpRemoved,
                  passkeys: reset.passkeysRemoved,
                  backupCodes: reset.backupCodesRemoved,
                  sessions: reset.sessionsEnded,
                }
              : {}),
          },
        });
        await tx.commit();
      } catch (e) {
        await tx.rollback();
        throw e;
      }
      if (reset) await tellFactorsRemoved(decided.user_id, reset, `recovery:${decided.id}`);
      await notifyRequester(
        decided.user_id,
        decided.id,
        req.decision === "approve" ? "approved" : "declined",
        decided.usable_until ? new Date(decided.usable_until) : null,
      );
      return {
        ...wireOf(decided),
        requesterId: toPublicId("user", decided.user_id),
        reset,
      };
    }),
);
