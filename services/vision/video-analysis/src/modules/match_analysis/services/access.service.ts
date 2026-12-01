import { APIError } from "encore.dev/api";
import { competition, config, safety, scheduling } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { holdsAsStaff } from "#lib/authz";
import { coachPaths } from "#lib/coach-scope";
import { allowedOn, isOwnerOrAdmin } from "#lib/relations";
import { recordAudit } from "../../video_analysis/functions/audit-publish.function";
import {
  ASSESSMENT_SIGNED_FLAG,
  CLOUDRUN_GPU,
  GPU_TRANSFER_FLAG,
  isCloudRunRunner,
  US_FALLBACK_FLAG,
  type RunnerChoice,
  type VideoRunnerKind,
  type VideoStoreSwitch,
} from "../functions/runner-choice.function";
import { teamAccessPolicy } from "../../skills_challenges/listeners/skills-settings.listener";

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

/**
 * `video.analysis.matchData` (tenant, off in production, ACA-2829): off → the worker is not asked
 * for a pass's receiver and end point, sides, periods, press or set pieces, any a result carries
 * are dropped at ingest, and the match-data, periods, tags and playlists endpoints answer not_found.
 */
export async function matchDataOn(a: Caller): Promise<boolean> {
  return (await config.capabilityFlag({ key: "video.analysis.matchData" }, { authData: a })).on;
}

/**
 * `video.analysis.dataPlatform` (tenant, off in production, ACA-2834, ADR 0080): off → no tracking
 * file is kept, no tracking job starts, nothing is aggregated or indexed and the analytics, recompute
 * and search endpoints answer not_found.
 */
export async function dataPlatformOn(a: Caller): Promise<boolean> {
  return (await config.capabilityFlag({ key: "video.analysis.dataPlatform" }, { authData: a })).on;
}

/**
 * `video.passMap` (tenant, off everywhere): off → the pass map endpoint answers not_found (the
 * feature does not exist for this academy). It reads events already stored; nothing is asked of
 * the worker.
 */
export async function passMapOn(a: Caller): Promise<boolean> {
  return (await config.capabilityFlag({ key: "video.passMap" }, { authData: a })).on;
}

/**
 * `video.matchNote` (tenant, off everywhere): off → every spoken-note endpoint answers not_found
 * and nothing is stored.
 */
export async function matchNoteOn(a: Caller): Promise<boolean> {
  return (await config.capabilityFlag({ key: "video.matchNote" }, { authData: a })).on;
}

/** One kind's runner flag value for the caller ("fake" everywhere; runner-choice.ts). */
async function runnerFlagValue(a: Caller, kind: VideoRunnerKind): Promise<string> {
  const as = { authData: a };
  switch (kind) {
    case "match":
      return (await config.capabilityText({ key: "video.analysis.runner" }, as)).value;
    case "highlights":
      return (await config.capabilityText({ key: "video.highlights.runner" }, as)).value;
    case "skills":
      return (await config.capabilityText({ key: "video.skills.runner" }, as)).value;
    case "trialDay":
      return (await config.capabilityText({ key: "video.trialDay.runner" }, as)).value;
  }
}

/**
 * `video.privacy.assessmentSigned` from the flag store (set only by an operator after the owner
 * signs the DPIA); false when it can't be read, so "cloudrun" fails closed.
 */
async function videoAssessmentSigned(): Promise<boolean> {
  return storeSwitch(ASSESSMENT_SIGNED_FLAG);
}

/**
 * A global switch from the flag store: on only when an operator set it there (a default never
 * counts); false when it can't be read, so every GPU rule fails closed.
 */
export async function storeSwitch(key: VideoStoreSwitch): Promise<boolean> {
  try {
    const f = await config.platformCapabilityFlag({ key });
    return f.on && f.source === "store";
  } catch {
    return false;
  }
}

/**
 * What the server chooses a kind's runner from: its own flag's value and, when that value is
 * "cloudrun" or "cloudrun-gpu", the privacy switch; for "cloudrun-gpu" also the transfer assessment
 * (`video.privacy.gpuTransferAssessed`) and the US fallback switch (`video.gpu.usFallback`). All are
 * read here, never taken from the client. The selectors (`runnerFor`, `clipRunnerFor`,
 * `skillRunnerFor`) refuse "cloudrun" unless it is signed, and "cloudrun-gpu" unless both are on.
 */
export async function runnerChoice(a: Caller, kind: VideoRunnerKind): Promise<RunnerChoice> {
  const value = await runnerFlagValue(a, kind);
  const v = value.trim();
  if (!isCloudRunRunner(v)) return { kind, value, assessmentSigned: false };
  const assessmentSigned = await videoAssessmentSigned();
  if (v !== CLOUDRUN_GPU) return { kind, value, assessmentSigned };
  const [gpuTransferAssessed, usFallback] = await Promise.all([
    storeSwitch(GPU_TRANSFER_FLAG),
    storeSwitch(US_FALLBACK_FLAG),
  ]);
  return { kind, value, assessmentSigned, gpuTransferAssessed, usFallback };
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

/**
 * The fixture, when the caller coaches its (our) team; otherwise not_found. Two checks of
 * `competitions.results.enter`: here, that the caller holds it as staff at all (unconditionally,
 * or on their own teams as a coach does), so a family member or an athlete is refused before
 * anything is asked; then competition, asked as the caller, answers whether it covers THIS
 * fixture's team (`canEnterResult`).
 */
export async function coachedFixture(a: Caller, fixtureId: string): Promise<CoachedFixture> {
  if (!holdsAsStaff(a, "competitions.results.enter")) throw APIError.notFound(NOT_FOUND);
  return fixtureCoachedBy(a, fixtureId);
}

/** Whether the caller holds the coach key as staff at all: the coach path of a shared read. */
export const onCoachPath = (a: Caller): boolean => holdsAsStaff(a, "competitions.results.enter");

/**
 * The second check of `coachedFixture` alone: competition, asked as the caller, answers whether
 * they coach THIS fixture's team (`canEnterResult`); otherwise not_found. Only for a caller already
 * on the coach path (`onCoachPath`), which is the first check.
 */
export async function fixtureCoachedBy(a: Caller, fixtureId: string): Promise<CoachedFixture> {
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
  // And here, on the team's own node (ACA-2649): the coach key held there, unconditionally or as
  // the team's coach (competition's own `canEnterResult` check). A grant on another branch never
  // reaches this fixture's video. Asked as the caller, like the fixture above: a call with no
  // request behind it (a job, a workflow step, a suite) has no auth of its own to lend, and the
  // team must be read in the same academy and as the same person the fixture was.
  const team = (await scheduling.teamsInfo({ teamIds: [f.team.id] }, { authData: a })).teams[0];
  if (
    !team ||
    !allowedOn(a, "competitions.results.enter", {
      type: "team",
      id: team.id,
      scopePath: team.scopePath,
      ownerIds: [team.id],
    })
  )
    throw APIError.notFound(NOT_FOUND);
  // An owner or admin who is not a coach opens a team's video by the academy's policy
  // (`video.teamAccess.ownerAdminView`): by default allowed with EACH VIEW LOGGED, or refused when
  // the academy chose "coaches and families only". A person who also holds a coach grant is
  // treated as a coach (never refused; logged anyway when they are an owner or admin). The view is
  // audited (`record.viewed`), like a medical read, deduplicated per viewer and fixture for ten
  // minutes (a page load makes many reads); the family's access-log line is written next to it.
  if (isOwnerOrAdmin(a)) {
    const coaches = coachPaths(a).length > 0;
    if (!coaches && (await teamAccessPolicy(a.tenantID)) !== "owner_admin_logged")
      throw APIError.notFound(NOT_FOUND);
    await recordAudit(a, a.tenantID, {
      action: "record.viewed",
      scopePath: a.grantedPaths[0] ?? "",
      target: { type: "video_match", id: f.id, label: f.team.name },
      reason: "Owner or admin view of a team's match video",
      dedupeKey: `video-team-view:${a.userID}:${f.id}:${Math.floor(Date.now() / VIEW_WINDOW_MS)}`,
    });
    await recordFamilyAccessLines(
      a,
      f.roster.map((r) => r.athleteId),
    );
  }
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

/** Ten minutes: the same viewer opening the same fixture's video again is one logged view. */
const VIEW_WINDOW_MS = 10 * 60_000;

/**
 * The family's access-log line for the consented children of a match an owner or admin viewed,
 * written by safety next to the `record.viewed` audit.
 */
async function recordFamilyAccessLines(a: Caller, rosterIds: readonly string[]): Promise<void> {
  // Only the children whose video can be seen at all (a current consent) have a line; a failure
  // here fails the read: a view that cannot be logged is not allowed (safety dedupes per ten minutes).
  const consented = await consentedAthletes(a, rosterIds);
  if (consented.size)
    await safety.recordVideoAccess({ athleteIds: [...consented].slice(0, 200) }, { authData: a });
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
