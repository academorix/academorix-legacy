import { api, type Header } from "encore.dev/api";
import { info, warn } from "encore.dev/log";
import { identity } from "~encore/clients";

import { guard } from "../../../../../service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../service-kit/idempotency";
import { capabilitiesOf, operatorWith } from "../../operator_roster/services/authority.service";
import { idempotencyStore } from "../../../infra/cache";
import { emailOperators, operatorsHolding } from "./operator-recovery";
import { operatorReason } from "../../support_chat/services/settings-read.service";
import { logOperatorAction } from "../../operator_roster/services/trail.service";

/*
 * The Ops-assisted account merge (ACA-2777; the requests, their rules and the merge itself live in
 * identity: identity/account-merge-ops.ts, account-merge-rule.ts, account-merge-store.ts). For a
 * person who can't prove one of their two accounts themselves, two operators do it:
 *
 *   POST /support/operator/account-merges                 ask (`support` + a fresh factor + a
 *                                                         reason): merge B into A, which address stays
 *   GET  /support/operator/account-merges                 unfinished and recent requests (`support`)
 *   PUT  /support/operator/account-merges/:id/decision    approve / decline (ANOTHER operator holding
 *                                                         `support`, a fresh factor, a reason) or
 *                                                         cancel (until it runs)
 *
 * Identity checks everything again (the capability, the fresh factor, never the asker approving,
 * never one of the two accounts deciding, every refusal of a merge) and records every step. Once
 * approved, both accounts are told at their own addresses and the merge runs 72 hours later unless
 * either account (signed in) or an operator cancels it. Every step here goes to the operator trail
 * (the operator's reason and the accounts' ids, never an address). Anyone without `support` gets
 * `not_found`, as for every operator route.
 */

type Idem = { idempotencyKey: Header<"Idempotency-Key"> };

const CAPABILITY = "support" as const;

/** Spelled out for Encore's parser; identity's AccountMergeStatusWire words. */
export type OperatorAccountMergeStatus =
  | "awaiting_proof"
  | "proved"
  | "pending_approval"
  | "waiting"
  | "done"
  | "declined"
  | "cancelled"
  | "lapsed";

interface AccountMergeWire {
  id: string;
  status: OperatorAccountMergeStatus;
  keptUserId: string;
  keptName: string;
  keptEmail: string;
  mergedUserId: string;
  mergedName: string;
  mergedEmail: string;
  keepEmail: "kept" | "merged";
  requestedById: string;
  reason: string;
  createdAt: string;
  expiresAt: string | null;
  approvedById: string | null;
  dueAt: string | null;
  endedAt: string | null;
}

export interface OperatorAccountMergeView extends AccountMergeWire {
  /** Presentation only (identity decides again): this operator may approve or decline it now. */
  canApprove: boolean;
  canDecline: boolean;
  /** Presentation only: this operator may stop it now (until it runs). */
  canCancel: boolean;
}

/** Pure: what this operator may do with a request now (presentation; identity decides again). */
export function accountMergeActions(
  r: Pick<AccountMergeWire, "status" | "keptUserId" | "mergedUserId" | "requestedById">,
  viewer: { userId: string; capabilities: readonly string[] },
): { canApprove: boolean; canDecline: boolean; canCancel: boolean } {
  const holds = viewer.capabilities.includes(CAPABILITY);
  const oneOfThem = viewer.userId === r.keptUserId || viewer.userId === r.mergedUserId;
  const second =
    holds && !oneOfThem && r.status === "pending_approval" && viewer.userId !== r.requestedById;
  return {
    canApprove: second,
    canDecline: second,
    canCancel: holds && !oneOfThem && (r.status === "pending_approval" || r.status === "waiting"),
  };
}

export function accountMergeView(
  r: AccountMergeWire,
  viewer: { userId: string; capabilities: readonly string[] },
): OperatorAccountMergeView {
  return { ...r, ...accountMergeActions(r, viewer) };
}

/** Pure: the second operators' notice (no name, no address, no account, no link that signs in). */
export function accountMergeApproverNotice(locale: string | null): {
  subject: string;
  body: string;
} {
  return locale === "ar"
    ? {
        subject: "مطلوب مشغّل ثانٍ لدمج حسابين في أكاديموريكس Ops",
        body: "طلب أحد المشغّلين دمج حسابين لشخص واحد. يحتاج الطلب إلى موافقة مشغّل ثانٍ خلال 7 أيام، وبعد الموافقة يُبلَّغ الحسابان ويتم الدمج بعد 72 ساعة ما لم يُوقَف. تحقّق من السبب ومن أن الحسابين لنفس الشخص قبل الموافقة في Ops.",
      }
    : {
        subject: "A second operator is needed to merge two accounts in Academorix Ops",
        body: "An operator asked to merge two accounts of one person. It needs a second operator's approval within 7 days; once approved, both accounts are told and the merge runs 72 hours later unless it is stopped. Check the reason, and that both accounts are the same person's, before approving it in Ops.",
      };
}

export interface AskAccountMergeOpsRequest extends Idem {
  /** A, the account that stays (`usr_…`). */
  keptUserId: string;
  /** B, the account that is merged into A and closed (`usr_…`). */
  mergedUserId: string;
  /** Which address stays primary: A's own (`kept`) or B's (`merged`). */
  keepEmail: "kept" | "merged";
  reason: string;
}

/** `POST /support/operator/account-merges` — ask (see the header). */
export const askOperatorAccountMerge = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/support/operator/account-merges",
  },
  async (req: AskAccountMergeOpsRequest): Promise<OperatorAccountMergeView> =>
    guard(async () => {
      const a = await operatorWith(CAPABILITY, { stepUp: true });
      const reason = await operatorReason(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `askOperatorAccountMerge:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const { request } = await identity.askAccountMerge({
            askerId: a.userID,
            keptUserId: req.keptUserId,
            mergedUserId: req.mergedUserId,
            keepEmail: req.keepEmail,
            reason,
            secondFactor: a.secondFactor ?? null,
            secondFactorAt: a.secondFactorAt ?? null,
            actingFor: !!a.actingFor,
          });
          await logOperatorAction(
            a,
            null,
            "operator.account_merge_requested",
            `${request.mergedUserId} into ${request.keptUserId}: merge asked for, waiting for a second operator — ${reason}`,
          );
          await emailOperators(
            await operatorsHolding(
              [CAPABILITY],
              [a.userID, request.keptUserId, request.mergedUserId],
            ),
            accountMergeApproverNotice,
            `account-merge:${request.id}:approver`,
          ).catch((e: unknown) =>
            warn("support: account merge approvers not notified", {
              error: e instanceof Error ? e.name : "error",
            }),
          );
          info("support: operator asked to merge two accounts", {
            operator: a.userID,
            merge: request.id,
          });
          return accountMergeView(request, {
            userId: a.userID,
            capabilities: await capabilitiesOf(a.userID),
          });
        },
      );
    }),
);

/** `GET /support/operator/account-merges` — unfinished and recent requests, newest first. */
export const operatorAccountMerges = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/support/operator/account-merges",
  },
  async (): Promise<{ requests: OperatorAccountMergeView[] }> =>
    guard(async () => {
      const a = await operatorWith(CAPABILITY);
      const [{ requests }, capabilities] = await Promise.all([
        identity.listAccountMerges(),
        capabilitiesOf(a.userID),
      ]);
      const viewer = { userId: a.userID, capabilities };
      return { requests: requests.map((r) => accountMergeView(r, viewer)) };
    }),
);

const TRAIL = {
  approve: "operator.account_merge_approved",
  decline: "operator.account_merge_declined",
  cancel: "operator.account_merge_cancelled",
} as const;

/** `PUT /support/operator/account-merges/:id/decision` — approve, decline or cancel (see the header). */
export const decideOperatorAccountMerge = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/support/operator/account-merges/:id/decision",
  },
  async (
    req: Idem & { id: string; decision: "approve" | "decline" | "cancel"; reason: string },
  ): Promise<OperatorAccountMergeView> =>
    guard(async () => {
      const a = await operatorWith(CAPABILITY, { stepUp: true });
      const reason = await operatorReason(req.reason);
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `decideOperatorAccountMerge:${a.userID}:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const { request } = await identity.decideAccountMerge({
            requestId: req.id,
            decision: req.decision,
            deciderId: a.userID,
            secondFactor: a.secondFactor ?? null,
            secondFactorAt: a.secondFactorAt ?? null,
            actingFor: !!a.actingFor,
          });
          const pair = `${request.mergedUserId} into ${request.keptUserId}`;
          await logOperatorAction(
            a,
            null,
            TRAIL[req.decision],
            req.decision === "approve"
              ? `${pair}: merge approved; both accounts told, it runs at ${request.dueAt ?? "the due time"} — ${reason}`
              : req.decision === "decline"
                ? `${pair}: merge declined — ${reason}`
                : `${pair}: merge stopped — ${reason}`,
          );
          info("support: account merge decided", {
            operator: a.userID,
            merge: request.id,
            decision: req.decision,
          });
          return accountMergeView(request, {
            userId: a.userID,
            capabilities: await capabilitiesOf(a.userID),
          });
        },
      );
    }),
);
