import { toPublicId, tryFromPublicId, uuidv7 } from "@academorix/db";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { support } from "~encore/clients";

import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { hasFreshStrongSecondFactor } from "../../../../../../platform/service-kit/step-up";
import { db } from "../../../database/database";
import {
  FACTOR_RESET_OPEN_MS,
  factorResetAskVerdict,
  factorResetDecisionVerdict,
  factorResetStatusNow,
  factorResetStatusOf,
  type FactorResetAskRefusal,
  type FactorResetDecision,
  type FactorResetRefusal,
  type FactorResetStatus,
} from "./operator-factor-reset-rule";
import {
  resetOperatorFactorIn,
  tellFactorsRemoved,
  type OperatorFactorResetResult,
} from "../../operator/actions/operator-factor-reset.action";
import { asSecondFactor } from "../functions/second-factor.function";
import {
  recordSecurityEvent,
  recordSecurityEventIn,
} from "../../security/services/security-events-store.service";

/*
 * "Reset second step" on the Ops roster (ACA-2707 wave 0; rules in operator-factor-reset-rule.ts,
 * migration 46). Internal only: the Support Service's Ops endpoints (support/operator-factor-reset.ts
 * and `resetOperatorFactor` in support/ops-platform.ts) check the roster capability and the fresh
 * second factor first and pass the acting operator's own facts from their AuthData; identity reads
 * the roster again, checks freshness, self, single approver and the state itself, records every step
 * (refusals included) as a security event in the Ops realm, and clears the target's factors in the
 * same transaction as the approval.
 *
 *   ask       an operator holding `roster` asks for someone else on the roster (asking again while
 *             one is pending for that operator returns it)
 *   list      pending and recent requests (Ops' approvers' view)
 *   decide    approve / decline (another operator holding `roster` or `platform_config`), or cancel
 *             (the asker withdraws their own pending request)
 */

export interface FactorResetRequestWire {
  id: string;
  status: FactorResetStatus;
  targetId: string;
  targetName: string;
  requestedById: string;
  requestedByName: string;
  /** The asker's reason (operator free text, shown to the approvers). */
  reason: string;
  createdAt: string;
  /** It can be approved until this time (ISO); pending after it reads as lapsed. */
  expiresAt: string;
  decidedById: string | null;
  decidedAt: string | null;
}

interface Row {
  id: string;
  target_user_id: string;
  requested_by_user_id: string;
  reason: string;
  status: string;
  created_at: Date;
  expires_at: Date;
  decided_by: string | null;
  decided_at: Date | null;
  target_name: string | null;
  requested_by_name: string | null;
}

const OPS_REALM = { kind: "ops", id: null } as const;

const SELECT_ROWS = `
  SELECT r.id::text AS id, r.target_user_id, r.requested_by_user_id, r.reason, r.status,
         r.created_at, r.expires_at, r.decided_by, r.decided_at,
         t.name AS target_name, q.name AS requested_by_name
  FROM operator_factor_reset_requests r
  JOIN "user" t ON t.id = r.target_user_id
  JOIN "user" q ON q.id = r.requested_by_user_id`;

const wireOf = (r: Row): FactorResetRequestWire => ({
  id: r.id,
  status: factorResetStatusOf(r.status),
  targetId: toPublicId("user", r.target_user_id),
  targetName: r.target_name ?? "",
  requestedById: toPublicId("user", r.requested_by_user_id),
  requestedByName: r.requested_by_name ?? "",
  reason: r.reason,
  createdAt: new Date(r.created_at).toISOString(),
  expiresAt: new Date(r.expires_at).toISOString(),
  decidedById: r.decided_by,
  decidedAt: r.decided_at ? new Date(r.decided_at).toISOString() : null,
});

async function rowById(id: string): Promise<Row | null> {
  return db.rawQueryRow<Row>(`${SELECT_ROWS} WHERE r.id = $1::uuid`, id).catch(() => null);
}

/** The stored row as it reads now; a pending request past `expires_at` is recorded as lapsed. */
async function settle(row: Row, now = Date.now()): Promise<Row> {
  const status = factorResetStatusNow({
    status: factorResetStatusOf(row.status),
    expiresAt: row.expires_at,
    now,
  });
  if (status !== "lapsed" || row.status === "lapsed") return row;
  const moved = await db.queryRow<{ id: string }>`
    UPDATE operator_factor_reset_requests SET status = 'lapsed'
    WHERE id = ${row.id}::uuid AND status = 'pending' AND expires_at <= now()
    RETURNING id::text AS id`;
  if (moved)
    await recordSecurityEvent({
      action: "operator_factor_reset.lapsed",
      subjectId: toPublicId("user", row.target_user_id),
      realm: OPS_REALM,
      details: { request: row.id },
    });
  return { ...row, status: "lapsed" };
}

async function rosterOf(userId: string): Promise<{ operator: boolean; capabilities: string[] }> {
  try {
    const r = await support.isOperator({ userId });
    return { operator: r.operator, capabilities: r.capabilities };
  } catch (e) {
    warn("operator factor reset: roster unavailable; treating the account as not an operator", {
      error: e instanceof Error ? e.name : "error",
    });
    return { operator: false, capabilities: [] };
  }
}

/** The acting operator's own session facts, as the Support Service read them from their AuthData. */
interface ActorFacts {
  secondFactor: string | null;
  secondFactorAt: string | null;
  actingFor: boolean;
}

const factorFresh = (f: ActorFacts): boolean =>
  !f.actingFor &&
  hasFreshStrongSecondFactor({
    secondFactor: asSecondFactor(f.secondFactor),
    secondFactorAt: f.secondFactorAt,
    actingFor: null,
  });

const ASK_REFUSALS: Record<FactorResetAskRefusal, () => Error> = {
  not_allowed: () => coded.notFound("support_operator_not_found", "operator not found"),
  stale_factor: () =>
    coded.permissionDenied(
      "identity_factor_reset_stale_factor",
      "confirm your own second factor first",
    ),
  self: () =>
    coded.failedPrecondition(
      "support_you_cannot_reset_your_own_second",
      "You can't reset your own second factor. Ask another operator with roster access.",
    ),
  not_operator: () => coded.notFound("support_operator_not_found", "operator not found"),
};

const DECISION_REFUSALS: Record<FactorResetRefusal, () => Error> = {
  not_allowed: () => coded.notFound("identity_factor_reset_not_found", "reset request not found"),
  stale_factor: () =>
    coded.permissionDenied(
      "identity_factor_reset_stale_factor",
      "confirm your own second factor first",
    ),
  self: () =>
    coded.permissionDenied(
      "identity_factor_reset_self",
      "you can't decide the reset of your own second factor",
    ),
  single_approver: () =>
    coded.permissionDenied(
      "identity_factor_reset_single_approver",
      "you asked for this reset; another operator must approve or decline it",
    ),
  not_pending: () =>
    coded.failedPrecondition(
      "identity_factor_reset_not_pending",
      "this reset request was already decided, withdrawn or has lapsed",
    ),
  not_operator: () => coded.notFound("support_operator_not_found", "operator not found"),
};

/**
 * Internal: ask for another operator's factors to be cleared. Returns the pending request for that
 * operator if there is one (`created: false`), else a new one.
 */
export const askOperatorFactorReset = api(
  { expose: false, method: "POST", path: "/internal/identity/operator-factor-reset/ask" },
  async (
    req: ActorFacts & { targetId: string; askerId: string; reason: string },
  ): Promise<{ request: FactorResetRequestWire; created: boolean }> =>
    guard(async () => {
      const askerUuid = tryFromPublicId("user", req.askerId);
      const targetUuid = tryFromPublicId("user", req.targetId);
      if (!askerUuid || !targetUuid)
        throw coded.notFound("support_operator_not_found", "operator not found");
      const reason = req.reason.trim();
      if (!reason)
        throw coded.invalidArgument("support_reason_is_required", "a reason is required");
      const [asker, target] = await Promise.all([rosterOf(req.askerId), rosterOf(req.targetId)]);
      const verdict = factorResetAskVerdict({
        askerId: req.askerId,
        targetId: req.targetId,
        askerHasRoster: asker.operator && asker.capabilities.includes("roster"),
        askerFactorFresh: factorFresh(req),
        targetOnRoster: target.operator,
      });
      if (!verdict.ok) {
        await recordSecurityEvent({
          action: "operator_factor_reset.refused",
          actorId: req.askerId,
          subjectId: target.operator ? req.targetId : null,
          realm: OPS_REALM,
          details: { decision: "ask", reason: verdict.refusal },
        });
        throw ASK_REFUSALS[verdict.refusal]();
      }
      const open = await db.rawQueryRow<Row>(
        `${SELECT_ROWS} WHERE r.target_user_id = $1 AND r.status = 'pending'
         ORDER BY r.created_at DESC LIMIT 1`,
        targetUuid,
      );
      if (open) {
        const now = await settle(open);
        if (now.status === "pending") return { request: wireOf(now), created: false };
      }
      const id = uuidv7();
      const created = await db.queryRow<{ id: string }>`
        INSERT INTO operator_factor_reset_requests
          (id, target_user_id, requested_by_user_id, reason, status, expires_at)
        VALUES (${id}, ${targetUuid}, ${askerUuid}, ${reason}, 'pending',
                now() + make_interval(secs => ${FACTOR_RESET_OPEN_MS / 1000}))
        ON CONFLICT DO NOTHING
        RETURNING id::text AS id`;
      // Another ask for the same operator won the race: answer with that one.
      const row = created
        ? await rowById(created.id)
        : await db.rawQueryRow<Row>(
            `${SELECT_ROWS} WHERE r.target_user_id = $1 AND r.status = 'pending'
             ORDER BY r.created_at DESC LIMIT 1`,
            targetUuid,
          );
      if (!row) throw coded.aborted("identity_factor_reset_retry", "try again");
      if (created)
        await recordSecurityEvent({
          action: "operator_factor_reset.requested",
          actorId: req.askerId,
          subjectId: req.targetId,
          realm: OPS_REALM,
          details: { request: row.id },
        });
      return { request: wireOf(row), created: !!created };
    }),
);

/** Internal: pending and recent requests (30 days), newest first. */
export const listOperatorFactorResets = api(
  { expose: false, method: "POST", path: "/internal/identity/operator-factor-reset/list" },
  async (): Promise<{ requests: FactorResetRequestWire[] }> =>
    guard(async () => {
      const rows = await db.rawQueryAll<Row>(
        `${SELECT_ROWS} WHERE r.status = 'pending' OR r.created_at > now() - interval '30 days'
         ORDER BY r.created_at DESC LIMIT 100`,
      );
      const settled = await Promise.all(rows.map((r) => settle(r)));
      return { requests: settled.map(wireOf) };
    }),
);

export interface FactorResetDecisionResult {
  request: FactorResetRequestWire;
  /** What the approval cleared (null for a decline or a withdrawal). */
  reset: OperatorFactorResetResult | null;
}

const DECIDED_STATUS: Record<FactorResetDecision, "approved" | "declined" | "cancelled"> = {
  approve: "approved",
  decline: "declined",
  cancel: "cancelled",
};

const DECIDED_EVENT = {
  approve: "operator_factor_reset.approved",
  decline: "operator_factor_reset.declined",
  cancel: "operator_factor_reset.cancelled",
} as const;

/**
 * Internal: approve, decline or withdraw one request. An approval clears the target's factors in
 * the same transaction that records it (`resetOperatorFactorIn`); the Support Service then reopens
 * the target's enrolment window and writes the operator trail.
 */
export const decideOperatorFactorReset = api(
  { expose: false, method: "POST", path: "/internal/identity/operator-factor-reset/decide" },
  async (
    req: ActorFacts & { requestId: string; decision: FactorResetDecision; deciderId: string },
  ): Promise<FactorResetDecisionResult> =>
    guard(async () => {
      if (!tryFromPublicId("user", req.deciderId))
        throw coded.notFound("identity_factor_reset_not_found", "reset request not found");
      if (req.decision !== "approve" && req.decision !== "decline" && req.decision !== "cancel")
        throw coded.invalidArgument(
          "support_factor_reset_decision_invalid",
          "decision must be approve, decline or cancel",
        );
      const found = await rowById(req.requestId);
      if (!found)
        throw coded.notFound("identity_factor_reset_not_found", "reset request not found");
      const current = await settle(found);
      const targetId = toPublicId("user", current.target_user_id);
      const [decider, target] = await Promise.all([rosterOf(req.deciderId), rosterOf(targetId)]);
      const verdict = factorResetDecisionVerdict({
        decision: req.decision,
        status: factorResetStatusOf(current.status),
        requestedBy: toPublicId("user", current.requested_by_user_id),
        targetId,
        deciderId: req.deciderId,
        deciderCapabilities: decider.operator ? decider.capabilities : [],
        deciderFactorFresh: factorFresh(req),
        targetOnRoster: target.operator,
        expiresAt: current.expires_at,
        now: Date.now(),
      });
      if (!verdict.ok) {
        await recordSecurityEvent({
          action: "operator_factor_reset.refused",
          actorId: req.deciderId,
          subjectId: targetId,
          realm: OPS_REALM,
          details: { request: current.id, decision: req.decision, reason: verdict.refusal },
        });
        throw DECISION_REFUSALS[verdict.refusal]();
      }
      const tx = await db.begin();
      let reset: OperatorFactorResetResult | null = null;
      try {
        const decided = await tx.queryRow<{ id: string }>`
          UPDATE operator_factor_reset_requests
          SET status = ${DECIDED_STATUS[req.decision]}, decided_by = ${req.deciderId},
              decided_at = now()
          WHERE id = ${current.id}::uuid AND status = 'pending' AND expires_at > now()
          RETURNING id::text AS id`;
        // Another decision, or the lapse, got there first.
        if (!decided) throw DECISION_REFUSALS.not_pending();
        if (req.decision === "approve")
          reset = await resetOperatorFactorIn(tx, current.target_user_id);
        await recordSecurityEventIn(tx, {
          action: DECIDED_EVENT[req.decision],
          actorId: req.deciderId,
          subjectId: targetId,
          realm: OPS_REALM,
          details: {
            request: current.id,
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
      if (reset) await tellFactorsRemoved(current.target_user_id, reset, `reset:${current.id}`);
      const after = await rowById(current.id);
      if (!after) throw coded.aborted("identity_factor_reset_retry", "try again");
      return { request: wireOf(after), reset };
    }),
);
