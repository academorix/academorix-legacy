import { fromPublicId, toPublicId } from "@academorix/db";
import { FAMILY_CONSENT_KIND } from "@academorix/domain";
import { api, APIError } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error as logError } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { development, files } from "~encore/clients";

import { tenantCaller } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";
import {
  consentChanged,
  type ConsentChangedV1,
} from "../../../../../../care/safety/src/infra/topics";
import { NOT_FOUND } from "../../match_analysis/services/access";
import { recordSystemAudit } from "../../video_analysis/functions/audit-publish";
import { purgeBlursOf } from "../../blur/services/blur";
import { stopSkillJobsOf } from "../../consent/functions/consent-purge";
import { getOrm } from "../../../database/orm";
import { requireSkillsOn } from "../services/skills-access";
import { SkillAttemptRow, SkillChallengeRow } from "../functions/skills-entities";
import { inTenant, ingestSkillResult, purgeClip } from "../services/skills-pipeline";

/*
 * Skills internals: the scoring result intake (the batch worker's callback seam), the raw clip
 * retention purge, and the consent-withdrawal subscriber.
 */

/**
 * An attempt's result (`SkillResultV1`, validated against the shared schema and the challenge).
 * The local fake hands its result in-process through the same `ingestSkillResult`; a batch
 * worker's result will be relayed here as the recorder. Loaded once: a second result refuses.
 */
export const submitSkillResult = api(
  { expose: false, auth: true, method: "POST", path: "/internal/video/skills/attempts/:id/result" },
  async (req: { id: string; result: Record<string, unknown> }): Promise<{ ok: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      await requireSkillsOn(a);
      fromPublicId("skillAttempt", req.id);
      const x = await inTenant(a.tenantID, (em) =>
        em.findOne(SkillAttemptRow, { id: req.id as never }),
      );
      if (!x) throw APIError.notFound(NOT_FOUND);
      const c = await inTenant(a.tenantID, (em) =>
        em.findOneOrFail(SkillChallengeRow, { id: x.challengeId as never }),
      );
      await ingestSkillResult(a, x.id, req.result, c);
      return { ok: true };
    }),
);

// --- raw clip retention -----------------------------------------------------------------------

async function knownTenants(): Promise<string[]> {
  const orm = await getOrm();
  const rows = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

/**
 * Purge every raw skills clip past its retention date (the academy's days after scoring, 30 at
 * most). The result stays. A clip never scored (an abandoned upload) goes 30 days after it was
 * started.
 */
export async function runSkillsRetention(now: Date = new Date()): Promise<{ purged: number }> {
  let purged = 0;
  const abandoned = new Date(now.getTime() - 30 * 86_400_000);
  for (const tenantId of await knownTenants())
    try {
      const due = await inTenant(tenantId, (em) =>
        em.find(SkillAttemptRow, {
          $or: [
            { clipState: "stored", retentionUntil: { $lte: now } },
            { clipState: { $ne: "purged" }, retentionUntil: null, createdAt: { $lte: abandoned } },
          ],
        }),
      );
      for (const x of due) {
        await purgeClip(tenantId, x.id);
        await recordSystemAudit(tenantId, "video-analysis", {
          action: "skill_attempt.clip_purged",
          scopePath: "",
          target: { type: "skill_attempt", id: x.id, label: "skills clip" },
          dedupeKey: `skills-purge:${x.id}`,
        });
        purged++;
      }
    } catch (e) {
      logError("skills clip retention failed for a tenant", {
        tenant: tenantId,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  return { purged };
}

export const skillsRetentionDaily = api(
  { expose: false, method: "POST", path: "/internal/video/skills/retention/daily" },
  async (): Promise<{ purged: number }> => runSkillsRetention(),
);

export const _skillsRetention = new CronJob("skills-clip-retention", {
  title: "Skills challenges: purge raw clips after the academy's retention (30 days at most)",
  schedule: "25 3 * * *",
  endpoint: skillsRetentionDaily,
});

// --- consent withdrawal -----------------------------------------------------------------------

/**
 * `safety.consent-changed`: a `skills_challenges` (or, for a child, `video`) withdrawal deletes the
 * athlete's attempts and their clips, and takes their skills results off progress. Reads re-check
 * the consent too, so nothing shows while this runs. Idempotent: a redelivery finds nothing left
 * to remove. A withdrawal of the first-use family consent (`data_processing`, owner decision of
 * 27 Nov 2026) does the same.
 */
export async function onSkillsConsentChanged(msg: ConsentChangedV1): Promise<{ removed: number }> {
  if (msg.version !== 1 || msg.granted) return { removed: 0 };
  if (msg.kind !== "skills_challenges" && msg.kind !== "video" && msg.kind !== FAMILY_CONSENT_KIND)
    return { removed: 0 };
  const rows = await inTenant(msg.tenantId, (em) =>
    em.find(SkillAttemptRow, { athleteId: msg.athleteId as never }),
  );
  // Their open jobs stop first (scoring, blur passes), and leftover outputs go now: nothing that
  // can show the athlete waits for the sweep or the bucket's lifecycle.
  const stopped = await stopSkillJobsOf(
    msg.tenantId,
    rows.map((x) => x.id),
  );
  for (const x of rows) {
    await files.purgeSkillClip({ tenantId: msg.tenantId, ownerId: x.id });
    // Its face-blurred copies go at once too (a withdrawal never waits for their 20 hours).
    await purgeBlursOf(msg.tenantId, x.id);
  }
  if (rows.length)
    await inTenant(msg.tenantId, (em) =>
      em.nativeDelete(SkillAttemptRow, { athleteId: msg.athleteId as never }),
    );
  await development.forgetSkillResults({ tenantId: msg.tenantId, athleteId: msg.athleteId });
  if (rows.length)
    await recordSystemAudit(msg.tenantId, "video-analysis", {
      action: "skill_attempt.consent_removed",
      scopePath: "",
      target: {
        type: "skill_attempt",
        id: msg.athleteId,
        label: msg.kind,
        athleteId: msg.athleteId,
      },
      changes: [
        { field: "attempts", after: rows.length, class: "internal" },
        { field: "jobsCancelled", after: stopped.jobsCancelled, class: "internal" },
        { field: "outputsRemoved", after: stopped.outputsRemoved, class: "internal" },
      ],
      dedupeKey: `skills-consent:${msg.tenantId}:${msg.athleteId}:${msg.occurredAt}`,
    });
  return { removed: rows.length };
}

export const _skillsConsentChanged = new Subscription(consentChanged, "video-skills-consent", {
  handler: async (msg) => {
    await onSkillsConsentChanged(msg);
  },
});
