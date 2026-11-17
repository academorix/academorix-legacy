// Academorix file contract:
// Purpose: Keeps the records of posts handed to social channels after the send: marks them for take-down, sends the durable take-down notice to owners and admins, and resolves a send nobody answered.
// Boundary: what external-records.service declares and nothing the rest of the external_publishing module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import {
  COMMUNITY_EXTERNAL_OPEN_STATES,
  COMMUNITY_EXTERNAL_SENDING_MINUTES,
  communityExternalWithdrawalApplies,
} from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { error } from "encore.dev/log";
import { iam } from "~encore/clients";

import { authAs } from "../../../../../../lib/synthetic-auth";
import { recordSystemAudit } from "../../../../audit-publish";
import type { Em } from "../../access/services/context.service";
import { ExternalPublicationRow, type ExternalPublication } from "../../feed/models/entities.model";
import { sendNotices, type Notice } from "../../../../notify";
import { getOrm } from "../../../../orm";

/*
 * The records of posts handed to the academy's social channels (decisions.md CD-22), after the
 * send: what must come down, and telling the people who can take it down.
 *
 * A record is never deleted with its post (the text is still on the channel), and nothing here
 * removes anything at the provider: it can't be done reliably from here. A record that must come
 * down is marked — `consent_withdrawn` (consent went for an athlete in it) or `take_down` (the
 * post was removed, or is under child-safety review, inside the academy) — and the academy's
 * owners and admins are told in a fixed sentence. The notice is durable: `notified_at` is set
 * only once notifications took it, and the 15-minute job sends whatever is still unsent.
 */

const system = (tenantId: string) => ({
  authData: authAs({ tenantID: tenantId, name: "Community" }),
});

/** Still, or possibly, on the channel: sending, sent, unconfirmed. */
export const EXTERNAL_OPEN = { $in: [...COMMUNITY_EXTERNAL_OPEN_STATES] };

function mark(rows: ExternalPublication[], state: string, kind: string): number {
  const at = new Date();
  for (const r of rows) {
    r.state = state;
    r.withdrawnAt = at;
    r.withdrawnKind = kind;
    r.notifiedAt = null;
  }
  return rows.length;
}

/**
 * Consent went for an athlete: every record still out that carried them is marked. Photo and
 * Marketing reach every such post; Video only one that had a clip. Inside the caller's
 * transaction.
 */
export async function markConsentWithdrawn(
  em: Em,
  athleteId: string,
  kind: string,
): Promise<number> {
  const rows = (
    await em.find(ExternalPublicationRow, {
      state: EXTERNAL_OPEN,
      taggedAthleteIds: { $overlap: [athleteId] },
    })
  ).filter((r) => communityExternalWithdrawalApplies(kind, r));
  const n = mark(rows, "consent_withdrawn", kind);
  if (n) await em.flush();
  return n;
}

/**
 * The post was removed (`removed`), or held, reported or escalated for child safety (`review`),
 * inside the academy: every record of it still out is marked for taking down. Inside the caller's
 * transaction, so the mark commits with the decision.
 */
export async function markTakeDown(
  em: Em,
  postId: string,
  kind: "removed" | "review",
): Promise<number> {
  const rows = await em.find(ExternalPublicationRow, {
    state: EXTERNAL_OPEN,
    postId: postId as never,
  });
  const n = mark(rows, "take_down", kind);
  if (n) await em.flush();
  return n;
}

/**
 * Tell the academy's owners and admins (the only holders of `community.publish_external`) about
 * every marked record not yet told about: one notice per post and marking, ids only.
 * `must`: a failure throws, so a subscription's message is redelivered. Otherwise it is logged
 * and the 15-minute job sends it. Either way `notified_at` stays empty until it went.
 */
export async function sendTakeDownNotices(
  tenantId: string,
  opts: { must: boolean },
): Promise<number> {
  const orm = await getOrm();
  const pending = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.find(
      ExternalPublicationRow,
      { state: { $in: ["consent_withdrawn", "take_down"] }, notifiedAt: null },
      { limit: 500 },
    ),
  );
  if (pending.length === 0) return 0;
  try {
    const holders = await iam.permissionHolders(
      { permission: "community.publish_external" },
      system(tenantId),
    );
    const recipientUserIds = holders.holders.map((h) => h.userId);
    if (recipientUserIds.length === 0) {
      // Stays unsent: asked again every 15 minutes until the academy has an owner or admin.
      error("community: nobody to tell that a shared post must come down", { tenant: tenantId });
      return 0;
    }
    const notices = new Map<string, Notice>();
    for (const r of pending) {
      const kind =
        r.state === "consent_withdrawn"
          ? ("external_consent_withdrawn" as const)
          : ("external_take_down" as const);
      // The same key on every attempt: a notice that did go is never sent twice.
      const dedupe = `${r.postId}:${r.withdrawnAt?.getTime() ?? 0}`;
      notices.set(`${kind}:${dedupe}`, {
        kind,
        recipientUserIds,
        dedupe,
        data: { postId: r.postId as string },
      });
    }
    if (!(await sendNotices([...notices.values()], system(tenantId))))
      throw new Error("the notification hand-off failed");
    const ids = pending.map((r) => r.id);
    await withTenant(orm, { tenantID: tenantId }, async (em) => {
      const rows = await em.find(ExternalPublicationRow, { id: { $in: ids }, notifiedAt: null });
      const at = new Date();
      for (const r of rows) r.notifiedAt = at;
      await em.flush();
    });
    return pending.length;
  } catch (e) {
    if (opts.must) throw e;
    error("community: take-down notice not sent; the 15-minute job sends it again", {
      tenant: tenantId,
      error: e instanceof Error ? e.message : "unknown",
    });
    return 0;
  }
}

/**
 * A `sending` record nobody answered (the instance restarted, or the last step failed, between
 * recording and the provider's answer) becomes `unconfirmed` after a few minutes: the text may be
 * on the channel, so a withdrawal still reaches it, and it no longer blocks a deliberate resend.
 */
export async function resolveStaleSending(tenantId: string, now = new Date()): Promise<number> {
  const before = new Date(now.getTime() - COMMUNITY_EXTERNAL_SENDING_MINUTES * 60_000);
  const n = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const rows = await em.find(ExternalPublicationRow, {
      state: "sending",
      createdAt: { $lte: before },
    });
    for (const r of rows) r.state = "unconfirmed";
    await em.flush();
    return rows.length;
  });
  if (n)
    await recordSystemAudit(tenantId, "Community sharing", {
      action: "community_post.external_unconfirmed",
      scopePath: "",
      target: { type: "community_post", id: "external", label: null },
      changes: [{ field: "publications", after: n, class: "internal" }],
      reason: "A send to social channels was never answered",
      dedupeKey: `community.external-unconfirmed:${tenantId}:${now.toISOString().slice(0, 15)}`,
    });
  return n;
}

/** The 15-minute job's part: stale sends resolved, unsent take-down notices sent. */
export async function reconcileExternal(
  tenantId: string,
): Promise<{ unconfirmed: number; notified: number }> {
  const unconfirmed = await resolveStaleSending(tenantId);
  const notified = await sendTakeDownNotices(tenantId, { must: false });
  return { unconfirmed, notified };
}
