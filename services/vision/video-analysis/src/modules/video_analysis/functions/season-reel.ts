import {
  SEASON_REEL_CONSENT_TEXT_VERSION,
  SEASON_REEL_MIN_SESSIONS,
  seasonReelAwards,
  seasonReelDecider,
  seasonReelEligibility,
  seasonReelHighlights,
  seasonReelMayDecide,
  seasonReelMoments,
  seasonReelPicture,
  seasonReelRetentionUntil,
  type SeasonReelDecider,
  type SeasonReelHighlightSource,
  type SeasonReelSessions,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";
import {
  attendance,
  competition,
  config,
  development,
  notifications,
  safety,
  tenancy,
} from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { coded } from "../../../../../../platform/service-kit/errors";
import { consentedAthletes } from "../../match_analysis/services/access.service";
import { recordAudit, recordSystemAudit } from "./audit-publish.function";
import { VideoMatchRow } from "../../../database/entities/entities";
import {
  HighlightPersonRow,
  HighlightReelRow,
} from "../../highlights/functions/highlight-entities.function";
import { getOrm } from "../../../database/orm";
import {
  SeasonReelConsentRow,
  SeasonReelRow,
  type SeasonReel,
  type SeasonReelConsent,
  type SeasonReelContent,
} from "./season-reel-entities";
import type { SeasonReelStateWire } from "./season-reel-wire";
import { callerName } from "./caller-name";

/*
 * The season in review reel (L-C1, ACA-1452; board mobile-canvas `MobileFamilySeasonReel`), behind
 * `video.seasonReel` (tenant, off everywhere). The rules (`@academorix/domain` video/season-reel.ts):
 *
 * 1. Families only: a child's guardian, or an adult athlete for themself (`safety.relations` and
 *    `safety.careContext`, as the caller). Anyone else, a child under 18 for themself included,
 *    gets not_found. Staff have no path here: the reel is the family's.
 * 2. Made only after a guardian (or the adult athlete) agrees for this child, against the current
 *    words (`SEASON_REEL_CONSENT_TEXT_VERSION`); the decision is recorded with who, their name, when
 *    and the words' version (append-only). Withdrawing deletes every reel of the child at once and
 *    stops new ones. The academy's family consent (`data_processing`) must stand as well
 *    (`safety.familyConsents`, asked on every agree and make): withdrawn, it deletes every reel
 *    and refuses a new one until it is given again, even while this reel's agreement stays on
 *    record.
 * 3. The content is the child's own records, read from the owners after rule 1 and 2 passed:
 *    attendance (confirmed registers), development (live awards), competition (completed results),
 *    and only highlight reels a coach approved. A highlight is shown only while `video.analysis`
 *    and `video.highlights` are on, the reel is still approved, and the child and everyone left
 *    visible still have their video consents (`safety.videoConsents`), re-checked on every read.
 * 4. No model is used: the moments are picked by fixed rules, so nothing is sent to Academorix AI
 *    and the AI consent is never needed. The reel uses the child's drawn character, never a photo.
 * 5. The shared picture is numbers only (`seasonReelPicture`): no name, team, opponent or place.
 *    Only a decider may share (the server's `canShare`).
 * 6. A reel needs at least 12 attended sessions in the academy's active season, and is kept until
 *    60 days after that season ends (`runSeasonReelRetention`).
 * 7. The notification says only that a reel is ready: no child's name, no number.
 */

export const SEASON_REEL_FLAG = "video.seasonReel";
const DAY_MS = 86_400_000;

type Caller = AuthData & { tenantID: string };
type Em = EntityManager;

const notFound = () => coded.notFound("video_season_reel_not_found", "season reel not found");

const inTenant = async <T>(tenantId: string, fn: (em: Em) => Promise<T>) =>
  withTenant(await getOrm(), { tenantID: tenantId }, fn);

/** Off: not_found (the feature does not exist for this academy). */
export async function requireSeasonReelOn(a: Caller): Promise<void> {
  const on = (await config.capabilityFlag({ key: SEASON_REEL_FLAG }, { authData: a })).on;
  if (!on) throw notFound();
}

const flagOn = async (a: Caller, key: string) =>
  (await config.capabilityFlag({ key }, { authData: a })).on;

// --- who the caller is to the child -----------------------------------------------------------

interface Subject {
  athleteId: string;
  firstName: string;
  decider: SeasonReelDecider;
  guardianUserIds: string[];
  athleteUserId: string | null;
  age: number;
}

/** The child, when the caller is their guardian or the adult athlete themself; else not_found. */
export async function subjectFor(a: Caller, athleteId: string): Promise<Subject> {
  if (!tryFromPublicId("athlete", athleteId)) throw notFound();
  const rel = await safety.relations({ authData: a });
  const isGuardian = rel.childIds.includes(athleteId);
  const isSelf = rel.selfAthleteId === athleteId;
  if (!isGuardian && !isSelf) throw notFound();
  const ctx = await safety.careContext({ athleteIds: [athleteId] }, { authData: a });
  const x = ctx.athletes.find((y) => y.id === athleteId);
  if (!x) throw notFound();
  const decider = seasonReelDecider({ isGuardian, isSelf, age: x.age });
  // A child sees their season through their guardian (the highlights rule): no path of their own.
  if (decider === "minor_self" || decider === "none") throw notFound();
  return {
    athleteId,
    firstName: x.firstName,
    decider,
    guardianUserIds: x.guardianUserIds,
    athleteUserId: x.athleteUserId ?? null,
    age: x.age,
  };
}

// --- the season ---------------------------------------------------------------------------------

export interface ActiveSeason {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
  academyName: string;
}

/** The academy's active season (the one around today when there are several), or null. */
export async function activeSeason(a: Caller, now: Date): Promise<ActiveSeason | null> {
  const ctx = await tenancy.tenantContext({ authData: a });
  const today = now.toISOString().slice(0, 10);
  const active = ctx.seasons.filter((s) => s.status === "active");
  const s = active.find((x) => x.startsOn <= today && today <= x.endsOn) ?? active[0];
  if (!s) return null;
  return {
    id: s.id,
    name: s.name,
    startsOn: s.startsOn,
    endsOn: s.endsOn,
    academyName: ctx.tenant.name,
  };
}

/** The season's window so far: from its first day to today (or its last day, when it ended). */
function windowOf(s: ActiveSeason, now: Date): { from: string; to: string } {
  const start = new Date(`${s.startsOn}T00:00:00Z`);
  const end = new Date(new Date(`${s.endsOn}T00:00:00Z`).getTime() + DAY_MS);
  const to = new Date(Math.max(start.getTime() + 1000, Math.min(end.getTime(), now.getTime())));
  return { from: start.toISOString(), to: to.toISOString() };
}

/** Sessions attended this season so far (attendance's confirmed registers). */
async function sessionsOf(
  tenantId: string,
  athleteId: string,
  w: { from: string; to: string },
): Promise<{ attended: number; total: number; byTeam: { teamId: string; count: number }[] }> {
  return attendance.athleteSeasonAttendance({ tenantId, athleteId, from: w.from, to: w.to });
}

// --- the consent record -------------------------------------------------------------------------

async function latestDecision(em: Em, athleteId: string): Promise<SeasonReelConsent | null> {
  const rows = await em.find(
    SeasonReelConsentRow,
    { athleteId },
    { orderBy: { decidedAt: "desc" }, limit: 1 },
  );
  return rows[0] ?? null;
}

/** Agreed now, to the current words (an agreement to older words is asked again). */
const agreedNow = (d: SeasonReelConsent | null) =>
  !!d && d.decision === "agreed" && d.textVersion === SEASON_REEL_CONSENT_TEXT_VERSION;

// --- making a reel ------------------------------------------------------------------------------

/** Approved highlight reels of the child in the window, with who else is left visible. */
async function highlightSources(
  em: Em,
  athleteId: string,
  w: { from: string; to: string },
): Promise<SeasonReelHighlightSource[]> {
  const reels = await em.find(HighlightReelRow, { athleteId, status: "approved" });
  if (!reels.length) return [];
  const matches = await em.find(VideoMatchRow, {
    id: { $in: [...new Set(reels.map((r) => String(r.matchId)))] },
    startsAt: { $gte: new Date(w.from), $lt: new Date(w.to) },
  });
  const people = await em.find(HighlightPersonRow, {
    reelId: { $in: reels.map((r) => String(r.id)) },
  });
  const out: SeasonReelHighlightSource[] = [];
  for (const r of reels) {
    const m = matches.find((x) => x.id === r.matchId);
    if (!m || !r.reelFileId) continue;
    out.push({
      reelId: String(r.id),
      fixtureId: String(m.fixtureId),
      startsAt: m.startsAt.toISOString(),
      durationMs: r.durationMs,
      clipCount: r.clipCount,
      featuredAthleteId: String(r.athleteId),
      visibleAthleteIds: people
        .filter((p) => p.reelId === r.id && p.role === "visible")
        .map((p) => String(p.athleteId))
        .sort(),
    });
  }
  return out;
}

/** The child's records for the season, read from their owners (rules 1 and 2 already passed). */
async function contentOf(
  tenantId: string,
  athleteId: string,
  season: ActiveSeason,
  now: Date,
): Promise<SeasonReelContent> {
  const w = windowOf(season, now);
  const att = await sessionsOf(tenantId, athleteId, w);
  const dev = await development.athleteSeasonRecords({
    tenantId,
    athleteId,
    from: w.from,
    to: w.to,
    teamIds: att.byTeam.map((t) => t.teamId),
  });
  const { matches } = await competition.athleteSeasonMatches({
    tenantId,
    athleteId,
    from: w.from,
    to: w.to,
  });
  const sessions: SeasonReelSessions = {
    attended: att.attended,
    total: att.total,
    byProgram: att.byTeam
      .map((t) => ({ label: dev.teams.find((x) => x.id === t.teamId)?.name ?? "", count: t.count }))
      .filter((x) => x.label !== ""),
  };
  const highlights = await inTenant(tenantId, (em) => highlightSources(em, athleteId, w));
  return {
    academyName: season.academyName,
    seasonName: season.name,
    sessions,
    awards: seasonReelAwards(dev.awards),
    moments: seasonReelMoments(matches, dev.awards),
    highlights,
  };
}

/** Makes (or makes again) the child's reel for the season; a failure leaves a `failed` row. */
async function makeReel(a: Caller, s: Subject, season: ActiveSeason, now: Date): Promise<void> {
  const row = await inTenant(a.tenantID, async (em) => {
    // The retention cron visits the academies this service has rows for.
    await em.execute(
      "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
      [fromPublicId("tenant", a.tenantID)],
    );
    const existing = await em.findOne(SeasonReelRow, {
      athleteId: s.athleteId,
      seasonId: season.id,
    });
    if (existing) {
      existing.status = "making";
      existing.errorCode = null;
      existing.createdBy = a.userID;
      await em.flush();
      return existing;
    }
    const created = em.create(SeasonReelRow, {
      id: newPublicId("seasonReel"),
      tenantId: a.tenantID,
      athleteId: s.athleteId,
      seasonId: season.id,
      seasonEndsOn: season.endsOn,
      status: "making",
      content: null,
      errorCode: null,
      createdBy: a.userID,
      createdAt: now,
      readyAt: null,
      retentionUntil: seasonReelRetentionUntil(season.endsOn),
    });
    await em.flush();
    return created;
  });
  try {
    const content = await contentOf(a.tenantID, s.athleteId, season, now);
    await inTenant(a.tenantID, (em) =>
      em.nativeUpdate(
        SeasonReelRow,
        { id: row.id },
        { status: "ready", content, errorCode: null, readyAt: new Date() },
      ),
    );
  } catch (e) {
    warn("season reel: making failed", {
      reel: String(row.id),
      error: e instanceof Error ? e.name : "unknown",
    });
    await inTenant(a.tenantID, (em) =>
      em.nativeUpdate(
        SeasonReelRow,
        { id: row.id },
        { status: "failed", errorCode: "make_failed" },
      ),
    );
    return;
  }
  // A withdrawal (the reel agreement or the family consent) that landed while the reel was being
  // made deleted what existed then, not this row: check again, delete it and tell no one.
  let stands: boolean;
  try {
    stands = await mayKeepReel(a, s);
  } catch (e) {
    // Unknown: keep the row (every read checks both consents again) but send nothing.
    warn("season reel: consent re-check failed", {
      reel: String(row.id),
      error: e instanceof Error ? e.name : "unknown",
    });
    return;
  }
  if (!stands) {
    await inTenant(a.tenantID, (em) => em.nativeDelete(SeasonReelRow, { id: row.id }));
    return;
  }
  await notifyReady(a, s, String(row.id));
}

/** Both consents still stand for the child: the reel agreement and the family consent. */
async function mayKeepReel(a: Caller, s: Subject): Promise<boolean> {
  const agreed = await inTenant(a.tenantID, async (em) =>
    agreedNow(await latestDecision(em, s.athleteId)),
  );
  return agreed && (await familyConsentStands(a, s));
}

/** The notification copy: no child's name and nothing from the reel. */
export const SEASON_REEL_NOTIFICATION = {
  title: "Your season reel is ready",
  body: "A short look back at the season is waiting in the app.",
} as const;

/** "Your season reel is ready": the guardians (and an adult athlete). No name, no number. */
async function notifyReady(a: Caller, s: Subject, reelId: string): Promise<void> {
  const to = new Set(s.guardianUserIds);
  if (s.age >= 18 && s.athleteUserId) to.add(s.athleteUserId);
  if (!to.size) return;
  try {
    await notifications.emitIntents(
      {
        intents: [...to].map((userId) => ({
          category: "progress",
          kind: "season_reel_ready",
          dedupeKey: `season-reel:${reelId}:${userId}`,
          recipientUserId: userId,
          athleteId: s.athleteId,
          title: SEASON_REEL_NOTIFICATION.title,
          body: SEASON_REEL_NOTIFICATION.body,
          channels: ["in_app", "push"],
          data: { seasonReelId: reelId, athleteId: s.athleteId },
        })),
      },
      { authData: a },
    );
  } catch (e) {
    // The reel is ready either way; the family finds it on the child's page.
    warn("season reel: notification failed", {
      reel: reelId,
      error: e instanceof Error ? e.name : "unknown",
    });
  }
}

// --- the family's view --------------------------------------------------------------------------

/** The highlights a ready reel may show to this caller now (rule 3, read for this request). */
async function visibleHighlights(
  a: Caller,
  s: Subject,
  content: SeasonReelContent,
): Promise<SeasonReelHighlightSource[]> {
  if (!content.highlights.length) return [];
  if (!(await flagOn(a, "video.analysis")) || !(await flagOn(a, "video.highlights"))) return [];
  const live = await inTenant(a.tenantID, async (em) => {
    const rows = await em.find(HighlightReelRow, {
      id: { $in: content.highlights.map((h) => h.reelId) },
      status: "approved",
    });
    return new Set(rows.map((r) => String(r.id)));
  });
  const still = content.highlights.filter((h) => live.has(h.reelId));
  if (!still.length) return [];
  const consented = await consentedAthletes(
    a,
    still.flatMap((h) => [h.featuredAthleteId, ...h.visibleAthleteIds]),
  );
  return seasonReelHighlights(still, s.athleteId, consented);
}

async function stateOf(a: Caller, s: Subject, now: Date): Promise<SeasonReelStateWire> {
  const season = await activeSeason(a, now);
  const { decision, reel } = await inTenant(a.tenantID, async (em) => ({
    decision: await latestDecision(em, s.athleteId),
    reel: season
      ? await em.findOne(SeasonReelRow, { athleteId: s.athleteId, seasonId: season.id })
      : null,
  }));
  const attended = season
    ? (await sessionsOf(a.tenantID, s.athleteId, windowOf(season, now))).attended
    : 0;
  const elig = seasonReelEligibility(attended);
  const agreed = agreedNow(decision);
  const may = seasonReelMayDecide(s.decider);
  // A reel shows only while both consents stand, read for this request: a family consent that is
  // withdrawn or asked again hides the reel even before (or without) the deletion reaching it.
  const shown: SeasonReel | null =
    agreed && reel && (await familyConsentStands(a, s)) ? reel : null;
  const content = shown?.status === "ready" ? shown.content : null;
  return {
    athleteId: s.athleteId,
    firstName: s.firstName,
    season: season
      ? { id: season.id, name: season.name, startsOn: season.startsOn, endsOn: season.endsOn }
      : null,
    sessions: { attended, needed: elig.needed, minimum: SEASON_REEL_MIN_SESSIONS },
    eligible: !!season && elig.eligible,
    consent: {
      agreed,
      agreedAt: agreed && decision ? decision.decidedAt.toISOString() : null,
      agreedByName: agreed && decision ? decision.decidedByName : null,
      agreedByYou: agreed && !!decision && String(decision.decidedBy) === a.userID,
      textVersion: SEASON_REEL_CONSENT_TEXT_VERSION,
      askAgain: !!decision && decision.decision === "agreed" && !agreed,
    },
    canDecide: may,
    canShare: may && !!content,
    reel: shown
      ? {
          id: String(shown.id),
          status: shown.status,
          readyAt: shown.readyAt ? shown.readyAt.toISOString() : null,
          content: content
            ? {
                academyName: content.academyName,
                seasonName: content.seasonName,
                sessions: content.sessions,
                awards: content.awards,
                moments: content.moments,
                highlights: (await visibleHighlights(a, s, content)).map((h) => ({
                  reelId: h.reelId,
                  fixtureId: h.fixtureId,
                  startsAt: h.startsAt,
                  durationMs: h.durationMs,
                  clipCount: h.clipCount,
                })),
                picture: seasonReelPicture(content),
              }
            : null,
        }
      : null,
  };
}

export async function seasonReelState(a: Caller, athleteId: string): Promise<SeasonReelStateWire> {
  const s = await subjectFor(a, athleteId);
  return stateOf(a, s, new Date());
}

/** A child's own reel needs their guardian (or the adult athlete) to decide. */
function requireDecider(s: Subject): void {
  if (!seasonReelMayDecide(s.decider))
    throw coded.permissionDenied(
      "video_season_reel_ask_a_guardian",
      "Only a parent or guardian can decide about this reel",
    );
}

/** Ready to make: an active season and at least 12 attended sessions. */
async function requireEligible(a: Caller, s: Subject, now: Date): Promise<ActiveSeason> {
  const season = await activeSeason(a, now);
  if (!season)
    throw coded.failedPrecondition(
      "video_season_reel_no_season",
      "The academy has no active season to make a reel from",
    );
  const attended = (await sessionsOf(a.tenantID, s.athleteId, windowOf(season, now))).attended;
  if (!seasonReelEligibility(attended).eligible)
    throw coded.failedPrecondition(
      "video_season_reel_too_few_sessions",
      `A reel needs at least ${SEASON_REEL_MIN_SESSIONS} sessions this season`,
    );
  return season;
}

/**
 * The academy's family consent (`data_processing`) stands for the child (an adult athlete always
 * passes): withdrawn or asked again, no reel is made from the child's records or shown, whatever
 * this reel's agreement says.
 */
async function familyConsentStands(a: Caller, s: Subject): Promise<boolean> {
  const r = await safety.familyConsents({ athleteIds: [s.athleteId] }, { authData: a });
  return r.allowed.includes(s.athleteId);
}

/** Agree and make refuse without the family consent (`video_season_reel_needs_family_consent`). */
async function requireFamilyConsent(a: Caller, s: Subject): Promise<void> {
  if (!(await familyConsentStands(a, s)))
    throw coded.failedPrecondition(
      "video_season_reel_needs_family_consent",
      "Your family's data consent is needed first: agree to it in the app",
    );
}

/**
 * A guardian (or the adult athlete) agrees, against the words they read, and the reel is made. An
 * agreement to other words is refused (`video_season_reel_consent_text_changed`): reload and read.
 * Without the family consent nothing is recorded or made (`video_season_reel_needs_family_consent`).
 */
export async function agreeToSeasonReel(
  a: Caller,
  athleteId: string,
  textVersion: string,
): Promise<SeasonReelStateWire> {
  const s = await subjectFor(a, athleteId);
  requireDecider(s);
  if (textVersion !== SEASON_REEL_CONSENT_TEXT_VERSION)
    throw coded.failedPrecondition(
      "video_season_reel_consent_text_changed",
      "The words changed: reload and read them again",
    );
  await requireFamilyConsent(a, s);
  const now = new Date();
  const season = await requireEligible(a, s, now);
  const already = await inTenant(a.tenantID, async (em) => {
    if (agreedNow(await latestDecision(em, s.athleteId))) return true;
    em.create(SeasonReelConsentRow, {
      id: newPublicId("seasonReelConsent"),
      tenantId: a.tenantID,
      athleteId: s.athleteId,
      decision: "agreed",
      deciderRole: s.decider === "adult_self" ? "adult_self" : "guardian",
      decidedBy: a.userID,
      decidedByName: await callerName(a),
      textVersion: SEASON_REEL_CONSENT_TEXT_VERSION,
      decidedAt: now,
    });
    await em.flush();
    return false;
  });
  if (!already)
    await recordAudit(a, a.tenantID, {
      action: "season_reel.consent_given",
      scopePath: "",
      target: {
        type: "season_reel",
        id: s.athleteId,
        label: "season reel",
        athleteId: s.athleteId,
      },
      changes: [
        { field: "textVersion", after: SEASON_REEL_CONSENT_TEXT_VERSION, class: "internal" },
        { field: "deciderRole", after: s.decider, class: "internal" },
      ],
      dedupeKey: `season-reel-agree:${a.tenantID}:${s.athleteId}:${now.toISOString()}`,
    });
  const reel = await inTenant(a.tenantID, (em) =>
    em.findOne(SeasonReelRow, { athleteId: s.athleteId, seasonId: season.id }),
  );
  if (!reel || reel.status === "failed") await makeReel(a, s, season, now);
  return stateOf(a, s, now);
}

/** Make the reel again (after a failure, or to bring it up to date); needs both consents. */
export async function remakeReelFor(a: Caller, athleteId: string): Promise<SeasonReelStateWire> {
  const s = await subjectFor(a, athleteId);
  requireDecider(s);
  await requireFamilyConsent(a, s);
  const agreed = await inTenant(a.tenantID, async (em) =>
    agreedNow(await latestDecision(em, s.athleteId)),
  );
  if (!agreed)
    throw coded.failedPrecondition(
      "video_season_reel_needs_consent",
      "A parent or guardian agrees before a reel is made",
    );
  const now = new Date();
  const season = await requireEligible(a, s, now);
  await makeReel(a, s, season, now);
  return stateOf(a, s, now);
}

/** Deletes every reel of the child (all seasons); returns how many went. */
async function deleteReelsOf(em: Em, athleteId: string): Promise<number> {
  return em.nativeDelete(SeasonReelRow, { athleteId });
}

/**
 * Withdraw: recorded (who, when), every reel of the child deleted at once, no new one made until
 * someone agrees again. Pictures already shared stay with the people who got them (the board's
 * words). Idempotent: withdrawing twice records one withdrawal.
 */
export async function withdrawReelFor(a: Caller, athleteId: string): Promise<SeasonReelStateWire> {
  const s = await subjectFor(a, athleteId);
  requireDecider(s);
  const now = new Date();
  const out = await inTenant(a.tenantID, async (em) => {
    const last = await latestDecision(em, s.athleteId);
    const deleted = await deleteReelsOf(em, s.athleteId);
    if (last?.decision !== "agreed") return { recorded: false, deleted };
    em.create(SeasonReelConsentRow, {
      id: newPublicId("seasonReelConsent"),
      tenantId: a.tenantID,
      athleteId: s.athleteId,
      decision: "withdrawn",
      deciderRole: s.decider === "adult_self" ? "adult_self" : "guardian",
      decidedBy: a.userID,
      decidedByName: await callerName(a),
      textVersion: null,
      decidedAt: now,
    });
    await em.flush();
    return { recorded: true, deleted };
  });
  if (out.recorded)
    await recordAudit(a, a.tenantID, {
      action: "season_reel.consent_withdrawn",
      scopePath: "",
      target: {
        type: "season_reel",
        id: s.athleteId,
        label: "season reel",
        athleteId: s.athleteId,
      },
      changes: [{ field: "reels", after: out.deleted, class: "internal" }],
      dedupeKey: `season-reel-withdraw:${a.tenantID}:${s.athleteId}:${now.toISOString()}`,
    });
  return stateOf(a, s, now);
}

// --- system paths -------------------------------------------------------------------------------

/**
 * The academy's family consent (`data_processing`) withdrawn: every reel of the child is deleted
 * (the agreement stays on record; a new reel needs the family consent back). Idempotent.
 */
export async function deleteSeasonReelsFor(tenantId: string, athleteId: string): Promise<number> {
  const deleted = await inTenant(tenantId, (em) => deleteReelsOf(em, athleteId));
  if (deleted > 0)
    await recordSystemAudit(tenantId, "video-analysis", {
      action: "season_reel.deleted",
      scopePath: "",
      target: { type: "season_reel", id: athleteId, label: "season reel", athleteId },
      changes: [{ field: "reels", after: deleted, class: "internal" }],
      dedupeKey: `season-reel-consent-delete:${tenantId}:${athleteId}`,
    });
  return deleted;
}

async function knownTenants(): Promise<string[]> {
  const orm = await getOrm();
  const rows = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

/** Daily: reels 60 days past their season's end are deleted; a reel stuck making for a day fails. */
export async function runSeasonReelRetention(now: Date = new Date()): Promise<{ deleted: number }> {
  let deleted = 0;
  for (const tenantId of await knownTenants())
    try {
      const n = await inTenant(tenantId, async (em) => {
        await em.nativeUpdate(
          SeasonReelRow,
          { status: "making", createdAt: { $lte: new Date(now.getTime() - DAY_MS) } },
          { status: "failed", errorCode: "make_timeout" },
        );
        return em.nativeDelete(SeasonReelRow, { retentionUntil: { $lte: now } });
      });
      if (!n) continue;
      await recordSystemAudit(tenantId, "video-analysis", {
        action: "season_reel.deleted",
        scopePath: "",
        target: { type: "season_reel", id: tenantId, label: "season reels" },
        changes: [{ field: "reels", after: n, class: "internal" }],
        dedupeKey: `season-reel-retention:${tenantId}:${now.toISOString().slice(0, 10)}`,
      });
      deleted += n;
    } catch (e) {
      warn("season reel retention failed for a tenant", {
        tenant: tenantId,
        error: e instanceof Error ? e.name : "unknown",
      });
    }
  return { deleted };
}
