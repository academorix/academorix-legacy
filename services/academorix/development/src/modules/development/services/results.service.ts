import { APIError } from "encore.dev/api";
import { withCode } from "#lib/errors";
import {
  ageOn,
  cardProposalForPb,
  detectPersonalBests,
  formatTestValue,
  isPerformanceTestKey,
  performanceTest,
  roundTestValue,
  sport,
  suggestAttributeDeltas,
  validateTestValue,
  wearableGoalReadings,
  type AttributeValues,
  type SportKey,
} from "@academorix/domain";
import { newPublicId } from "@academorix/db";

import {
  CardRow,
  DevAthleteRow,
  DevEnrollmentRow,
  MetricReadingRow,
  SuggestionRow,
  TestResultRow,
  type DevTeam,
  type TestSession,
} from "../../../database/entities/entities";
import {
  loadNormOverrides,
  nameOf,
  normOf,
  rosterOf,
  type Caller,
  type Em,
} from "../functions/model.function";
import type { NewSuggestion } from "../functions/suggestion-notices.function";
import type { RecordedPersonalBestWire } from "../functions/wire.function";

/**
 * The one write path for results (bulk grid, gala times): validates every row first (a bad
 * cell leaves nothing behind — the caller's transaction rolls back), detects PBs against the
 * athlete's earlier results, stores them and queues card suggestions for non-baseline PBs.
 * A newer PB supersedes an older pending suggestion for the same attribute.
 */
export async function storeResults(
  em: Em,
  a: Caller,
  input: {
    session: TestSession;
    team: DevTeam;
    rows: readonly { athleteId: string; testKey: string; value: number }[];
    recordedAt: Date;
    source: "test" | "gala";
  },
): Promise<{
  personalBests: RecordedPersonalBestWire[];
  suggestions: number;
  /** The suggestions this call queued (NL10: their coaches are told after the commit). */
  created: NewSuggestion[];
}> {
  const roster = await rosterOf(em, input.team.id);
  const norms = await loadNormOverrides(em);
  const onTeam = new Map(roster.map((r) => [r.athlete.id as string, r]));
  const errors: Record<string, string> = {};
  input.rows.forEach((row, i) => {
    if (!isPerformanceTestKey(row.testKey))
      errors[`results.${i}.testKey`] = `Unknown test "${row.testKey}"`;
    else {
      const why = validateTestValue(performanceTest(row.testKey), row.value);
      if (why) errors[`results.${i}.value`] = why;
    }
    if (!onTeam.has(row.athleteId))
      errors[`results.${i}.athleteId`] = "This athlete isn't on the team";
  });
  const errs = Object.entries(errors);
  if (errs.length)
    throw withCode(
      APIError.invalidArgument(errs[0]![1]).withDetails({
        fields: errs.map(([field, message]) => ({ field, message })),
      }),
      "development_results_invalid_input",
    );

  const byAthlete = new Map<string, { testKey: string; value: number }[]>();
  for (const r of input.rows)
    byAthlete.set(r.athleteId, [
      ...(byAthlete.get(r.athleteId) ?? []),
      { testKey: r.testKey, value: roundTestValue(performanceTest(r.testKey), r.value) },
    ]);

  const history = await em.find(TestResultRow, {
    athleteId: { $in: [...byAthlete.keys()] as never[] },
  });
  const out: RecordedPersonalBestWire[] = [];
  const created: NewSuggestion[] = [];
  let queued = 0;
  for (const [athleteId, rows] of byAthlete) {
    const { athlete, enrollment } = onTeam.get(athleteId)!;
    const pbs = detectPersonalBests(
      history
        .filter((h) => h.athleteId === athleteId)
        .map((h) => ({
          testKey: h.testKey,
          value: h.value,
          recordedAt: h.recordedAt.toISOString(),
        })),
      rows,
    );
    const flagged = new Set<string>();
    for (const row of rows) {
      const pb = pbs.find(
        (p) => p.testKey === row.testKey && p.value === row.value && !flagged.has(p.testKey),
      );
      if (pb) flagged.add(pb.testKey);
      em.create(TestResultRow, {
        id: newPublicId("testResult"),
        tenantId: a.tenantID as never,
        sessionId: input.session.id,
        athleteId: athlete.id,
        testKey: row.testKey,
        value: row.value,
        recordedAt: input.recordedAt,
        pb: !!pb && !pb.baseline,
        baseline: !!pb?.baseline,
        improvement: pb?.improvement ?? null,
      });
    }
    for (const pb of pbs.filter((p) => !p.baseline)) {
      const test = performanceTest(pb.testKey);
      out.push({
        athleteId: athlete.id,
        athleteName: nameOf(athlete),
        testKey: pb.testKey,
        value: pb.value,
        formatted: formatTestValue(test, pb.value),
        previous: pb.previous,
        improvement: pb.improvement,
      });
      const card = await em.findOne(CardRow, { enrollmentId: enrollment.id as never });
      const values = (card?.values ?? {}) as AttributeValues;
      const norm = normOf(athlete, pb.testKey, pb.value, input.recordedAt, norms);
      const basis = `New PB ${formatTestValue(test, pb.value)}${
        pb.previous !== null ? ` (was ${formatTestValue(test, pb.previous)})` : ""
      }${norm ? ` · P${norm.percentile} for age` : ""}`;
      const proposal = cardProposalForPb({
        sportKey: enrollment.sportKey as never,
        testKey: pb.testKey,
        value: pb.value,
        percentile: norm?.percentile ?? null,
        attributes: values,
        attributeDefs: sport(enrollment.sportKey).attributeSet.attributes,
        basis,
      });
      if (!proposal) continue;
      await supersedePending(em, enrollment.id, proposal.attribute, input.recordedAt);
      const suggestionId = newPublicId("suggestion");
      created.push({
        id: suggestionId,
        athleteId: athlete.id as string,
        teamId: input.team.id as string,
      });
      em.create(SuggestionRow, {
        id: suggestionId,
        tenantId: a.tenantID as never,
        athleteId: athlete.id,
        enrollmentId: enrollment.id,
        teamId: input.team.id,
        source: input.source,
        testKey: pb.testKey,
        value: pb.value,
        attribute: proposal.attribute,
        fromValue: proposal.from,
        toValue: proposal.to,
        basis: proposal.basis,
        status: "pending",
        createdAt: input.recordedAt,
        decidedBy: null,
        decidedByName: null,
        decidedAt: null,
        note: null,
        appliedAt: null,
      });
      queued++;
    }
  }
  const keys = new Set(input.session.testKeys);
  for (const r of input.rows) keys.add(r.testKey);
  input.session.testKeys = [...keys];
  await em.flush();
  return { personalBests: out, suggestions: queued, created };
}

/** A newer proposal for the same attribute rejects the older pending one. */
export async function supersedePending(em: Em, enrollmentId: string, attribute: string, at: Date) {
  const old = await em.find(SuggestionRow, {
    enrollmentId: enrollmentId as never,
    attribute,
    status: "pending",
  });
  for (const s of old) {
    s.status = "rejected";
    s.note = "Superseded by a newer suggestion";
    s.decidedAt = at;
  }
}

/**
 * Wearable sessions → goal-metric readings (`wearable.*`), so performance goals on a wearable
 * metric track `current`. `recent` carries up to 10 sessions; each (athlete, metric, session
 * start) is stored once, so redelivery and overlapping `recent` windows add nothing.
 */
export async function recordWearableReadings(
  em: Em,
  m: {
    tenantId: string;
    athleteId: string;
    recent: {
      startsAt: string;
      maxSprintSpeedMps: number | null;
      accelerationS: number | null;
      shotCount: number;
      maxShotSpeedMps: number | null;
    }[];
  },
): Promise<number> {
  const rows = m.recent.flatMap((s) => {
    const at = new Date(s.startsAt);
    return Number.isNaN(at.getTime())
      ? []
      : wearableGoalReadings(s).map((r) => ({ ...r, measuredAt: at }));
  });
  if (!rows.length) return 0;
  const seen = new Set(
    (
      await em.find(MetricReadingRow, {
        athleteId: m.athleteId as never,
        metricKey: { $in: [...new Set(rows.map((r) => r.metricKey))] },
        measuredAt: {
          $in: [...new Set(rows.map((r) => r.measuredAt.getTime()))].map((t) => new Date(t)),
        },
      })
    ).map((r) => `${r.metricKey}@${r.measuredAt.getTime()}`),
  );
  let added = 0;
  for (const r of rows) {
    const k = `${r.metricKey}@${r.measuredAt.getTime()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    em.create(MetricReadingRow, {
      id: newPublicId("metricReading"),
      tenantId: m.tenantId as never,
      athleteId: m.athleteId as never,
      metricKey: r.metricKey,
      value: r.value,
      source: "footbar",
      measuredAt: r.measuredAt,
    });
    added++;
  }
  await em.flush();
  return added;
}

/**
 * Wearable data → card suggestions (the `wearable-session-imported` event). Runs the domain's
 * `suggestAttributeDeltas` on the athlete's current card; a coach approves, approval only
 * pre-fills the assessment. Redelivery is harmless: an identical pending proposal is kept.
 */
export async function applyWearableSession(
  em: Em,
  m: {
    tenantId: string;
    athleteId: string;
    sportKey: string | null;
    matchedTeamId: string | null;
    recent: {
      startsAt: string;
      durationS: number;
      playingTimeS: number | null;
      maxSprintSpeedMps: number | null;
      accelerationS: number | null;
      shotCount: number;
      maxShotSpeedMps: number | null;
    }[];
    occurredAt: string;
  },
  /** Collects the suggestions this call queued (NL10: their coaches are told after the commit). */
  created: NewSuggestion[] = [],
): Promise<number> {
  const athlete = await em.findOne(DevAthleteRow, { id: m.athleteId as never });
  if (!athlete) return 0;
  await recordWearableReadings(em, m);
  const ens = await em.find(
    DevEnrollmentRow,
    { athleteId: m.athleteId as never, endedOn: null },
    { filters: { scope: false } },
  );
  const e =
    ens.find((x) => x.teamId === m.matchedTeamId) ??
    ens.find((x) => x.sportKey === (m.sportKey ?? "football")) ??
    null;
  if (!e) return 0;
  const card = await em.findOne(CardRow, { enrollmentId: e.id as never });
  const drafts = suggestAttributeDeltas(
    e.sportKey as SportKey,
    "footbar",
    (card?.values ?? {}) as AttributeValues,
    m.recent.map((r) => ({
      ...r,
      distanceM: 0,
      hsrPlusM: null,
      sprintCount: 0,
      avgSprintSpeedMps: null,
      runCount: null,
      stopAndGo: null,
      avgShotSpeedMps: null,
      passCount: 0,
      activityPct: null,
      rating: null,
      splits: [],
    })),
    ageOn(athlete.dateOfBirth),
  );
  const at = new Date(m.occurredAt);
  let queued = 0;
  for (const d of drafts) {
    const same = await em.findOne(SuggestionRow, {
      enrollmentId: e.id as never,
      attribute: d.attribute,
      status: "pending",
      source: "wearable",
      toValue: d.to,
    });
    if (same) continue;
    await supersedePending(em, e.id, d.attribute, at);
    const ev = d.evidence[0];
    const suggestionId = newPublicId("suggestion");
    created.push({
      id: suggestionId,
      athleteId: e.athleteId as string,
      teamId: e.teamId as string,
    });
    em.create(SuggestionRow, {
      id: suggestionId,
      tenantId: m.tenantId as never,
      athleteId: e.athleteId,
      enrollmentId: e.id,
      teamId: e.teamId,
      source: "wearable",
      testKey: null,
      value: ev?.value ?? d.to,
      attribute: d.attribute,
      fromValue: d.from,
      toValue: d.to,
      basis: d.evidence.map((x) => x.basis).join(" · ") || "Wearable data",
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
  await em.flush();
  return queued;
}
