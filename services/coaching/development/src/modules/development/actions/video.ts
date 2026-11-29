import {
  ageOn,
  suggestAttributeDeltas,
  VIDEO_METRICS,
  videoConfident,
  type AttributeValues,
  type SportKey,
  type VideoMetricKey,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { guard, coded } from "../../../../../../lib/errors";
import {
  CardRow,
  DevAthleteRow,
  DevEnrollmentRow,
  MetricReadingRow,
  SuggestionRow,
} from "../../../database/entities/entities";
import type { Em } from "../functions/model";
import { getOrm } from "../../../database/orm";
import { supersedePending } from "../services/results";

/*
 * Video measurements → development (phase 5a, ADR 0041). Internal only, called by
 * vision/video-analysis as the coach who approved a match's results:
 *
 * - `recordVideoMeasurements`: each approved, confident number (confidence ≥ VIDEO_FAMILY_CONFIDENCE,
 *   checked again here) becomes a metric reading `video.<metric>` with source `video`, once per
 *   (athlete, metric, kick-off). From three matches of top speed on, a PlayerCard suggestion goes on
 *   the existing wearable-suggestion evidence path (source `video`, pending a coach's approval,
 *   which only pre-fills the assessment). Families see a number only through these readings, so
 *   nothing reaches them before the coach approved the match.
 * - `forgetVideoMeasurements`: a `video_analysis` consent withdrawal deletes the athlete's video
 *   readings and their pending video suggestions.
 * - `videoPurgePlacements`: the same withdrawal asks which teams the athlete was placed on and
 *   when (ids and dates only), so video-analysis finds every match whose squad held them.
 *
 * No migration: metric_readings.source and card_suggestions.source are unconstrained text.
 */

export const VIDEO_SOURCE = "video";
const metricKey = (m: VideoMetricKey) => `video.${m}`;

export interface VideoMeasurementInput {
  matchId: string;
  sportKey: string;
  teamId: string;
  /** The match's kick-off (ISO): the readings' `measured_at`. */
  measuredAt: string;
  athletes: {
    athleteId: string;
    metrics: { metric: string; value: number; confidence: number }[];
  }[];
}

/** The athlete's video top-speed readings (newest first), as the wearable suggester reads sessions. */
async function topSpeedHistory(em: Em, athleteId: string) {
  return em.find(
    MetricReadingRow,
    { athleteId: athleteId as never, metricKey: metricKey("top_speed_mps"), source: VIDEO_SOURCE },
    { orderBy: { measuredAt: "desc" }, limit: 10 },
  );
}

async function suggestFromVideo(
  em: Em,
  tenantId: string,
  athleteId: string,
  teamId: string,
  sportKey: string,
  at: Date,
): Promise<number> {
  const athlete = await em.findOne(DevAthleteRow, { id: athleteId as never });
  if (!athlete) return 0;
  const ens = await em.find(
    DevEnrollmentRow,
    { athleteId: athleteId as never, endedOn: null },
    { filters: { scope: false } },
  );
  const e = ens.find((x) => x.teamId === teamId) ?? ens.find((x) => x.sportKey === sportKey);
  if (!e) return 0;
  const card = await em.findOne(CardRow, { enrollmentId: e.id as never });
  const history = await topSpeedHistory(em, athleteId);
  const drafts = suggestAttributeDeltas(
    e.sportKey as SportKey,
    // The speed scale the Footbar suggester uses; the evidence says it is match video.
    "footbar",
    (card?.values ?? {}) as AttributeValues,
    history.map((r) => ({
      durationS: 0,
      playingTimeS: null,
      distanceM: 0,
      hsrPlusM: null,
      sprintCount: 0,
      maxSprintSpeedMps: r.value,
      avgSprintSpeedMps: null,
      accelerationS: null,
      runCount: null,
      stopAndGo: null,
      shotCount: 0,
      maxShotSpeedMps: null,
      avgShotSpeedMps: null,
      passCount: 0,
      activityPct: null,
      rating: null,
      splits: [],
    })),
    ageOn(athlete.dateOfBirth),
  );
  let queued = 0;
  for (const d of drafts) {
    const same = await em.findOne(SuggestionRow, {
      enrollmentId: e.id as never,
      attribute: d.attribute,
      status: "pending",
      source: VIDEO_SOURCE,
      toValue: d.to,
    });
    if (same) continue;
    await supersedePending(em, e.id, d.attribute, at);
    em.create(SuggestionRow, {
      id: newPublicId("suggestion"),
      tenantId: tenantId as never,
      athleteId: e.athleteId,
      enrollmentId: e.id,
      teamId: e.teamId,
      source: VIDEO_SOURCE,
      testKey: null,
      value: d.evidence[0]?.value ?? d.to,
      attribute: d.attribute,
      fromValue: d.from,
      toValue: d.to,
      basis: `Match video: ${d.evidence.map((x) => x.basis).join(" · ")}`,
      evidence: d.evidence.map((x) => ({ ...x })),
      status: "pending",
      createdAt: at,
      decidedBy: null,
      decidedByName: null,
      decidedAt: null,
      note: null,
      appliedAt: null,
    });
    queued++;
  }
  return queued;
}

export const recordVideoMeasurements = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/development/video-measurements",
    tags: ["writes-as-caller"],
  },
  async (req: VideoMeasurementInput): Promise<{ readings: number; suggestions: number }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("videoMatch", req.matchId);
      fromPublicId("team", req.teamId);
      const at = new Date(req.measuredAt);
      if (Number.isNaN(at.getTime()))
        throw coded.invalidArgument(
          "development_measuredat_is_not_date",
          "measuredAt is not a date",
        );
      if (!Array.isArray(req.athletes) || req.athletes.length > 60)
        throw coded.invalidArgument(
          "development_at_most_60_athletes_per_match",
          "at most 60 athletes per match",
        );
      for (const x of req.athletes) fromPublicId("athlete", x.athleteId);
      return withTenant(await getOrm(), { tenantID: a.tenantID }, async (em) => {
        let readings = 0;
        let suggestions = 0;
        for (const x of req.athletes) {
          const confident = x.metrics.filter(
            (m) =>
              (VIDEO_METRICS as readonly string[]).includes(m.metric) &&
              Number.isFinite(m.value) &&
              m.value >= 0 &&
              videoConfident(m.confidence),
          );
          if (!confident.length) continue;
          const keys = confident.map((m) => metricKey(m.metric as VideoMetricKey));
          const have = new Set(
            (
              await em.find(MetricReadingRow, {
                athleteId: x.athleteId as never,
                metricKey: { $in: keys },
                measuredAt: at,
              })
            ).map((r) => r.metricKey),
          );
          for (const m of confident) {
            const k = metricKey(m.metric as VideoMetricKey);
            if (have.has(k)) continue;
            have.add(k);
            em.create(MetricReadingRow, {
              id: newPublicId("metricReading"),
              tenantId: a.tenantID as never,
              athleteId: x.athleteId as never,
              metricKey: k,
              value: m.value,
              source: VIDEO_SOURCE,
              measuredAt: at,
            });
            readings++;
          }
          await em.flush();
          if (confident.some((m) => m.metric === "top_speed_mps"))
            suggestions += await suggestFromVideo(
              em,
              a.tenantID,
              x.athleteId,
              req.teamId,
              req.sportKey,
              at,
            );
        }
        await em.flush();
        return { readings, suggestions };
      });
    }),
);

/**
 * A `video_analysis` consent withdrawal (video-analysis' consent-changed subscriber, no caller):
 * the athlete's video readings and pending video suggestions go. The tenant comes from the
 * safety event, never from a client.
 */
export const forgetVideoMeasurements = api(
  {
    expose: false,
    method: "POST",
    path: "/internal/development/video-measurements/forget",
  },
  async (req: {
    tenantId: string;
    athleteId: string;
  }): Promise<{ readings: number; suggestions: number }> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      fromPublicId("athlete", req.athleteId);
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => ({
        readings: await em.nativeDelete(MetricReadingRow, {
          athleteId: req.athleteId as never,
          source: VIDEO_SOURCE,
        }),
        suggestions: await em.nativeDelete(SuggestionRow, {
          athleteId: req.athleteId as never,
          source: VIDEO_SOURCE,
          status: "pending",
        }),
      }));
    }),
);

/** The most placements one withdrawal reads (an athlete has a handful; a bound, not a page). */
const PLACEMENTS_MAX = 500;

/**
 * A video consent withdrawal (video-analysis' consent-changed subscriber, no caller): every team
 * the athlete was placed on, with the placement's dates, ended placements included, so the purge
 * finds every match whose squad held them on the match day (even an athlete who never consented
 * and was never tracked). Ids and dates only; the tenant comes from the safety event, never from a
 * client.
 */
export const videoPurgePlacements = api(
  {
    expose: false,
    method: "POST",
    path: "/internal/development/video-measurements/placements",
  },
  async (req: {
    tenantId: string;
    athleteId: string;
  }): Promise<{ placements: { teamId: string; startedOn: string; endedOn: string | null }[] }> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      fromPublicId("athlete", req.athleteId);
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const rows = await em.find(
          DevEnrollmentRow,
          { athleteId: req.athleteId },
          { filters: { scope: false }, orderBy: { startedOn: "asc" }, limit: PLACEMENTS_MAX },
        );
        return {
          placements: rows.map((e) => ({
            teamId: String(e.teamId),
            startedOn: e.startedOn,
            endedOn: e.endedOn ?? null,
          })),
        };
      });
    }),
);
