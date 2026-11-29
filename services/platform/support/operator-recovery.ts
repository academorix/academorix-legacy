import { createHash } from "node:crypto";

import { withGlobal } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { identity, notifications } from "~encore/clients";

import { coded, guard } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { operatorWith } from "./authority";
import { idempotencyStore } from "./cache";
import { OperatorRosterRow } from "./entities";
import { logOperatorAction } from "./operator-console";
import { getOrm } from "./orm";
import { operatorReason } from "./settings-read";

/*
 * Operator recovery in Ops (ACA-2707; the requests and their rules live in identity,
 * identity/operator-recovery.ts). An operator who can use none of their second factors asks for
 * recovery after the email link; here the operators holding `platform_config` see the requests and
 * decide them:
 *
 *   GET /support/operator/recovery-requests                 `platform_config` (anyone else: not_found)
 *   PUT /support/operator/recovery-requests/:id/decision    `platform_config` + a second factor proved
 *                                                           in the last few minutes + a reason
 *
 * Identity checks again (the roster capability, the deciding session's fresh factor, never one's
 * own request, the waiting period) and records every step; this side also writes the operator
 * trail (the requester's name and the reason, never an address or a factor). An approval only lets
 * the requester's next sign-in enrol a new factor: it grants no operator authority.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

export interface RecoveryRequestView {
  id: string;
  status: "pending" | "approved" | "declined" | "used" | "lapsed";
  requesterId: string;
  requesterName: string;
  createdAt: string;
  waitUntil: string;
  decidedAt: string | null;
  usableUntil: string | null;
  /** Presentation only (the server decides again): this operator may approve or decline it now. */
  canApprove: boolean;
  canDecline: boolean;
}

/** `GET /support/operator/recovery-requests` — open and recent requests, newest first. */
export const operatorRecoveryRequests = api(
  { expose: true, auth: true, method: "GET", path: "/support/operator/recovery-requests" },
  async (): Promise<{ requests: RecoveryRequestView[] }> =>
    guard(async () => {
      const a = await operatorWith("platform_config");
      const { requests } = await identity.listOperatorRecovery();
      const now = Date.now();
      return {
        requests: requests.map((r) => {
          const mine = r.requesterId === a.userID;
          const pending = r.status === "pending";
          return {
            id: r.id,
            status: r.status,
            requesterId: r.requesterId,
            requesterName: r.requesterName,
            createdAt: r.createdAt,
            waitUntil: r.waitUntil,
            decidedAt: r.decidedAt,
            usableUntil: r.usableUntil,
            canApprove: pending && !mine && Date.parse(r.waitUntil) <= now,
            canDecline: pending && !mine,
          };
        }),
      };
    }),
);

/**
 * `PUT /support/operator/recovery-requests/:id/decision` — approve or decline one request, with a
 * reason. The roster capability first (not_found without it), then the fresh second factor
 * (`operator_step_up_required`: Ops asks "Confirm it's you" and sends the same request again).
 */
export const decideOperatorRecovery = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/support/operator/recovery-requests/:id/decision",
  },
  async (
    req: Idem & { id: string; decision: "approve" | "decline"; reason: string },
  ): Promise<{ status: string }> =>
    guard(async () => {
      const a = await operatorWith("platform_config", { stepUp: true });
      if (req.decision !== "approve" && req.decision !== "decline")
        throw coded.invalidArgument(
          "support_recovery_decision_invalid",
          "decision must be approve or decline",
        );
      const reason = await operatorReason(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `decideOperatorRecovery:${a.userID}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const r = await identity.decideOperatorRecovery({
            requestId: req.id,
            decision: req.decision,
            approverId: a.userID,
            approverSecondFactor: a.secondFactor ?? null,
            approverSecondFactorAt: a.secondFactorAt ?? null,
            approverActingFor: !!a.actingFor,
          });
          const { requests } = await identity.listOperatorRecovery();
          const name = requests.find((x) => x.id === req.id)?.requesterName ?? "";
          await logOperatorAction(
            a,
            null,
            req.decision === "approve"
              ? "operator.recovery_approved"
              : "operator.recovery_declined",
            `${name || "an operator"}: second-factor recovery ${req.decision === "approve" ? "approved" : "declined"} — ${reason}`,
          );
          return { status: r.status };
        },
      );
    }),
);

/** Pure: the approvers' notice (no requester address, no factor, no link that signs in). */
export function approverNotice(locale: string | null): { subject: string; body: string } {
  return locale === "ar"
    ? {
        subject: "طلب استعادة عامل تحقق ثانٍ في Academorix Ops",
        body: "طلب أحد المشغّلين استعادة الوصول لأنه لا يستطيع استخدام أي من عوامل التحقق الثاني. تحقّق منه بطريقة أخرى قبل الموافقة. يمكن الموافقة بعد انتهاء فترة الانتظار من صفحة طلبات الاستعادة في Ops.",
      }
    : {
        subject: "Second-factor recovery requested in Academorix Ops",
        body: "An operator asked for recovery because they can't use any of their second factors. Check with them another way before approving. It can be approved after the waiting period, from Recovery requests in Ops.",
      };
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Internal (identity, when a request is made): email every operator holding `platform_config`,
 * except the requester. Best effort: a failure is logged (no address) and never fails the request.
 */
export const notifyRecoveryApprovers = api(
  { expose: false, method: "POST", path: "/internal/support/operator-recovery/notify" },
  async (req: { requestId: string; requesterId: string }): Promise<{ notified: number }> =>
    guard(async () => {
      const rows = await withGlobal(await getOrm(), (em) => em.find(OperatorRosterRow, {}));
      const approvers = rows
        .filter((r) => r.capabilities.includes("platform_config"))
        .map((r) => String(r.userId))
        .filter((id) => id !== req.requesterId);
      if (approvers.length === 0) return { notified: 0 };
      const { contacts } = await identity.supportContacts({ userIds: approvers });
      let notified = 0;
      for (const c of contacts) {
        const n = approverNotice(c.locale);
        try {
          await notifications.sendTransactionalEmail({
            to: c.email,
            subject: n.subject,
            html: `<p>${escapeHtml(n.body)}</p>`,
            text: n.body,
            idempotencyKey: createHash("sha256")
              .update(`operator-recovery:${req.requestId}:approver:${c.userId}`)
              .digest("hex"),
          });
          notified++;
        } catch (e) {
          warn("support: recovery approver email not sent", {
            error: e instanceof Error ? e.name : "error",
          });
        }
      }
      return { notified };
    }),
);
