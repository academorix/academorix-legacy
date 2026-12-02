/**
 * `GET /messages/held-replies` (ACA-2889 follow-up, CTO 30 Nov 2026): the console's notice "N replies
 * arrived while messaging was off", with a link to each conversation they were replayed into.
 *
 * - Gated like every exposed messaging endpoint (`gatedCaller`): while messaging is off nobody reads
 *   it, so the notice can only show once the academy has turned messaging back on.
 * - Staff only (the viewer who may send: `messages.send` somewhere, or a coach of a team); a family
 *   member is refused (`messaging_held_replies_staff_only`).
 * - The count comes from the held-replies table (`inbound_dead_letters` joined to the message each
 *   replayed row became), over the threads the viewer is a member of only; the rules are in
 *   held-notice.ts (plain Vitest). Tenant from AuthData (RLS on both tables), never client input.
 * - Ids, counts, times and the thread's subject (which the viewer already sees in the inbox): never
 *   a body, a sender or a number. Reading it is not audited (no record content is read).
 */
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { viewer } from "../actions/api.action";
import { gatedCaller } from "./gate.function";
import { heldNotice, heldNoticeSince } from "./held-notice";
import { getOrm } from "../../../database/orm";
import { myMembers } from "./own-member.function";

/** The notice as the client gets it (ids are public ids, times ISO). */
export interface HeldRepliesNoticeWire {
  /** How many replies arrived while messaging was off (replayed in the last 7 days, own threads). */
  count: number;
  /** The conversations they went into, newest replay first (at most 20). */
  threads: { threadId: string; subject: string; count: number; replayedAt: string }[];
  /** The newest replay: the notice's identity (a dismissal holds until the next one). */
  replayedAt: string | null;
}

const NONE: HeldRepliesNoticeWire = { count: 0, threads: [], replayedAt: null };

export const heldRepliesNotice = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/messages/held-replies" },
  async (): Promise<HeldRepliesNoticeWire> =>
    guard(async () => {
      const a = await gatedCaller();
      const v = await viewer(a);
      if (!v.isStaff)
        throw coded.permissionDenied(
          "messaging_held_replies_staff_only",
          "Only staff see the replies that arrived while messaging was off",
        );
      return withTenant(await getOrm(), a, async (em) => {
        const mine = await myMembers(em, a.userID, null, v.selfAthleteId);
        if (mine.length === 0) return NONE;
        const own = mine.map((m) => String(m.threadId));
        const uuids = `{${own.map((id) => fromPublicId("thread", id)).join(",")}}`;
        const now = new Date();
        // A replayed held reply is the message with the held row's id (inbound-replay rule 3);
        // its thread's subject comes with it (the viewer already sees it in the inbox).
        const rows = await em.execute<
          { thread_id: string; replayed_at: Date | string; subject: string | null }[]
        >(
          `SELECT m.thread_id::text AS thread_id, d.replayed_at, t.subject
             FROM inbound_dead_letters d
             JOIN messages m ON m.id = d.id AND m.tenant_id = d.tenant_id
             JOIN threads t ON t.id = m.thread_id AND t.tenant_id = m.tenant_id
            WHERE d.tenant_id = ?::uuid
              AND d.replayed_at IS NOT NULL
              AND d.replayed_at >= ?::timestamptz
              AND m.thread_id = ANY(?::uuid[])`,
          [fromPublicId("tenant", a.tenantID), heldNoticeSince(now).toISOString(), uuids],
        );
        const notice = heldNotice(
          rows.map((r) => ({
            threadId: toPublicId("thread", r.thread_id),
            replayedAt: new Date(r.replayed_at),
          })),
          new Set(own),
          now,
        );
        if (notice.count === 0) return NONE;
        const subjects = new Map(
          rows.map((r) => [toPublicId("thread", r.thread_id), r.subject ?? ""]),
        );
        return {
          count: notice.count,
          threads: notice.threads.map((t) => ({
            threadId: t.threadId,
            subject: subjects.get(t.threadId) ?? "",
            count: t.count,
            replayedAt: t.replayedAt.toISOString(),
          })),
          replayedAt: notice.replayedAt ? notice.replayedAt.toISOString() : null,
        };
      });
    }),
);
