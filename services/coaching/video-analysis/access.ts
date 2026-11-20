import { APIError } from "encore.dev/api";
import { competition, config, safety } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";

/*
 * Who may do what (the server's answer; screens only hide). Every read and write goes through
 * the owning services as the caller:
 *
 * - `video.analysis` (a tenant capability flag, off everywhere): off → every endpoint answers
 *   not_found and no workflow starts.
 * - The coach of a fixture's team: `competition.fixture` as the caller answers the fixture and
 *   `canEnterResult` (competitions.results.enter on that team); anyone else gets not_found.
 * - Consent: `safety.videoConsents` (ids in, ids out) — only those athletes can be identified or
 *   measured, re-checked at every assignment, approval and family read.
 * - Families: `safety.relations` (their children, their own athlete record) and, for the adult
 *   rule, the athlete's age from `safety.careContext`.
 */

export const VIDEO_FLAG = "video.analysis";
export const NOT_FOUND = "not found";

type Caller = AuthData & { tenantID: string };

/** Off: not_found (the feature does not exist for this academy). */
export async function requireVideoOn(a: Caller): Promise<void> {
  const on = (await config.capabilityFlag({ key: "video.analysis" }, { authData: a })).on;
  if (!on) throw APIError.notFound(NOT_FOUND);
}

/**
 * `video.analysis.calibration` (tenant, off everywhere): off → the calibration endpoints answer
 * not_found and no calibration reaches the worker.
 */
export async function calibrationOn(a: Caller): Promise<boolean> {
  return (await config.capabilityFlag({ key: "video.analysis.calibration" }, { authData: a })).on;
}

/**
 * `video.analysis.playerStats` (tenant, off everywhere): off → minutes, involvements and heat
 * maps are dropped at ingest (never stored, shown or sent to development).
 */
export async function playerStatsOn(a: Caller): Promise<boolean> {
  return (await config.capabilityFlag({ key: "video.analysis.playerStats" }, { authData: a })).on;
}

/**
 * `video.studioMoment` (tenant, off everywhere): off → the worker is not asked for sampled
 * positions, any a result carries are dropped at ingest, and the moment endpoints answer not_found.
 */
export async function studioMomentOn(a: Caller): Promise<boolean> {
  return (await config.capabilityFlag({ key: "video.studioMoment" }, { authData: a })).on;
}

/** The runner flag's value for the caller ("fake" everywhere). */
export async function runnerValue(a: Caller): Promise<string> {
  return (await config.capabilityText({ key: "video.analysis.runner" }, { authData: a })).value;
}

export interface CoachedFixture {
  fixtureId: string;
  teamId: string;
  sportKey: string;
  teamSide: "home" | "away";
  startsAt: string;
  /** The fixture's venue name (the calibration key, normalised by `videoVenueKey`). */
  venue: string;
  roster: { athleteId: string; name: string; jersey: number | null }[];
}

/** The fixture, when the caller coaches its (our) team; otherwise not_found. */
export async function coachedFixture(a: Caller, fixtureId: string): Promise<CoachedFixture> {
  let f: Awaited<ReturnType<typeof competition.fixture>>;
  try {
    f = await competition.fixture({ id: fixtureId }, { authData: a });
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "not_found" || code === "invalid_argument" || code === "permission_denied")
      throw APIError.notFound(NOT_FOUND);
    throw e;
  }
  const side = f.ourSide === "home" || f.ourSide === "away" ? f.ourSide : null;
  if (!f.team || !side || !f.canEnterResult) throw APIError.notFound(NOT_FOUND);
  return {
    fixtureId: f.id,
    teamId: f.team.id,
    sportKey: f.sportKey,
    teamSide: side,
    startsAt: f.startsAt,
    venue: f.venue,
    roster: f.roster,
  };
}

/** Of these athletes, the ones with a current video analysis consent (opt-in). */
export async function consentedAthletes(a: Caller, ids: readonly string[]): Promise<Set<string>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Set();
  const r = await safety.videoConsents({ athleteIds: unique }, { authData: a });
  return new Set(r.allowed);
}

/**
 * The athletes a family member may see video numbers for: their children, and themself when
 * they are an adult athlete (an athlete under 18 sees results through their guardian only).
 */
export async function familyAthletes(a: Caller): Promise<Map<string, string>> {
  const rel = await safety.relations({ authData: a });
  const ids = new Set(rel.childIds);
  if (rel.selfAthleteId) ids.add(rel.selfAthleteId);
  if (!ids.size) return new Map();
  const ctx = await safety.careContext({ athleteIds: [...ids] }, { authData: a });
  const out = new Map<string, string>();
  for (const x of ctx.athletes) {
    const own = x.id === rel.selfAthleteId && !rel.childIds.includes(x.id);
    if (own && x.age < 18) continue;
    out.set(x.id, x.firstName);
  }
  return out;
}
