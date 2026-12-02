import { toPublicId, uuidv7 } from "@academorix/db";
import { api } from "encore.dev/api";
import { error as logError, warn } from "encore.dev/log";
import { support } from "~encore/clients";

import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { hasFreshStrongSecondFactor } from "../../../../../../platform/service-kit/step-up";
import { recordAccountChange } from "./account-change";
import {
  ASSISTED_MERGE_APPROVAL_DAYS,
  assistedAskVerdict,
  assistedDecisionVerdict,
  assistedDueAt,
  keepEmailOf,
  mergeDue,
  mergeEligibility,
  mergeStatusNow,
  OPERATOR_SEAT_NOT_CARRIED,
  type AssistedDecision,
  type AssistedRefusal,
  type KeepEmail,
  type MergeStatus,
} from "./account-merge-rule";
import { MERGE_REFUSALS, requireAccountMerge, tellCancelled } from "./account-merge";
import {
  accountUuidOf,
  MERGE_COLUMNS,
  maskAddress,
  mergeById,
  mergeFactsOf,
  purgeExpiredAliases,
  runMerge,
  type MergeRow,
} from "./account-merge-store";
import { db } from "../../../database/database";
import { asSecondFactor } from "../functions/second-factor.function";
import { recordSecurityEvent } from "../../security/services/security-events-store.service";

/*
 * The Ops-assisted merge (ACA-2777; rules in account-merge-rule.ts). Internal only: the Support
 * Service's Ops endpoints (support/account-merge.ts) check the `support` capability and the fresh
 * second factor first and pass the acting operator's own facts from their AuthData; identity reads the
 * roster again, checks freshness, the two accounts, never the asker approving, never one of the two
 * accounts deciding, and records every step (refusals included) as a security event.
 *
 *   ask       an operator holding `support` asks to merge B into A, with which address stays primary
 *             and a reason; checked against every refusal now (and again when it runs)
 *   list      unfinished and recent requests (Ops' view)
 *   decide    approve (ANOTHER operator holding `support`): it runs 72 hours later, and both accounts
 *             are told now (`merge.requested`, at each one's own address, with the way to stop it);
 *             decline; cancel (the asker or another operator, until it runs: both told if approved)
 *
 * The sweep (jobs.ts, every 15 minutes): unfinished merges past their time lapse; an approved merge
 * past its 72 hours runs, after the refusals are checked again (a refusal now stops it and both are
 * told); aliases past their 90 days go.
 *
 * Behind `identity.accountMerge` like the person's own merge: off, ask and approve answer not_found
 * (list, decline and cancel stay open, and the sweep does not run a merge while it is off).
 */

/** Spelled out for Encore's parser; the same words as account-merge-rule.ts MergeStatus. */
export type AccountMergeStatusWire =
  | "awaiting_proof"
  | "proved"
  | "pending_approval"
  | "waiting"
  | "done"
  | "declined"
  | "cancelled"
  | "lapsed";

export interface AccountMergeRequestWire {
  id: string;
  status: AccountMergeStatusWire;
  keptUserId: string;
  keptName: string;
  /** Masked: the operators see enough to tell the two accounts apart, never the whole address. */
  keptEmail: string;
  mergedUserId: string;
  mergedName: string;
  mergedEmail: string;
  keepEmail: "kept" | "merged";
  requestedById: string;
  /** The asker's reason (operator free text, shown to the approvers). */
  reason: string;
  createdAt: string;
  /** It can be approved until this time. */
  expiresAt: string | null;
  approvedById: string | null;
  /** It runs at this time once approved. */
  dueAt: string | null;
  endedAt: string | null;
  /**
   * ACA-3117: shown to the operators asking and deciding: an operator seat is never carried over
   * (`OPERATOR_SEAT_NOT_CARRIED`).
   */
  notice: string;
}

interface ListRow extends MergeRow {
  kept_name: string | null;
  kept_email: string | null;
  merged_name: string | null;
  merged_email: string | null;
}

const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : null);

function wireOf(r: ListRow): AccountMergeRequestWire {
  return {
    id: r.id,
    status: mergeStatusNow({ status: r.status, expiresAt: r.expires_at, now: Date.now() }),
    keptUserId: toPublicId("user", r.kept_user_id),
    keptName: r.kept_name ?? "",
    keptEmail: r.kept_email ? maskAddress(r.kept_email) : "",
    mergedUserId: r.merged_user_id ? toPublicId("user", r.merged_user_id) : "",
    mergedName: r.merged_name ?? "",
    mergedEmail: r.merged_email ? maskAddress(r.merged_email) : "",
    keepEmail: r.keep_email ?? "kept",
    requestedById: r.requested_by,
    reason: r.reason ?? "",
    createdAt: new Date(r.created_at).toISOString(),
    expiresAt: iso(r.expires_at),
    approvedById: r.approved_by,
    dueAt: iso(r.due_at),
    endedAt: iso(r.ended_at ?? r.done_at),
    notice: OPERATOR_SEAT_NOT_CARRIED,
  };
}

async function listRowById(id: string): Promise<ListRow | null> {
  return db.rawQueryRow<ListRow>(
    `SELECT r.*, k.name AS kept_name, k.email AS kept_email, g.name AS merged_name,
            g.email AS merged_email
       FROM (SELECT ${MERGE_COLUMNS} FROM account_merges WHERE id = $1::uuid) r
       JOIN "user" k ON k.id = r.kept_user_id
       LEFT JOIN "user" g ON g.id = r.merged_user_id`,
    id,
  );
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

/** The acting operator's roster capabilities, read fresh. Tests replace `capabilities` only. */
export const mergeOpsPorts = {
  capabilities: async (userId: string): Promise<readonly string[]> => {
    try {
      const r = await support.isOperator({ userId });
      return r.operator ? r.capabilities : [];
    } catch (e) {
      warn("account merge: roster unavailable; the operator may not decide", {
        error: e instanceof Error ? e.name : "error",
      });
      return [];
    }
  },
};

const capabilitiesOf = (userId: string) => mergeOpsPorts.capabilities(userId);

const OPS_REFUSALS: Record<AssistedRefusal | "same_account", () => Error> = {
  not_allowed: () => coded.notFound("support_operator_not_found", "operator not found"),
  stale_factor: () =>
    coded.permissionDenied("identity_merge_stale_factor", "confirm your own second factor first"),
  self: () =>
    coded.permissionDenied(
      "identity_merge_self",
      "you can't ask for or decide a merge of your own account",
    ),
  single_approver: () =>
    coded.permissionDenied(
      "identity_merge_single_approver",
      "you asked for this merge; another operator must approve or decline it",
    ),
  not_pending: () =>
    coded.failedPrecondition(
      "identity_merge_not_pending",
      "this merge was already decided, has run, lapsed or was stopped",
    ),
  same_account: () => MERGE_REFUSALS.same_account(),
};

async function opsRefused(operatorId: string, word: string, merge: string | null): Promise<void> {
  await recordSecurityEvent({
    action: "account_merge.refused",
    actorId: operatorId,
    realm: { kind: "ops", id: null },
    details: { reason: word, ...(merge ? { merge } : {}) },
  });
}

export interface AskAccountMergeRequest extends ActorFacts {
  askerId: string;
  keptUserId: string;
  mergedUserId: string;
  keepEmail: KeepEmail;
  reason: string;
}

/** Internal: ask to merge B into A (see the header). */
export const askAccountMerge = api(
  { expose: false, method: "POST", path: "/internal/identity/account-merges/ask" },
  async (req: AskAccountMergeRequest): Promise<{ request: AccountMergeRequestWire }> =>
    guard(async () => {
      await requireAccountMerge();
      const verdict = assistedAskVerdict({
        askerId: req.askerId,
        keptUserId: req.keptUserId,
        mergedUserId: req.mergedUserId,
        capabilities: await capabilitiesOf(req.askerId),
        fresh: factorFresh(req),
      });
      if (!verdict.ok) {
        await opsRefused(req.askerId, verdict.refusal, null);
        throw OPS_REFUSALS[verdict.refusal]();
      }
      const keep = keepEmailOf(req.keepEmail);
      const reason = req.reason.trim();
      if (!keep || !reason || reason.length > 500)
        throw coded.invalidArgument(
          "identity_merge_request_invalid",
          "name both accounts, which address stays primary and a reason",
        );
      const kept = accountUuidOf(req.keptUserId);
      const merged = accountUuidOf(req.mergedUserId);
      if (!kept || !merged) throw MERGE_REFUSALS.closed();
      const eligible = mergeEligibility(
        await mergeFactsOf(kept, null),
        await mergeFactsOf(merged, null),
      );
      if (!eligible.ok) {
        await opsRefused(req.askerId, eligible.refusal, null);
        throw MERGE_REFUSALS[eligible.refusal]();
      }
      const id = uuidv7();
      const expiresAt = new Date(Date.now() + ASSISTED_MERGE_APPROVAL_DAYS * 86_400_000);
      await db.exec`
        INSERT INTO account_merges
          (id, kind, status, kept_user_id, merged_user_id, keep_email, requested_by, reason, expires_at)
        VALUES (${id}::uuid, 'assisted', 'pending_approval', ${kept}, ${merged}, ${keep},
                ${req.askerId}, ${reason}, ${expiresAt})`;
      for (const subject of [req.keptUserId, req.mergedUserId])
        await recordSecurityEvent({
          action: "account_merge.requested",
          actorId: req.askerId,
          subjectId: subject,
          realm: { kind: "ops", id: null },
          details: { merge: id },
        });
      const row = await listRowById(id);
      if (!row) throw coded.notFound("identity_merge_not_found", "not found");
      return { request: wireOf(row) };
    }),
);

/** Internal: unfinished and recent requests, newest first (Ops' view). */
export const listAccountMerges = api(
  { expose: false, method: "GET", path: "/internal/identity/account-merges" },
  async (): Promise<{ requests: AccountMergeRequestWire[] }> =>
    guard(async () => {
      const rows = await db.rawQueryAll<ListRow>(
        `SELECT r.*, k.name AS kept_name, k.email AS kept_email, g.name AS merged_name,
                g.email AS merged_email
           FROM (SELECT ${MERGE_COLUMNS} FROM account_merges
                  WHERE kind = 'assisted'
                    AND (status IN ('pending_approval', 'waiting') OR created_at > now() - interval '30 days')
                  ORDER BY created_at DESC LIMIT 100) r
           JOIN "user" k ON k.id = r.kept_user_id
           LEFT JOIN "user" g ON g.id = r.merged_user_id
          ORDER BY r.created_at DESC`,
      );
      return { requests: rows.map(wireOf) };
    }),
);

export interface DecideAccountMergeRequest extends ActorFacts {
  requestId: string;
  decision: AssistedDecision;
  deciderId: string;
}

/** Internal: approve, decline or cancel one request (see the header). */
export const decideAccountMerge = api(
  { expose: false, method: "POST", path: "/internal/identity/account-merges/decide" },
  async (req: DecideAccountMergeRequest): Promise<{ request: AccountMergeRequestWire }> =>
    guard(async () => {
      if (req.decision !== "approve" && req.decision !== "decline" && req.decision !== "cancel")
        throw coded.invalidArgument(
          "identity_merge_decision_invalid",
          "decision must be approve, decline or cancel",
        );
      if (req.decision === "approve") await requireAccountMerge();
      const m = await mergeById(req.requestId);
      if (!m || m.kind !== "assisted" || !m.merged_user_id)
        throw coded.notFound("identity_merge_not_found", "not found");
      const status = mergeStatusNow({ status: m.status, expiresAt: m.expires_at, now: Date.now() });
      const verdict = assistedDecisionVerdict({
        decision: req.decision,
        status,
        deciderId: req.deciderId,
        requestedBy: m.requested_by,
        keptUserId: toPublicId("user", m.kept_user_id),
        mergedUserId: toPublicId("user", m.merged_user_id),
        capabilities: await capabilitiesOf(req.deciderId),
        fresh: factorFresh(req),
      });
      if (!verdict.ok) {
        await opsRefused(req.deciderId, verdict.refusal, m.id);
        throw OPS_REFUSALS[verdict.refusal]();
      }
      if (req.decision === "approve") await approve(m, req.deciderId);
      else {
        const next: MergeStatus = req.decision === "decline" ? "declined" : "cancelled";
        const ended = await db.queryRow<{ id: string }>`
          UPDATE account_merges SET status = ${next}, ended_by = ${req.deciderId}, ended_at = now()
          WHERE id = ${m.id}::uuid AND status = ${m.status}
          RETURNING id::text AS id`;
        if (!ended) throw OPS_REFUSALS.not_pending();
        if (next === "declined")
          await recordSecurityEvent({
            action: "account_merge.declined",
            actorId: req.deciderId,
            realm: { kind: "ops", id: null },
            details: { merge: m.id },
          });
        else await tellCancelled(m, req.deciderId, { system: "Academorix support" });
      }
      const row = await listRowById(m.id);
      if (!row) throw coded.notFound("identity_merge_not_found", "not found");
      return { request: wireOf(row) };
    }),
);

/** The second operator's approval: checked again, scheduled 72 hours out, both accounts told. */
async function approve(m: MergeRow, deciderId: string): Promise<void> {
  const merged = m.merged_user_id;
  if (!merged) throw OPS_REFUSALS.not_pending();
  const eligible = mergeEligibility(
    await mergeFactsOf(m.kept_user_id, m.id),
    await mergeFactsOf(merged, m.id),
  );
  if (!eligible.ok) {
    await opsRefused(deciderId, eligible.refusal, m.id);
    throw MERGE_REFUSALS[eligible.refusal]();
  }
  const now = new Date();
  const moved = await db.queryRow<{ id: string }>`
    UPDATE account_merges
    SET status = 'waiting', approved_by = ${deciderId}, approved_at = ${now}, due_at = ${assistedDueAt(now)}
    WHERE id = ${m.id}::uuid AND status = 'pending_approval'
    RETURNING id::text AS id`;
  if (!moved) throw OPS_REFUSALS.not_pending();
  for (const u of [m.kept_user_id, merged]) {
    await recordSecurityEvent({
      action: "account_merge.approved",
      actorId: deciderId,
      subjectId: toPublicId("user", u),
      realm: { kind: "ops", id: null },
      details: { merge: m.id },
    });
    // Each account is told at its own address, in its own academies, with 3 days to stop it.
    await recordAccountChange({
      event: "merge.requested",
      userUuid: u,
      dedupe: m.id,
      actor: { system: "Academorix support" },
      details: { merge: m.id },
    });
  }
}

/** Internal (the sweep, jobs.ts): lapse, run what is due, purge old aliases. Never throws. */
export const sweepAccountMerges = api(
  { expose: false, method: "POST", path: "/internal/identity/account-merges/sweep" },
  async (): Promise<{ lapsed: number; merged: number; stopped: number; aliasesPurged: number }> => {
    const lapsed = await db.queryAll<{ id: string; kept_user_id: string }>`
      UPDATE account_merges SET status = 'lapsed', ended_at = now()
      WHERE status IN ('awaiting_proof', 'proved', 'pending_approval') AND expires_at <= now()
      RETURNING id::text AS id, kept_user_id`;
    for (const l of lapsed)
      await recordSecurityEvent({
        action: "account_merge.lapsed",
        subjectId: toPublicId("user", l.kept_user_id),
        details: { merge: l.id },
      });
    let merged = 0;
    let stopped = 0;
    const flagOn = await requireAccountMerge().then(
      () => true,
      () => false,
    );
    const due = flagOn
      ? await db.rawQueryAll<MergeRow>(
          `SELECT ${MERGE_COLUMNS} FROM account_merges
            WHERE status = 'waiting' AND due_at <= now() ORDER BY due_at LIMIT 50`,
        )
      : [];
    for (const m of due) {
      if (!mergeDue({ status: m.status, dueAt: m.due_at, now: Date.now() }) || !m.merged_user_id)
        continue;
      try {
        const eligible = mergeEligibility(
          await mergeFactsOf(m.kept_user_id, m.id),
          await mergeFactsOf(m.merged_user_id, m.id),
        );
        if (!eligible.ok) {
          const ended = await db.queryRow<{ id: string }>`
            UPDATE account_merges SET status = 'cancelled', ended_by = 'system', ended_at = now()
            WHERE id = ${m.id}::uuid AND status = 'waiting'
            RETURNING id::text AS id`;
          if (ended) {
            await recordSecurityEvent({
              action: "account_merge.refused",
              subjectId: toPublicId("user", m.kept_user_id),
              details: { reason: eligible.refusal, merge: m.id },
            });
            await tellCancelled(m, "system", { system: "Academorix support" });
            stopped += 1;
          }
          continue;
        }
        const r = await runMerge(m.id, "waiting", { system: "Academorix support" });
        if (r.ok) merged += 1;
      } catch (e) {
        logError("account merge: a due merge did not run; the next sweep retries", {
          merge: m.id,
          error: e instanceof Error ? e.name : "error",
        });
      }
    }
    const aliasesPurged = await purgeExpiredAliases().catch(() => 0);
    return { lapsed: lapsed.length, merged, stopped, aliasesPurged };
  },
);
