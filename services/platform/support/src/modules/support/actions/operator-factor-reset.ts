import { api, type Header } from "encore.dev/api";
import { info, warn } from "encore.dev/log";
import { identity } from "~encore/clients";

import type { AuthData } from "../../../../../service-kit/auth-data";
import { coded, guard } from "../../../../../service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../service-kit/idempotency";
import { capabilitiesOf, operatorWithAny } from "../../operator_roster/services/authority.service";
import { idempotencyStore } from "../../../infra/cache";
import { reopenEnrolment } from "../../support_access/actions/internal.action";
import { logOperatorAction } from "./operator-console.action";
import { emailOperators, operatorsHolding } from "./operator-recovery";
import { operatorReason } from "../../support_chat/services/settings-read.service";

/*
 * "Reset second step" on the Ops roster (ACA-2707 wave 0; the requests and their rules live in
 * identity, identity/operator-factor-reset-requests.ts). Clearing another operator's second factors
 * takes two operators:
 *
 *   PUT /support/operator/roster/:userId/reset-factor        ask (`roster` + a fresh factor + a
 *                                                            reason; ops-platform.ts)
 *   GET /support/operator/factor-resets                      pending and recent requests
 *                                                            (`roster` or `platform_config`)
 *   PUT /support/operator/factor-resets/:id/decision         approve / decline (ANOTHER operator
 *                                                            holding `roster` or `platform_config`,
 *                                                            a fresh factor, a reason) or cancel
 *                                                            (the asker withdraws their own)
 *
 * Identity checks everything again (the roster capability, the fresh factor, never the asker, never
 * the target, the state), records every step and clears the target's factors in the approving
 * transaction. Here the approval reopens the target's enrolment window (7 days, `reopenEnrolment`)
 * and every step is written to the operator trail (names and reasons, never an address or a factor).
 * Anyone holding neither capability gets `not_found`, as for every operator route.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

/** Spelled out for Encore's parser; the same words as identity's FactorResetStatus. */
export type OperatorFactorResetStatus =
  | "pending"
  | "approved"
  | "declined"
  | "cancelled"
  | "lapsed";

export interface OperatorFactorResetView {
  id: string;
  status: OperatorFactorResetStatus;
  targetId: string;
  targetName: string;
  requestedById: string;
  requestedByName: string;
  /** The asker's reason. */
  reason: string;
  createdAt: string;
  /** It can be approved until this time (ISO). */
  expiresAt: string;
  decidedAt: string | null;
  /** Presentation only (the server decides again): this operator may approve / decline it now. */
  canApprove: boolean;
  canDecline: boolean;
  /** Presentation only: this operator asked for it and may withdraw it now. */
  canCancel: boolean;
}

interface FactorResetWire {
  id: string;
  status: OperatorFactorResetStatus;
  targetId: string;
  targetName: string;
  requestedById: string;
  requestedByName: string;
  reason: string;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
}

const APPROVERS = ["roster", "platform_config"] as const;

/** Pure: what this operator may do with a request now (presentation; identity decides again). */
export function factorResetActions(
  r: { status: OperatorFactorResetStatus; targetId: string; requestedById: string },
  viewer: { userId: string; capabilities: readonly string[] },
): { canApprove: boolean; canDecline: boolean; canCancel: boolean } {
  const pending = r.status === "pending";
  const second =
    pending &&
    viewer.userId !== r.requestedById &&
    viewer.userId !== r.targetId &&
    viewer.capabilities.some((c) => (APPROVERS as readonly string[]).includes(c));
  return {
    canApprove: second,
    canDecline: second,
    canCancel:
      pending && viewer.userId === r.requestedById && viewer.capabilities.includes("roster"),
  };
}

export function factorResetView(
  r: FactorResetWire,
  viewer: { userId: string; capabilities: readonly string[] },
): OperatorFactorResetView {
  return {
    id: r.id,
    status: r.status,
    targetId: r.targetId,
    targetName: r.targetName,
    requestedById: r.requestedById,
    requestedByName: r.requestedByName,
    reason: r.reason,
    createdAt: r.createdAt,
    expiresAt: r.expiresAt,
    decidedAt: r.decidedAt,
    ...factorResetActions(r, viewer),
  };
}

/** Pure: the second operators' notice (no name, no address, no factor, no link that signs in). */
export function factorResetApproverNotice(locale: string | null): {
  subject: string;
  body: string;
} {
  return locale === "ar"
    ? {
        subject: "مطلوب مشغّل ثانٍ لإعادة ضبط خطوة التحقق الثانية في أكاديموريكس Ops",
        body: "طلب أحد المشغّلين إعادة ضبط خطوة التحقق الثانية لمشغّل آخر (مفاتيح المرور وتطبيق المصادقة والرموز الاحتياطية). يحتاج الطلب إلى موافقة مشغّل ثانٍ خلال 24 ساعة. تحقّق من السبب مع المشغّل المعني بطريقة أخرى قبل الموافقة في Ops.",
      }
    : {
        subject: "A second operator is needed to reset a second step in Academorix Ops",
        body: "An operator asked to reset another operator's second step (their passkeys, authenticator app and backup codes). It needs a second operator's approval within 24 hours. Check the reason with the operator concerned another way before approving it in Ops.",
      };
}

/**
 * Ask for another operator's factors to be cleared (the caller already passed `roster` and the
 * fresh factor in `resetOperatorFactor`). A new request is written to the trail and the possible
 * second operators are emailed; asking again while one is pending returns it.
 */
export async function askFactorReset(
  a: AuthData,
  targetId: string,
  reason: string,
): Promise<OperatorFactorResetView> {
  const r = await identity.askOperatorFactorReset({
    targetId,
    askerId: a.userID,
    reason,
    secondFactor: a.secondFactor ?? null,
    secondFactorAt: a.secondFactorAt ?? null,
    actingFor: !!a.actingFor,
  });
  if (r.created) {
    await logOperatorAction(
      a,
      null,
      "operator.factor_reset_requested",
      `${r.request.targetName || targetId}: second-step reset asked for, waiting for a second operator — ${reason}`,
    );
    await emailOperators(
      await operatorsHolding(APPROVERS, [a.userID, targetId]),
      factorResetApproverNotice,
      `operator-factor-reset:${r.request.id}:approver`,
    ).catch((e: unknown) =>
      warn("support: factor reset approvers not notified", {
        error: e instanceof Error ? e.name : "error",
      }),
    );
    info("support: operator asked to reset another operator's second factor", {
      operator: a.userID,
      target: targetId,
    });
  }
  return factorResetView(r.request, {
    userId: a.userID,
    capabilities: await capabilitiesOf(a.userID),
  });
}

/** `GET /support/operator/factor-resets` — pending and recent reset requests, newest first. */
export const operatorFactorResets = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/factor-resets",
  },
  async (): Promise<{ requests: OperatorFactorResetView[] }> =>
    guard(async () => {
      const a = await operatorWithAny(APPROVERS);
      const [{ requests }, capabilities] = await Promise.all([
        identity.listOperatorFactorResets(),
        capabilitiesOf(a.userID),
      ]);
      const viewer = { userId: a.userID, capabilities };
      return { requests: requests.map((r) => factorResetView(r, viewer)) };
    }),
);

export interface OperatorFactorResetDecisionResult {
  status: OperatorFactorResetStatus;
  /**
   * An approval reopened the target's 7-day set-up window. False for a decline or a withdrawal, and
   * when the roster write failed after identity cleared the factors (ask again and approve to reopen).
   */
  enrolmentReopened: boolean;
  /** What an approval cleared (null for a decline or a withdrawal). */
  reset: {
    totpRemoved: boolean;
    passkeysRemoved: number;
    backupCodesRemoved: number;
    sessionsEnded: number;
  } | null;
}

const TRAIL = {
  approve: "operator.factor_reset",
  decline: "operator.factor_reset_declined",
  cancel: "operator.factor_reset_cancelled",
} as const;

/**
 * `PUT /support/operator/factor-resets/:id/decision` — approve, decline or withdraw one request,
 * with a reason. A capability first (`not_found` without `roster` or `platform_config`), then the
 * fresh second factor (`operator_step_up_required`: Ops asks "Confirm it's you" and sends the same
 * request again); identity refuses the asker approving (single approver) and the target deciding.
 */
export const decideOperatorFactorReset = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/support/operator/factor-resets/:id/decision",
  },
  async (
    req: Idem & { id: string; decision: "approve" | "decline" | "cancel"; reason: string },
  ): Promise<OperatorFactorResetDecisionResult> =>
    guard(async () => {
      const a = await operatorWithAny(APPROVERS, { stepUp: true });
      if (req.decision !== "approve" && req.decision !== "decline" && req.decision !== "cancel")
        throw coded.invalidArgument(
          "support_factor_reset_decision_invalid",
          "decision must be approve, decline or cancel",
        );
      const reason = await operatorReason(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `decideOperatorFactorReset:${a.userID}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const r = await identity.decideOperatorFactorReset({
            requestId: req.id,
            decision: req.decision,
            deciderId: a.userID,
            secondFactor: a.secondFactor ?? null,
            secondFactorAt: a.secondFactorAt ?? null,
            actingFor: !!a.actingFor,
          });
          const target = r.request.targetName || r.request.targetId;
          // Back to "invited, not yet enrolled": they sign in with the Ops email link and may set
          // up a new factor for 7 days. Identity has already cleared every factor and session, so
          // a failed write here must still reach the trail (asking again and approving reopens it).
          const enrolmentReopened =
            r.request.status === "approved"
              ? await reopenEnrolment(r.request.targetId).catch((e: unknown) => {
                  warn("support: enrolment window not reopened after a factor reset approval", {
                    error: e instanceof Error ? e.name : "error",
                  });
                  return false;
                })
              : false;
          await logOperatorAction(
            a,
            null,
            TRAIL[req.decision],
            req.decision === "approve"
              ? `${target}: two-step, passkeys and backup codes cleared, asked by ${r.request.requestedByName || "another operator"}${enrolmentReopened ? "" : " (the set-up window did not open: ask for the reset again)"} — ${reason}`
              : req.decision === "decline"
                ? `${target}: second-step reset declined — ${reason}`
                : `${target}: second-step reset withdrawn — ${reason}`,
          );
          info("support: operator factor reset decided", {
            operator: a.userID,
            target: r.request.targetId,
            decision: req.decision,
          });
          return {
            status: r.request.status,
            enrolmentReopened,
            reset: r.reset
              ? {
                  totpRemoved: r.reset.totpRemoved,
                  passkeysRemoved: r.reset.passkeysRemoved,
                  backupCodesRemoved: r.reset.backupCodesRemoved,
                  sessionsEnded: r.reset.sessionsEnded,
                }
              : null,
          };
        },
      );
    }),
);
