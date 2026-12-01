import { handoverMemberChanges } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { error as logError } from "encore.dev/log";

import {
  athleteHandedOver,
  type AthleteHandedOverV1,
} from "../../../../../people/src/infra/topics";
import { recordSystemAudit } from "../../../../../../care/medical/src/modules/medical/functions/audit-publish.function";
import { getOrm } from "../../../database/orm";

/*
 * ACA-2775: an athlete turned 18 and took over (`people.athlete-handed-over`). On every thread the
 * athlete's own login is a member of, their member row is no longer a minor's, and the guardian copy
 * that was there for them ends: a guardian the system added who is now a former guardian leaves the
 * thread, unless another member is still a minor (a sibling keeps the copy). A guardian who was a
 * party in their own right stays. Messages are never touched (they are evidence) and the thread's
 * minor retention (7 years) stays as it was set.
 *
 * Idempotent: a redelivery finds nothing left to change. Where something changed, one audit event
 * (ids and counts only, `messaging_guardian_copy.ended`) is published inside the academy's
 * transaction before it commits, with a stable dedupeKey, so a failed publish rolls the change back
 * and the redelivery redoes both. The tenant is the event's (people's own), never client input.
 */
export async function onAthleteHandedOver(
  msg: AthleteHandedOverV1,
): Promise<{ threads: number; dropped: number }> {
  if (msg.version !== 1 || !msg.selfUserId) return { threads: 0, dropped: 0 };
  const athleteUser = fromPublicId("user", msg.selfUserId);
  const former = msg.formerGuardianUserIds.map((u) => fromPublicId("user", u));
  const tenantUuid = fromPublicId("tenant", msg.tenantId);
  try {
    return await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
      const rows = await em.execute<
        { thread_id: string; user_id: string; kind: string; added_by: string; minor: boolean }[]
      >(
        `SELECT m.thread_id::text AS thread_id, m.user_id::text AS user_id, m.kind, m.added_by, m.minor
           FROM thread_members m
          WHERE m.tenant_id = ?::uuid
            AND m.thread_id IN (SELECT thread_id FROM thread_members
                                 WHERE tenant_id = ?::uuid AND user_id = ?::uuid AND kind = 'athlete')`,
        [tenantUuid, tenantUuid, athleteUser],
      );
      const byThread = new Map<string, typeof rows>();
      for (const r of rows) byThread.set(r.thread_id, [...(byThread.get(r.thread_id) ?? []), r]);
      let threads = 0;
      let dropped = 0;
      for (const [threadId, members] of byThread) {
        const plan = handoverMemberChanges(
          members.map((m) => ({
            userId: m.user_id,
            kind: m.kind,
            addedBy: m.added_by,
            minor: m.minor,
          })),
          athleteUser,
          former,
        );
        if (!plan.adultAthlete && !plan.dropGuardians.length) continue;
        threads += 1;
        if (plan.adultAthlete)
          await em.execute(
            `UPDATE thread_members SET minor = false
              WHERE tenant_id = ?::uuid AND thread_id = ?::uuid AND user_id = ?::uuid AND kind = 'athlete'`,
            [tenantUuid, threadId, athleteUser],
          );
        for (const g of plan.dropGuardians) {
          await em.execute(
            `DELETE FROM thread_members
              WHERE tenant_id = ?::uuid AND thread_id = ?::uuid AND user_id = ?::uuid
                AND kind = 'guardian' AND added_by = 'system'`,
            [tenantUuid, threadId, g],
          );
          dropped += 1;
        }
      }
      if (threads > 0)
        await recordSystemAudit(msg.tenantId, "Athlete handover", {
          action: "messaging_guardian_copy.ended",
          scopePath: "",
          target: { type: "athlete", id: msg.athleteId, label: null, athleteId: msg.athleteId },
          changes: [
            { field: "threads", after: threads, class: "internal" },
            { field: "guardianCopiesEnded", after: dropped, class: "internal" },
          ],
          dedupeKey: `messaging.handover:${msg.tenantId}:${msg.athleteId}`,
        });
      return { threads, dropped };
    });
  } catch (e) {
    logError("messaging handover failed", {
      tenant: msg.tenantId,
      error: e instanceof Error ? e.name : "error",
    });
    throw e;
  }
}

export const _athleteHandedOver = new Subscription(
  athleteHandedOver,
  "messaging-athlete-handed-over",
  {
    handler: async (msg) => {
      await onAthleteHandedOver(msg);
    },
  },
);
