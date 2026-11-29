import { ageOn, isSkillChallengeKind } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { guard, coded } from "../../../../../../lib/errors";
import {
  DevEnrollmentRow,
  DevTeamRow,
  MetricReadingRow,
} from "../../../database/entities/entities";
import {
  activeEnrollments,
  athletesById,
  canOnTeam,
  canReadTeam,
  loadViewer,
  rosterOf,
  teamOr404,
  type Caller,
  type Em,
  type Viewer,
} from "../functions/model";
import { getOrm } from "../../../database/orm";

/*
 * Skills challenges → development (AI scope wave 2; `video.skillsChallenges`). Internal only,
 * called by vision/video-analysis as the caller:
 *
 * - `skillsTeam` / `skillsTeams`: the team (name, sport), whether the caller coaches it (the
 *   `development.tests.record` grant on the team — the same permission as recording a performance
 *   test) or reads it as staff, its roster, and which athletes are the caller's own (their
 *   children; themself when 18 or over). The roster stays server-side: video-analysis applies the
 *   leaderboard privacy rule before anything reaches a family.
 * - `recordSkillResult`: a counted attempt becomes a metric reading `skills.<kind>` with source
 *   `skills`, once per attempt (the reading's time is the attempt's), so it shows on progress.
 * - `forgetSkillResults`: a rejected attempt's reading, or every skills reading of an athlete
 *   whose video analysis consent was withdrawn.
 *
 * No migration: metric_readings.source and metric_key are unconstrained text.
 */

export const SKILLS_SOURCE = "skills";
export const skillMetricKey = (kind: string) => `skills.${kind}`;

const inTenant = async <T>(tenantId: string, fn: (em: Em) => Promise<T>) =>
  withTenant(await getOrm(), { tenantID: tenantId }, fn);

export interface SkillsRosterEntryWire {
  athleteId: string;
  firstName: string;
  lastName: string;
}

export interface SkillsTeamWire {
  team: { id: string; name: string; sportKey: string };
  /** May set and manage challenges (the team's coach). */
  coach: boolean;
  /** Reads the whole team (its coaches and academy staff above it). */
  staff: boolean;
  /** The caller's own athletes on this team (children; themself when 18 or over). */
  own: string[];
  roster: SkillsRosterEntryWire[];
}

/** The caller's own athletes: their children, and themself when an adult athlete. */
async function ownAthletes(em: Em, v: Viewer): Promise<Set<string>> {
  const own = new Set(v.childIds);
  if (v.selfAthleteId && !own.has(v.selfAthleteId)) {
    const self = (await athletesById(em, [v.selfAthleteId])).get(v.selfAthleteId);
    if (self && ageOn(self.dateOfBirth) >= 18) own.add(v.selfAthleteId);
  }
  return own;
}

export const skillsTeam = api(
  { expose: false, auth: true, method: "POST", path: "/internal/development/skills/team" },
  async (req: { teamId: string }): Promise<SkillsTeamWire> =>
    guard(async () => {
      const a = tenantCaller() as Caller;
      fromPublicId("team", req.teamId);
      return inTenant(a.tenantID, async (em) => {
        const team = await teamOr404(em, req.teamId);
        const v = await loadViewer(em, a);
        const roster = await rosterOf(em, team.id);
        const mine = await ownAthletes(em, v);
        const own = roster.map((r) => r.athlete.id as string).filter((id) => mine.has(id));
        const coach = canOnTeam(a, "development.tests.record", team);
        const staff = canReadTeam(a, team);
        if (!coach && !staff && own.length === 0)
          throw coded.notFound("development_team_not_found", "team not found");
        return {
          team: { id: team.id, name: team.name, sportKey: team.sportKey },
          coach,
          staff,
          own,
          roster: roster.map((r) => ({
            athleteId: r.athlete.id,
            firstName: r.athlete.firstName,
            lastName: r.athlete.lastName,
          })),
        };
      });
    }),
);

export interface SkillsTeamRefWire {
  id: string;
  name: string;
  sportKey: string;
  coach: boolean;
  /** The caller's own athletes on it (first names), for the family's view. */
  own: { athleteId: string; firstName: string }[];
}

/** The teams the caller coaches or reads as staff, and the teams their own athletes play on. */
export const skillsTeams = api(
  { expose: false, auth: true, method: "POST", path: "/internal/development/skills/teams" },
  async (): Promise<{ teams: SkillsTeamRefWire[] }> =>
    guard(async () => {
      const a = tenantCaller() as Caller;
      return inTenant(a.tenantID, async (em) => {
        const v = await loadViewer(em, a);
        const mine = await ownAthletes(em, v);
        const ens = await activeEnrollments(em, [...mine]);
        const athletes = await athletesById(em, [...mine]);
        const all = await em.find(
          DevTeamRow,
          { status: { $ne: "archived" } },
          { filters: { scope: false }, orderBy: { name: "asc" } },
        );
        const out: SkillsTeamRefWire[] = [];
        for (const t of all) {
          const coach = canOnTeam(a, "development.tests.record", t);
          const own = ens
            .filter((e) => e.teamId === t.id)
            .map((e) => ({
              athleteId: e.athleteId as string,
              firstName: athletes.get(e.athleteId)?.firstName ?? "",
            }));
          if (coach || own.length)
            out.push({ id: t.id, name: t.name, sportKey: t.sportKey, coach, own });
        }
        return { teams: out.slice(0, 100) };
      });
    }),
);

/** A counted attempt on the athlete's progress (`skills.<kind>`, once per attempt). */
export const recordSkillResult = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/development/skills/results",
    tags: ["writes-as-caller"],
  },
  async (req: {
    attemptId: string;
    athleteId: string;
    teamId: string;
    kind: string;
    value: number;
    measuredAt: string;
  }): Promise<{ recorded: boolean }> =>
    guard(async () => {
      const a = tenantCaller() as Caller;
      fromPublicId("skillAttempt", req.attemptId);
      fromPublicId("athlete", req.athleteId);
      fromPublicId("team", req.teamId);
      if (!isSkillChallengeKind(req.kind))
        throw coded.invalidArgument("development_unknown_challenge", "Unknown challenge");
      if (!Number.isFinite(req.value) || req.value < 0)
        throw coded.invalidArgument(
          "development_value_must_be_zero_or_more",
          "value must be zero or more",
        );
      const at = new Date(req.measuredAt);
      if (Number.isNaN(at.getTime()))
        throw coded.invalidArgument(
          "development_measuredat_is_not_date",
          "measuredAt is not a date",
        );
      return inTenant(a.tenantID, async (em) => {
        const on = await em.findOne(
          DevEnrollmentRow,
          { athleteId: req.athleteId as never, teamId: req.teamId as never, endedOn: null },
          { filters: { scope: false } },
        );
        if (!on) throw coded.notFound("development_athlete_not_found", "athlete not found");
        const key = skillMetricKey(req.kind);
        const have = await em.findOne(MetricReadingRow, {
          athleteId: req.athleteId as never,
          metricKey: key,
          measuredAt: at,
        });
        if (have) return { recorded: false };
        em.create(MetricReadingRow, {
          id: newPublicId("metricReading"),
          tenantId: a.tenantID as never,
          athleteId: req.athleteId as never,
          metricKey: key,
          value: req.value,
          source: SKILLS_SOURCE,
          measuredAt: at,
        });
        await em.flush();
        return { recorded: true };
      });
    }),
);

/**
 * Remove skills readings (video-analysis, no caller): one attempt's (`kind` + `measuredAt`, when a
 * coach rejects a counted attempt) or all of an athlete's (a video analysis consent withdrawal).
 * The tenant comes from video-analysis' own rows or the safety event, never from a client.
 */
export const forgetSkillResults = api(
  { expose: false, method: "POST", path: "/internal/development/skills/results/forget" },
  async (req: {
    tenantId: string;
    athleteId: string;
    kind?: string;
    measuredAt?: string;
  }): Promise<{ readings: number }> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      fromPublicId("athlete", req.athleteId);
      const one = req.kind && req.measuredAt;
      return inTenant(req.tenantId, async (em) => ({
        readings: await em.nativeDelete(MetricReadingRow, {
          athleteId: req.athleteId as never,
          source: SKILLS_SOURCE,
          ...(one
            ? { metricKey: skillMetricKey(req.kind!), measuredAt: new Date(req.measuredAt!) }
            : {}),
        }),
      }));
    }),
);
