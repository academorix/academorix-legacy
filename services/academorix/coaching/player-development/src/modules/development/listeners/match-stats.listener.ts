import {
  liveMatchEvents,
  MILESTONE_LABEL,
  milestoneKey,
  milestonesFor,
  minutesFromLog,
  scorersFromLog,
  type MatchLogEvent,
  type MatchLogKind,
  type MatchMilestone,
} from "@academorix/domain";
import { newPublicId, toPublicId, withTenant } from "@academorix/db";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { competitions as competition, config } from "~encore/clients";

import {
  matchEvents,
  type MatchEventsV1,
} from "../../../../../competitions/src/infra/topics";
import { announce, recordChange } from "#lib/realtime/changes";
import { authAs } from "#lib/synthetic-auth";
import { recordChanged } from "../../../../../../../platform/live/src/infra/topics";
import { grantMilestoneAward } from "../actions/api-awards.action";
import {
  AthleteMatchStatRow,
  AthleteSeasonStatRow,
  DevTeamRow,
  MilestoneAwardRow,
} from "../../../database/entities/entities";
import { awardIssued } from "../../../infra/topics";
import type { Em } from "../functions/model.function";
import { getOrm } from "../../../database/orm";
import type { SeasonMatchStatsWire } from "../functions/wire.function";

/*
 * Real-time profiles (plan ai-full-scope §16, M1 + M2): development follows
 * `competition.match-events` while `match.realtimeProfiles` is on for the academy.
 *
 * Every message recomputes the fixture from competition's log (ids only, `matchFacts`), so the
 * order of delivery, a redelivery or a void never double counts: appearances (on the pitch at
 * some point), minutes, goals, assists, and a clean sheet at full time for everyone who played
 * when the other side didn't score. Season totals are the sum of the season's match rows. At the
 * confirmed full time the milestones (first goal, 10 appearances, hat-trick) become awards with
 * a celebration, once each (`milestone_awards`). The PlayerCard refreshes through a live notice
 * (`player_card`, ids only). Footbar data joins the card from the wearables sync as before.
 */

export const REALTIME_FLAG = "match.realtimeProfiles";
const NIL_USER = toPublicId("user", "00000000-0000-0000-0000-000000000000");

export interface MatchStatsOutcome {
  skipped: boolean;
  athletes: string[];
  milestones: { athleteId: string; kind: MatchMilestone; awardId: string }[];
  refreshed: string[];
}

const flagOn = async (tenantId: string) =>
  (
    await config.capabilityFlag(
      { key: REALTIME_FLAG },
      { authData: authAs({ tenantID: tenantId, name: "Development" }) },
    )
  ).on;

/** Handler of `development-match-events` (exported for tests: `encore test` doesn't deliver Pub/Sub). */
export async function onMatchEvents(m: MatchEventsV1): Promise<MatchStatsOutcome> {
  const none: MatchStatsOutcome = { skipped: true, athletes: [], milestones: [], refreshed: [] };
  if (m.version !== 1) return none;
  if (m.kind === "note" || m.kind === "shot") return none;
  if (!(await flagOn(m.tenantId))) return none;
  return recomputeFixtureStats({ tenantId: m.tenantId, fixtureId: m.fixtureId });
}

/**
 * Recompute one fixture's match rows, the season totals of everyone touched and, once full time
 * is confirmed, the milestones, from competition's log. The subscriber above runs it while the
 * realtime flag is on; the demo world's Match Day step runs it directly (demo-match-stats.ts).
 */
export async function recomputeFixtureStats(m: {
  tenantId: string;
  fixtureId: string;
}): Promise<MatchStatsOutcome> {
  const facts = await competition.matchFacts({ tenantId: m.tenantId, fixtureId: m.fixtureId });
  const events: MatchLogEvent[] = facts.events.map((e) => ({
    id: e.id,
    clientEventId: e.id,
    kind: e.kind as MatchLogKind,
    minute: e.minute,
    period: e.period,
    side: (e.side ?? null) as MatchLogEvent["side"],
    athleteId: e.athleteId,
    assistAthleteId: e.assistAthleteId,
    inAthleteId: e.inAthleteId,
    outAthleteId: e.outAthleteId,
    card: null,
    onPitch: e.onPitch,
    recordedAt: e.recordedAt,
    voidedAt: e.voidedAt,
  }));
  const live = liveMatchEvents(events);
  const phase = facts.state.phase;
  const mins = minutesFromLog(live, phase === "live" ? facts.state.minute : undefined);
  const { goals, assists } = scorersFromLog(live);
  const starters = new Set(live.find((e) => e.kind === "kickoff")?.onPitch ?? []);
  const cleanSheet = phase === "full_time" && facts.state.theirs === 0;
  const seasonKey = facts.seasonId ?? "none";
  const playedAt = new Date(facts.startsAt);
  const now = new Date();
  const out: MatchStatsOutcome = { skipped: false, athletes: [], milestones: [], refreshed: [] };
  const issued: { awardId: string; athleteId: string; templateName: string; kind: string }[] = [];
  await withTenant(await getOrm(), { tenantID: m.tenantId }, async (em: Em) => {
    const existing = await em.find(AthleteMatchStatRow, { fixtureId: m.fixtureId as never });
    const played = new Set([...mins.appeared, ...goals.keys(), ...assists.keys()]);
    for (const row of existing) if (!played.has(row.athleteId as string)) em.remove(row);
    for (const athleteId of played) {
      const data = {
        teamId: facts.teamId as never,
        seasonKey,
        started: starters.has(athleteId),
        minutes: mins.minutes.get(athleteId) ?? 0,
        goals: goals.get(athleteId) ?? 0,
        assists: assists.get(athleteId) ?? 0,
        cleanSheet: cleanSheet && mins.appeared.has(athleteId),
        playedAt,
        updatedAt: now,
      };
      const row = existing.find((r) => r.athleteId === athleteId);
      if (row) Object.assign(row, data);
      else
        em.create(AthleteMatchStatRow, {
          athleteId: athleteId as never,
          fixtureId: m.fixtureId as never,
          tenantId: m.tenantId as never,
          ...data,
        });
    }
    await em.flush();
    const touched = [...new Set([...played, ...existing.map((r) => r.athleteId as string)])];
    for (const athleteId of touched) await refreshSeason(em, m.tenantId, athleteId, seasonKey, now);
    out.athletes = touched;
    out.refreshed = touched;

    // Milestones: only once full time is confirmed (the result can't change any more).
    if (!facts.confirmed) return;
    const team = await em.findOne(
      DevTeamRow,
      { id: facts.teamId as never },
      { filters: { scope: false } },
    );
    const issuedBy = (team?.coachUserIds[0] as string | undefined) ?? NIL_USER;
    for (const athleteId of mins.appeared) {
      const career = await em.find(AthleteMatchStatRow, { athleteId: athleteId as never });
      const before = career
        .filter((r) => r.fixtureId !== m.fixtureId)
        .reduce((t, r) => ({ appearances: t.appearances + 1, goals: t.goals + r.goals }), {
          appearances: 0,
          goals: 0,
        });
      const awarded = new Set(
        (await em.find(MilestoneAwardRow, { athleteId: athleteId as never })).map((x) =>
          milestoneKey(x.kind as MatchMilestone, x.fixtureId as string),
        ),
      );
      const kinds = milestonesFor({
        athleteId,
        fixtureId: m.fixtureId,
        before,
        fixture: { appeared: true, goals: goals.get(athleteId) ?? 0 },
        awarded,
      });
      for (const kind of kinds) {
        const g = await grantMilestoneAward(em, m.tenantId, {
          athleteId,
          teamId: facts.teamId,
          label: MILESTONE_LABEL[kind],
          reason: `${facts.teamName} · ${facts.startsAt.slice(0, 10)}`,
          issuedBy,
          at: now,
        });
        em.create(MilestoneAwardRow, {
          id: newPublicId("milestoneAward"),
          tenantId: m.tenantId as never,
          athleteId: athleteId as never,
          kind,
          fixtureId: m.fixtureId as never,
          awardId: g.awardId as never,
          celebrate: true,
          createdAt: now,
        });
        out.milestones.push({ athleteId, kind, awardId: g.awardId });
        issued.push({ awardId: g.awardId, athleteId, templateName: g.templateName, kind });
      }
    }
    await em.flush();
  });
  for (const a of issued)
    try {
      await awardIssued.publish({
        version: 1,
        dedupeKey: `award-issued:${a.awardId}`,
        tenantId: m.tenantId,
        kind: "issued",
        awardId: a.awardId,
        athleteId: a.athleteId,
        templateName: a.templateName,
        level: null,
        occurredAt: now.toISOString(),
        celebration: true,
        milestone: a.kind,
        fixtureId: m.fixtureId,
        teamId: facts.teamId,
        scopePath: facts.scopePath,
      });
    } catch (e) {
      warn("award-issued publish failed for a milestone", { error: String(e) });
    }
  for (const athleteId of out.refreshed)
    await announce(
      recordChanged.publish(
        recordChange(m.tenantId, facts.scopePath, "player_card", athleteId, "update"),
      ),
    );
  return out;
}

async function refreshSeason(
  em: Em,
  tenantId: string,
  athleteId: string,
  seasonKey: string,
  now: Date,
) {
  const rows = await em.find(AthleteMatchStatRow, { athleteId: athleteId as never, seasonKey });
  const totals = rows.reduce(
    (t, r) => ({
      appearances: t.appearances + 1,
      minutes: t.minutes + r.minutes,
      goals: t.goals + r.goals,
      assists: t.assists + r.assists,
      cleanSheets: t.cleanSheets + (r.cleanSheet ? 1 : 0),
    }),
    { appearances: 0, minutes: 0, goals: 0, assists: 0, cleanSheets: 0 },
  );
  const row = await em.findOne(AthleteSeasonStatRow, { athleteId: athleteId as never, seasonKey });
  if (!rows.length) {
    if (row) em.remove(row);
  } else if (row) Object.assign(row, totals, { updatedAt: now });
  else
    em.create(AthleteSeasonStatRow, {
      athleteId: athleteId as never,
      seasonKey,
      tenantId: tenantId as never,
      ...totals,
      updatedAt: now,
    });
  await em.flush();
}

/** An athlete's current season totals (the card extras read them; null when none recorded). */
export async function seasonStatsOf(
  em: Em,
  athleteId: string,
): Promise<SeasonMatchStatsWire | null> {
  const rows = await em.find(
    AthleteSeasonStatRow,
    { athleteId: athleteId as never },
    { orderBy: { updatedAt: "desc" } },
  );
  const r = rows[0];
  if (!r) return null;
  const celebrate = await em.find(MilestoneAwardRow, {
    athleteId: athleteId as never,
    celebrate: true,
  });
  return {
    seasonKey: r.seasonKey,
    appearances: r.appearances,
    minutes: r.minutes,
    goals: r.goals,
    assists: r.assists,
    cleanSheets: r.cleanSheets,
    milestones: celebrate.map((x) => ({
      kind: x.kind,
      awardId: (x.awardId as string | null) ?? null,
      fixtureId: x.fixtureId as string,
    })),
  };
}

export const _matchEvents = new Subscription(matchEvents, "development-match-events", {
  handler: async (m) => {
    await onMatchEvents(m);
  },
});
