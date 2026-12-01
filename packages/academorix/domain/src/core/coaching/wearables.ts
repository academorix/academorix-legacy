/**
 * Wearables (Footbar integration, TASKLIST "Footbar integration"): external
 * connections, imported sessions + metrics, the session-matching rule, team
 * load, and *suggested* PlayerCard deltas.
 *
 * Invariants:
 * - Only athletes of a sport the provider supports can connect (the provider
 *   declares its sports — screens never branch on a sport's name).
 * - Measured data never silently overwrites an assessment: a suggestion is
 *   applied only after a coach approves it (`applySuggestion` refuses anything else).
 * - Metrics are stored in SI units (m, s, m/s); display conversion is a UI concern.
 */
import type { Id, Iso } from "../ids";
import type { EventKind, ScheduledEvent } from "../scheduling/schedule";
import { sport, type AttributeValues, type SportKey } from "../sports/sports";

// --- providers ---------------------------------------------------------------------

export type WearableProvider = "footbar";

/** Footbar scopes: `read` = player-owned trackers, `read_from_trackers` = the academy fleet. */
export type WearableScope = "read" | "read_from_trackers";

export interface WearableProviderConfig {
  key: WearableProvider;
  label: string;
  device: string;
  /** Sports whose athletes may connect. Enforced by `checkCanConnect`. */
  sports: readonly SportKey[];
  /** The scope our one platform app is registered with (decided 2026-09-28). */
  scope: WearableScope;
  /** Attribute keys the provider's measurements can inform (`suggestAttributeDeltas`). */
  informs: readonly string[];
}

export const WEARABLE_PROVIDERS: Readonly<Record<WearableProvider, WearableProviderConfig>> = {
  footbar: {
    key: "footbar",
    label: "Footbar",
    device: "Footbar Meteor",
    sports: ["football"],
    scope: "read_from_trackers",
    informs: ["pac", "sho"],
  },
};

/** Why an athlete can't connect, or null when they can. */
export function checkCanConnect(
  provider: WearableProvider,
  athleteSports: readonly SportKey[],
): string | null {
  const p = WEARABLE_PROVIDERS[provider];
  if (athleteSports.length === 0) return `${p.label} needs an active team enrollment`;
  if (!athleteSports.some((s) => p.sports.includes(s)))
    return `${p.label} is only available to ${p.sports.map((s) => sport(s).name).join(", ")} athletes`;
  return null;
}

/**
 * The version of the Footbar data-sharing consent wording: the guardian's "Share Footbar data"
 * screen (`mobile.footbar.connect.*`: what is shared, which trackers, disconnecting, retention and
 * the agree line). Every new consent records the version the app showed
 * (`data_consents.text_version`), so a yes can be matched to the words the person read; a yes
 * given against other words is refused (`wearables_consent_wording_changed`). Bump it whenever
 * that text changes, in every language.
 * 2026-11-26.1 (ACA-934, Footbar DPIA question 11): the first versioned wording. It names Footbar's
 * own 0–5 match rating (`WearableMetrics.rating`) among what is shared
 * (`mobile.footbar.connect.pointRating`). The Arabic and Russian lines of this version are DRAFT
 * for native read. Consents recorded before versions were kept, or by an app that does not say
 * which words it showed, carry none.
 */
export const FOOTBAR_CONSENT_TEXT_VERSION = "2026-11-26.1";

/**
 * Who is giving the Footbar data-sharing consent, as the server sees the caller for this athlete:
 * the athlete themself (their own login), one of their guardians, or anyone else (staff, a coach).
 */
export type FootbarConsentGiver = "athlete" | "guardian" | "other";

/** Why this person may not give the Footbar consent for this athlete: a stable code and the words. */
export interface FootbarConsentGiverRefusal {
  code: "wearables_adult_athlete_decides" | "wearables_guardian_decides";
  message: string;
}

/**
 * The from-18 rule for the Footbar data-sharing consent (ACA-2674, found in the ACA-2584 verify):
 * from 18 only the athlete records it, for themself; under 18 only a guardian of the athlete does.
 * Staff and coaches never record it, whatever their permissions. `adult` is the server's answer
 * (an unknown or unreadable date of birth counts as under 18: the guardian rule). Returns null when
 * this giver fits, else the refusal to show.
 */
export function footbarConsentGiverRefusal(input: {
  adult: boolean;
  giver: FootbarConsentGiver;
}): FootbarConsentGiverRefusal | null {
  if (input.adult)
    return input.giver === "athlete"
      ? null
      : {
          code: "wearables_adult_athlete_decides",
          message:
            "From 18, athletes give this consent themselves. They connect Footbar in their own app",
        };
  return input.giver === "guardian"
    ? null
    : {
        code: "wearables_guardian_decides",
        message: "For an athlete under 18, a parent or guardian gives this consent in their app",
      };
}

/**
 * Who the caller is for this athlete, from the server's relationships feed (people's
 * `relationships`, never the client): the athlete's own login, one of their guardians, or anyone
 * else (staff, a coach). An empty or unreadable feed answers "other", which never records consent.
 */
export function footbarConsentGiverOf(
  athleteId: string,
  rel: { athleteId?: string | null; childIds?: readonly string[] },
): FootbarConsentGiver {
  if (rel.athleteId && rel.athleteId === athleteId) return "athlete";
  if (rel.childIds?.includes(athleteId)) return "guardian";
  return "other";
}

// --- connections -------------------------------------------------------------------

export type ConnectionStatus = "connected" | "needs_reconnect" | "revoked";

/**
 * A link between an athlete and their provider account. Tokens never live on
 * this record (they are encrypted server-side and never sent to a client).
 */
export interface ExternalConnection {
  id: Id<"connection">;
  provider: WearableProvider;
  athleteId: Id<"athlete">;
  status: ConnectionStatus;
  scope: WearableScope;
  /** The provider's user id (Footbar `user.id`). Not PII on its own. */
  externalUserId: string;
  connectedBy: Id<"user">;
  connectedAt: Iso;
  /** The consent recorded before connecting ("Share Footbar data with <academy>"). */
  consentId: Id<"dataConsent">;
  lastSyncAt: Iso | null;
  /** Human reason for needs_reconnect / revoked. */
  statusReason: string | null;
}

const CONNECTION_TRANSITIONS: Readonly<Record<ConnectionStatus, readonly ConnectionStatus[]>> = {
  connected: ["needs_reconnect", "revoked"],
  needs_reconnect: ["connected", "revoked"],
  revoked: ["connected"],
};

export function canTransitionConnection(from: ConnectionStatus, to: ConnectionStatus): boolean {
  return CONNECTION_TRANSITIONS[from].includes(to);
}

// --- sessions + metrics ------------------------------------------------------------

export type WearableActivity = "match" | "small_sided" | "training" | "running";

/** Distance per 5-minute slice, split by intensity (m). */
export interface DistanceSplit {
  startsAt: Iso;
  walkM: number;
  runM: number;
  sprintM: number;
}

/** Session metrics in SI units. `null` = not reported by the provider. */
export interface WearableMetrics {
  durationS: number;
  playingTimeS: number | null;
  distanceM: number;
  /** High-speed running plus sprint distance. */
  hsrPlusM: number | null;
  sprintCount: number;
  maxSprintSpeedMps: number | null;
  avgSprintSpeedMps: number | null;
  /** Standardised time to reach 18 km/h (s) — lower is better. */
  accelerationS: number | null;
  runCount: number | null;
  stopAndGo: number | null;
  shotCount: number;
  maxShotSpeedMps: number | null;
  avgShotSpeedMps: number | null;
  passCount: number;
  activityPct: number | null;
  /** Provider's 0–5 rating (matches only). */
  rating: number | null;
  splits: readonly DistanceSplit[];
}

export type SessionMatch =
  | {
      kind: "event";
      eventId: Id<"event">;
      eventKind: EventKind;
      teamId: Id<"team">;
      /** Share of the shorter of the two windows that overlaps, 0–1. */
      overlap: number;
    }
  | { kind: "own_training" };

export interface WearableSession {
  id: Id<"wearableSession">;
  connectionId: Id<"connection">;
  athleteId: Id<"athlete">;
  provider: WearableProvider;
  externalId: string;
  title: string;
  activity: WearableActivity;
  position: string | null;
  startsAt: Iso;
  endsAt: Iso;
  metrics: WearableMetrics;
  match: SessionMatch;
  importedAt: Iso;
}

// --- matching ----------------------------------------------------------------------

export const MATCH_TOLERANCE_MS = 15 * 60_000;
export const MIN_MATCH_OVERLAP = 0.5;

type MatchableEvent = Pick<
  ScheduledEvent,
  "id" | "kind" | "status" | "teamId" | "startsAt" | "endsAt"
>;

/**
 * Attach a wearable session to the athlete's scheduled session / match: same
 * team (one of the athlete's), not cancelled, and time windows overlapping by
 * at least half of the shorter window (event padded by 15 min either side for
 * warm-ups and late stops). Highest overlap wins; ties go to the closest start.
 * Nothing qualifying → "own training".
 */
export function matchWearableSession(
  session: { startsAt: Iso; endsAt: Iso },
  athleteTeamIds: ReadonlySet<string> | readonly string[],
  events: readonly MatchableEvent[],
): SessionMatch {
  const teams =
    athleteTeamIds instanceof Set ? athleteTeamIds : new Set(athleteTeamIds as readonly string[]);
  const s0 = Date.parse(session.startsAt);
  const s1 = Date.parse(session.endsAt);
  if (!(s1 > s0)) return { kind: "own_training" };
  let best: { e: MatchableEvent; overlap: number; gap: number } | null = null;
  for (const e of events) {
    if (e.status === "cancelled" || !teams.has(e.teamId)) continue;
    const e0 = Date.parse(e.startsAt);
    const e1 = Date.parse(e.endsAt);
    const inter = Math.min(s1, e1 + MATCH_TOLERANCE_MS) - Math.max(s0, e0 - MATCH_TOLERANCE_MS);
    if (inter <= 0) continue;
    const overlap = Math.min(1, inter / Math.min(s1 - s0, e1 - e0));
    if (overlap < MIN_MATCH_OVERLAP) continue;
    const gap = Math.abs(s0 - e0);
    if (!best || overlap > best.overlap || (overlap === best.overlap && gap < best.gap))
      best = { e, overlap, gap };
  }
  if (!best) return { kind: "own_training" };
  return {
    kind: "event",
    eventId: best.e.id,
    eventKind: best.e.kind,
    teamId: best.e.teamId,
    overlap: Math.round(best.overlap * 100) / 100,
  };
}

// --- load --------------------------------------------------------------------------

export interface LoadTotals {
  sessions: number;
  distanceM: number;
  hsrPlusM: number;
  sprints: number;
  durationS: number;
  maxSprintSpeedMps: number | null;
}

export function sumLoad(sessions: readonly Pick<WearableSession, "metrics">[]): LoadTotals {
  const t: LoadTotals = {
    sessions: 0,
    distanceM: 0,
    hsrPlusM: 0,
    sprints: 0,
    durationS: 0,
    maxSprintSpeedMps: null,
  };
  for (const { metrics: m } of sessions) {
    t.sessions++;
    t.distanceM += m.distanceM;
    t.hsrPlusM += m.hsrPlusM ?? 0;
    t.sprints += m.sprintCount;
    t.durationS += m.durationS;
    if (m.maxSprintSpeedMps !== null)
      t.maxSprintSpeedMps = Math.max(t.maxSprintSpeedMps ?? 0, m.maxSprintSpeedMps);
  }
  t.distanceM = Math.round(t.distanceM);
  t.hsrPlusM = Math.round(t.hsrPlusM);
  return t;
}

/** Monday 00:00 UTC of the week containing `at`. */
export function weekStartUtc(at: Date): Date {
  const d = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
  const dow = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dow);
  return d;
}

export interface WeeklyLoad extends LoadTotals {
  weekStart: Iso;
}

/** Per-week load (oldest first) for the `weeks` weeks ending with the week of `now`. */
export function weeklyLoad(
  sessions: readonly Pick<WearableSession, "metrics" | "startsAt">[],
  now: Date,
  weeks: number,
): WeeklyLoad[] {
  const current = weekStartUtc(now).getTime();
  const WEEK = 7 * 86_400_000;
  const out: WeeklyLoad[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const start = current - i * WEEK;
    const inWeek = sessions.filter((s) => {
      const t = Date.parse(s.startsAt);
      return t >= start && t < start + WEEK;
    });
    out.push({ weekStart: new Date(start).toISOString(), ...sumLoad(inWeek) });
  }
  return out;
}

// --- suggested PlayerCard deltas -----------------------------------------------------

export type SuggestionStatus = "pending" | "approved" | "rejected";

export interface SuggestionEvidence {
  sessions: number;
  /** Human-readable basis, e.g. "Best sprint 8.4 m/s (30.2 km/h)". */
  basis: string;
  metric: "max_sprint_speed" | "acceleration" | "max_shot_speed" | "shot_volume";
  value: number;
}

export interface AttributeSuggestion {
  id: Id<"suggestion">;
  athleteId: Id<"athlete">;
  enrollmentId: Id<"enrollment">;
  provider: WearableProvider;
  attribute: string;
  from: number;
  to: number;
  evidence: readonly SuggestionEvidence[];
  status: SuggestionStatus;
  createdAt: Iso;
  /** The deciding user — the coach or console staff member. */
  decidedBy: Id<"user"> | null;
  decidedAt: Iso | null;
  /** Coach's note on reject. */
  note: string | null;
}

export type SuggestionDraft = Pick<AttributeSuggestion, "attribute" | "from" | "to" | "evidence">;

/** Sessions needed before we suggest anything. */
export const MIN_SUGGESTION_SESSIONS = 3;
/** Smaller gaps are noise. */
export const MIN_SUGGESTION_GAP = 3;
/** One suggestion never moves a rating more than this. */
export const MAX_SUGGESTION_STEP = 5;

const clampRating = (n: number) => Math.max(1, Math.min(99, Math.round(n)));
/** Linear map of `v` from [lo, hi] onto [40, 95], clamped to 1–99. */
const scale = (v: number, lo: number, hi: number) => clampRating(40 + ((v - lo) / (hi - lo)) * 55);
const mean = (xs: readonly number[]) => xs.reduce((s, n) => s + n, 0) / xs.length;
/** Mean of the best `n` values — resilient to one freak reading, rewards peaks. */
const bestN = (xs: readonly number[], n: number, higher = true) =>
  mean([...xs].sort((a, b) => (higher ? b - a : a - b)).slice(0, n));
const kmh = (mps: number) => Math.round(mps * 36) / 10;

/**
 * Youth norms: 0.6 of the adult bands at age 8, +0.04 a year, adult (1.0) from 18.
 */
export function ageNormFactor(ageYears: number): number {
  return Math.max(0.6, Math.min(1, 0.6 + 0.04 * (ageYears - 8)));
}

/**
 * Measured-data suggestions for the provider's informed attributes:
 * - PAC from sprint speed (best 3 max sprints, 5.5→9.5 m/s ↦ 40→95) blended 70/30
 *   with acceleration (best 3 times to 18 km/h, 3.5→1.6 s ↦ 40→95) when reported;
 * - SHO from shot speed (best 3 max shots, 12→30 m/s ↦ 40→95) blended 80/20 with
 *   shot volume per hour (0→10 ↦ 40→95).
 * Speed/shot norms scale with age ({@link ageNormFactor}) so a fast U10 isn't
 * judged against adults. Needs {@link MIN_SUGGESTION_SESSIONS} sessions, ignores gaps under
 * {@link MIN_SUGGESTION_GAP}, and steps at most {@link MAX_SUGGESTION_STEP} per
 * suggestion. The result is a *draft* — a coach approves before anything changes.
 */
export function suggestAttributeDeltas(
  sportKey: SportKey,
  provider: WearableProvider,
  current: AttributeValues,
  recent: readonly WearableMetrics[],
  /** Athlete's age — youth speeds are judged against age-relative norms. Default adult. */
  ageYears = 18,
): SuggestionDraft[] {
  const f = ageNormFactor(ageYears);
  const informs = WEARABLE_PROVIDERS[provider].informs;
  const defined = new Set(
    sport(sportKey)
      .attributeSet.attributes.filter((a) => a.type === "rating")
      .map((a) => a.key),
  );
  const out: SuggestionDraft[] = [];

  const propose = (attribute: string, target: number, evidence: SuggestionEvidence[]) => {
    if (!informs.includes(attribute) || !defined.has(attribute)) return;
    const from = current[attribute];
    if (typeof from !== "number") return;
    const gap = target - from;
    if (Math.abs(gap) < MIN_SUGGESTION_GAP) return;
    const to = clampRating(from + Math.sign(gap) * Math.min(Math.abs(gap), MAX_SUGGESTION_STEP));
    out.push({ attribute, from, to, evidence });
  };

  const sprints = recent
    .map((m) => m.maxSprintSpeedMps)
    .filter((v): v is number => v !== null && v > 0);
  if (sprints.length >= MIN_SUGGESTION_SESSIONS) {
    const top = bestN(sprints, 3);
    const speedScore = scale(top, 5.5 * f, 9.5 * f);
    const evidence: SuggestionEvidence[] = [
      {
        metric: "max_sprint_speed",
        value: Math.round(top * 100) / 100,
        sessions: sprints.length,
        basis: `Top sprints average ${top.toFixed(1)} m/s (${kmh(top)} km/h)`,
      },
    ];
    const accs = recent.map((m) => m.accelerationS).filter((v): v is number => v !== null && v > 0);
    let target = speedScore;
    if (accs.length >= MIN_SUGGESTION_SESSIONS) {
      const bestAcc = bestN(accs, 3, false);
      const accScore = clampRating(40 + ((3.5 - bestAcc) / (3.5 - 1.6)) * 55);
      target = clampRating(0.7 * speedScore + 0.3 * accScore);
      evidence.push({
        metric: "acceleration",
        value: Math.round(bestAcc * 100) / 100,
        sessions: accs.length,
        basis: `Reaches 18 km/h in ${bestAcc.toFixed(2)} s`,
      });
    }
    propose("pac", target, evidence);
  }

  const shotSessions = recent.filter((m) => m.shotCount > 0 && m.maxShotSpeedMps !== null);
  if (shotSessions.length >= MIN_SUGGESTION_SESSIONS) {
    const top = bestN(
      shotSessions.map((m) => m.maxShotSpeedMps as number),
      3,
    );
    const hours = shotSessions.reduce((s, m) => s + (m.playingTimeS ?? m.durationS), 0) / 3600;
    const perHour = hours > 0 ? shotSessions.reduce((s, m) => s + m.shotCount, 0) / hours : 0;
    const target = clampRating(
      0.8 * scale(top, 12 * f, 30 * f) + 0.2 * scale(Math.min(perHour, 10), 0, 10),
    );
    propose("sho", target, [
      {
        metric: "max_shot_speed",
        value: Math.round(top * 100) / 100,
        sessions: shotSessions.length,
        basis: `Hardest shots average ${top.toFixed(1)} m/s (${kmh(top)} km/h)`,
      },
      {
        metric: "shot_volume",
        value: Math.round(perHour * 10) / 10,
        sessions: shotSessions.length,
        basis: `${perHour.toFixed(1)} shots per hour played`,
      },
    ]);
  }
  return out;
}

/** Why this decision can't be made, or null. Only a pending suggestion is decided, by a coach. */
export function checkSuggestionDecision(
  s: Pick<AttributeSuggestion, "status">,
  by: { isCoach: boolean },
): string | null {
  if (!by.isCoach) return "Only the athlete's coach can review suggestions";
  if (s.status !== "pending") return `This suggestion was already ${s.status}`;
  return null;
}

/**
 * The attribute values after an **approved** suggestion. Throws for anything
 * else — measured data never changes an assessment without a coach's approval.
 */
export function applySuggestion(
  values: AttributeValues,
  s: Pick<AttributeSuggestion, "status" | "attribute" | "to">,
): AttributeValues {
  if (s.status !== "approved") throw new Error("Only an approved suggestion can be applied");
  return { ...values, [s.attribute]: s.to };
}

/**
 * Approved suggestions not yet saved into an assessment, as the values to
 * **pre-fill** the coach's assessment form (PlayerCard `AssessmentEntry.suggested`).
 * Approval never writes the rating: the coach still saves the assessment. A
 * suggestion drops out once the saved value moved off its `from` (saved or
 * superseded by a manual assessment).
 */
export function approvedSuggestionValues(
  suggestions: readonly Pick<
    AttributeSuggestion,
    "status" | "attribute" | "from" | "to" | "enrollmentId" | "decidedAt"
  >[],
  enrollment: { id: string; attributes: AttributeValues },
): AttributeValues {
  let out: AttributeValues = {};
  const latestFirst = [...suggestions].sort((a, b) =>
    (b.decidedAt ?? "").localeCompare(a.decidedAt ?? ""),
  );
  for (const s of latestFirst) {
    if (s.enrollmentId !== enrollment.id || s.status !== "approved" || s.attribute in out) continue;
    if (enrollment.attributes[s.attribute] !== s.from) continue;
    out = applySuggestion(out, s);
  }
  return out;
}

// --- EPTS (paid timelines) -------------------------------------------------------------

export type ProviderTier = "discovery" | "starter" | "traction";

/** Footbar EPTS price per billed unit (one session), EUR minor units. */
export const EPTS_PRICE_MINOR: Readonly<Record<ProviderTier, number>> = {
  discovery: 5,
  starter: 3,
  traction: 2,
};

/** Weekly database-request cap per tier (null = uncapped; 100/min flood limit still applies). */
export const WEEKLY_REQUEST_CAP: Readonly<Record<ProviderTier, number | null>> = {
  discovery: 100,
  starter: null,
  traction: null,
};

/** EPTS applies only to game sessions (game phases) — and costs money, so matches only. */
export function checkEptsEligible(s: Pick<WearableSession, "activity">): string | null {
  if (s.activity !== "match" && s.activity !== "small_sided")
    return "Match timelines are available for matches and small-sided games only";
  return null;
}
