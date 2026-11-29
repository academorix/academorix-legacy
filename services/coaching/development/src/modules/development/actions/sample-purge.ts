import { isSkillChallengeKind, VIDEO_METRICS } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { coded, guard } from "../../../../../../lib/errors";
import { MetricReadingRow, SuggestionRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { SKILLS_SOURCE, skillMetricKey } from "./skills";
import { VIDEO_SOURCE } from "./video";

/*
 * Sample results out of development (CTO ruling 27 Nov 2026, the G-15 follow-up). Internal only,
 * called by video-analysis' operator purge (`purgeSampleResults`, behind the operator roster and
 * a fresh second factor in support): the readings and PlayerCard suggestions the demo engine's
 * results left here before `mayLeaveVideoAnalysis` kept them out.
 *
 * video-analysis sends only keys it holds a link for (video-analysis/sample-purge-rules.ts), and
 * this matches them exactly as they were written, never by value:
 *   - video: (athlete, kick-off) — `video.*` readings with source `video` measured at that time,
 *     and suggestions with source `video` created at it (`recordVideoMeasurements`), any status;
 *   - skills: (athlete, kind, attempt time) — the `skills.<kind>` reading with source `skills`
 *     measured at that time (`recordSkillResult`).
 * `apply` false only counts. Deleting again finds nothing (idempotent). The tenant comes from
 * video-analysis' own rows, never from a client. Nothing is audited here: video-analysis audits
 * the purge with ids and counts.
 */

/** Keys per call; video-analysis sends one academy at a time. */
const MAX_KEYS = 5000;

const VIDEO_KEYS = VIDEO_METRICS.map((m) => `video.${m}`);

export interface SamplePurgeDevRequest {
  tenantId: string;
  video: { athleteId: string; measuredAt: string }[];
  skills: { athleteId: string; kind: string; measuredAt: string }[];
  /** false = count only. */
  apply: boolean;
}

export interface SamplePurgeDevResult {
  videoReadings: number;
  suggestions: number;
  /** Of `suggestions`, already approved or rejected by a coach. */
  suggestionsDecided: number;
  skillReadings: number;
}

const timeOf = (iso: string): Date => {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime()))
    throw coded.invalidArgument("development_measuredat_is_not_date", "measuredAt is not a date");
  return at;
};

export const purgeSampleDerived = api(
  { expose: false, method: "POST", path: "/internal/development/sample-results/purge" },
  async (req: SamplePurgeDevRequest): Promise<SamplePurgeDevResult> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      if (req.video.length > MAX_KEYS || req.skills.length > MAX_KEYS)
        throw coded.invalidArgument(
          "development_at_most_keys_of_each_kind_per_call",
          `at most ${MAX_KEYS} keys of each kind per call`,
        );
      const video = req.video.map((k) => {
        fromPublicId("athlete", k.athleteId);
        return { athleteId: k.athleteId, at: timeOf(k.measuredAt) };
      });
      const skills = req.skills.map((k) => {
        fromPublicId("athlete", k.athleteId);
        if (!isSkillChallengeKind(k.kind))
          throw coded.invalidArgument("development_unknown_challenge", "Unknown challenge");
        return {
          athleteId: k.athleteId,
          metricKey: skillMetricKey(k.kind),
          at: timeOf(k.measuredAt),
        };
      });
      const apply = req.apply === true;
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const out: SamplePurgeDevResult = {
          videoReadings: 0,
          suggestions: 0,
          suggestionsDecided: 0,
          skillReadings: 0,
        };
        for (const k of video) {
          const readings = {
            athleteId: k.athleteId,
            source: VIDEO_SOURCE,
            metricKey: { $in: VIDEO_KEYS },
            measuredAt: k.at,
          };
          const suggestions = { athleteId: k.athleteId, source: VIDEO_SOURCE, createdAt: k.at };
          out.suggestionsDecided += await em.count(SuggestionRow, {
            ...suggestions,
            status: { $ne: "pending" },
          });
          if (apply) {
            out.videoReadings += await em.nativeDelete(MetricReadingRow, readings);
            out.suggestions += await em.nativeDelete(SuggestionRow, suggestions);
          } else {
            out.videoReadings += await em.count(MetricReadingRow, readings);
            out.suggestions += await em.count(SuggestionRow, suggestions);
          }
        }
        for (const k of skills) {
          const readings = {
            athleteId: k.athleteId,
            source: SKILLS_SOURCE,
            metricKey: k.metricKey,
            measuredAt: k.at,
          };
          out.skillReadings += apply
            ? await em.nativeDelete(MetricReadingRow, readings)
            : await em.count(MetricReadingRow, readings);
        }
        return out;
      });
    }),
);
