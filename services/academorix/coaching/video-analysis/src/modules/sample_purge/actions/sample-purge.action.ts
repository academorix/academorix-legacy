// Academorix file contract:
// Purpose: the operator's purge of what sample (demo-engine) results left in development and Coach Studio before they were kept in video-analysis.
// Boundary: platform operators only (roster capability and a fresh second factor in support, the operator flag and factor again here); linked rows only, never guessed; audited with ids and counts.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/help/src/internal/standards/ui.md "Sample results"; CTO ruling 27 Nov 2026 (G-15 follow-up)

import { fromPublicId } from "@academorix/db";
import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { getAuthData } from "~encore/auth";
import { audit, player_development as development, studio } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { coded, guard } from "#lib/errors";
import { isProduction } from "#lib/seed/policy";
import { recordAudit } from "../../video_analysis/functions/audit-publish.function";
import {
  VideoJobRow,
  VideoMatchRow,
  VideoTrackIdentityRow,
} from "../../../database/entities/entities";
import { knownTenants, operatorOnly } from "../../match_analysis/actions/operator-runs-api.action";
import { inTenant } from "../../match_analysis/services/pipeline.service";
import {
  auditIds,
  purgeMode,
  sampleSkillKeys,
  sampleVideoKeys,
  type PurgeAttemptFacts,
  type PurgeMatchFacts,
  type SamplePurgeMode,
} from "../functions/sample-purge-rules.function";
import { isSampleResult, resultRun } from "../../sample/functions/sample-result.function";
import {
  SkillAttemptRow,
  SkillChallengeRow,
} from "../../skills_challenges/functions/skills-entities.function";
import type {
  VideoSamplePurgeAcademyWire,
  VideoSamplePurgeCountsWire,
  VideoSamplePurgeRequest,
  VideoSamplePurgeWire,
} from "../functions/sample-purge-wire.function";

/*
 * Sample results purge (CTO ruling 27 Nov 2026, the G-15 follow-up). Since
 * `mayLeaveVideoAnalysis` (sample-result.ts) a demo-engine result never leaves video-analysis;
 * this removes what earlier ones left behind, where no "Sample result" label goes:
 *   - development: `video.*` readings and PlayerCard suggestions from approved sample matches,
 *     `skills.*` progress readings from sample attempts (development `purgeSampleDerived`);
 *   - Coach Studio: boards opened from a sample match's moment, archived (Studio never deletes;
 *     studio `archiveSampleBoards`), found through the open's own audit entry (audit
 *     `videoMomentBoards`).
 * What counts as linked is sample-purge-rules.ts: only keys each copy was written with.
 *
 * Internal; support serves it to the Ops caller as `POST /support/operator/video/sample-purge`
 * (roster `support` capability + a fresh second factor there; the operator flag and factor again
 * here, first). Mode (`purgeMode`): development and staging delete; production REPORTS counts
 * unless `ownerConfirmedProduction` is set — decided from this server's environment, never from
 * the request. Idempotent: a second delete finds nothing. Each academy where anything was deleted
 * gets one audit entry (`video_match.sample_purged`) with ids and counts only.
 */

const EMPTY: VideoSamplePurgeCountsWire = {
  sampleMatches: 0,
  sampleAttempts: 0,
  videoReadings: 0,
  suggestions: 0,
  suggestionsDecided: 0,
  skillReadings: 0,
  boards: 0,
  ambiguous: 0,
};

const REASON_MAX = 500;

/** The matches and skills attempts of one academy, as the purge rules read them. */
async function factsOf(
  tenantId: string,
): Promise<{ matches: PurgeMatchFacts[]; attempts: PurgeAttemptFacts[] }> {
  return inTenant(tenantId, async (em) => {
    const rows = await em.find(VideoMatchRow, {});
    const ids = rows.map((m) => m.id);
    const jobs = ids.length ? await em.find(VideoJobRow, { matchId: { $in: ids } }) : [];
    const linked = ids.length
      ? await em.find(VideoTrackIdentityRow, { matchId: { $in: ids }, athleteId: { $ne: null } })
      : [];
    const matches = rows.map((m) => ({
      id: m.id,
      status: m.status,
      startsAt: m.startsAt,
      sample: isSampleResult(resultRun(jobs.filter((j) => j.matchId === m.id))?.runner),
      athleteIds: [
        ...new Set(
          linked
            .filter((t) => t.matchId === m.id)
            .flatMap((t) => (t.athleteId ? [t.athleteId] : [])),
        ),
      ],
    }));
    const ran = await em.find(SkillAttemptRow, { runner: { $ne: null } });
    const challenges = ran.length
      ? await em.find(SkillChallengeRow, {
          id: { $in: [...new Set(ran.map((x) => x.challengeId))] },
        })
      : [];
    const kindOf = new Map(challenges.map((c) => [c.id, c.kind]));
    const attempts: PurgeAttemptFacts[] = [];
    for (const x of ran) {
      const kind = kindOf.get(x.challengeId);
      if (!kind) continue;
      attempts.push({
        id: x.id,
        athleteId: x.athleteId,
        kind,
        createdAt: x.createdAt,
        sample: isSampleResult(x.runner),
      });
    }
    return { matches, attempts };
  });
}

/** One academy: what is linked to a sample, removed (or counted) in each service. */
async function purgeAcademy(
  a: AuthData,
  tenantId: string,
  mode: SamplePurgeMode,
  reason: string,
): Promise<VideoSamplePurgeAcademyWire> {
  const { matches, attempts } = await factsOf(tenantId);
  const video = sampleVideoKeys(matches);
  const skills = sampleSkillKeys(attempts);
  const apply = mode === "delete";
  const out: VideoSamplePurgeAcademyWire = {
    ...EMPTY,
    tenantId,
    sampleMatches: video.sampleMatchIds.length,
    sampleAttempts: skills.attemptIds.length,
    ambiguous: video.ambiguous + skills.ambiguous,
  };
  if (!video.sampleMatchIds.length && !skills.attemptIds.length) return out;

  if (video.keys.length || skills.keys.length) {
    const dev = await development.purgeSampleDerived({
      tenantId,
      video: video.keys,
      skills: skills.keys,
      apply,
    });
    out.videoReadings = dev.videoReadings;
    out.suggestions = dev.suggestions;
    out.suggestionsDecided = dev.suggestionsDecided;
    out.skillReadings = dev.skillReadings;
  }

  let boardIds: string[] = [];
  if (video.sampleMatchIds.length) {
    const opened = await audit.videoMomentBoards({ tenantId, matchIds: video.sampleMatchIds });
    boardIds = [...new Set(opened.links.map((l) => l.boardId))];
    if (boardIds.length)
      out.boards = (await studio.archiveSampleBoards({ tenantId, boardIds, apply })).boards;
  }

  const removed = out.videoReadings + out.suggestions + out.skillReadings + out.boards;
  if (apply && removed > 0)
    await recordAudit(a, tenantId, {
      action: "video_match.sample_purged",
      scopePath: "root",
      target: { type: "video_match", id: `${tenantId}:sample-purge`, label: "Sample results" },
      changes: [
        { field: "videoReadings", after: out.videoReadings, class: "internal" },
        { field: "suggestions", after: out.suggestions, class: "internal" },
        { field: "suggestionsDecided", after: out.suggestionsDecided, class: "internal" },
        { field: "skillReadings", after: out.skillReadings, class: "internal" },
        { field: "boards", after: out.boards, class: "internal" },
        { field: "ambiguous", after: out.ambiguous, class: "internal" },
        { field: "matchIds", after: auditIds(video.sampleMatchIds), class: "internal" },
        { field: "attemptIds", after: auditIds(skills.attemptIds), class: "internal" },
        { field: "boardIds", after: auditIds(boardIds), class: "internal" },
      ],
      reason,
    });
  return out;
}

const add = (t: VideoSamplePurgeCountsWire, x: VideoSamplePurgeCountsWire) => {
  t.sampleMatches += x.sampleMatches;
  t.sampleAttempts += x.sampleAttempts;
  t.videoReadings += x.videoReadings;
  t.suggestions += x.suggestions;
  t.suggestionsDecided += x.suggestionsDecided;
  t.skillReadings += x.skillReadings;
  t.boards += x.boards;
  t.ambiguous += x.ambiguous;
};

export const purgeSampleResults = api(
  { expose: false, auth: true, method: "POST", path: "/internal/video/sample-results/purge" },
  async (req: VideoSamplePurgeRequest): Promise<VideoSamplePurgeWire> =>
    guard(async () => {
      operatorOnly();
      const a = getAuthData();
      if (!a) throw coded.permissionDenied("ai_platform_operators_only", "platform operators only");
      const reason = (req.reason ?? "").trim();
      if (!reason || reason.length > REASON_MAX)
        throw coded.invalidArgument(
          "operator_reason_must_be_characters",
          `reason must be 1–${REASON_MAX} characters`,
        );
      const production = isProduction(appMeta().environment);
      const mode = purgeMode(production, req);
      if (req.tenantId) fromPublicId("tenant", req.tenantId);
      const tenants = req.tenantId ? [req.tenantId] : await knownTenants();
      const totals: VideoSamplePurgeCountsWire = { ...EMPTY };
      const academies: VideoSamplePurgeAcademyWire[] = [];
      for (const tenantId of tenants) {
        const one = await purgeAcademy(a, tenantId, mode, reason);
        if (!one.sampleMatches && !one.sampleAttempts) continue;
        academies.push(one);
        add(totals, one);
      }
      return { mode, production, academies, totals };
    }),
);
