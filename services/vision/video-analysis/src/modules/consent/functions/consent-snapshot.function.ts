// Academorix file contract:
// Purpose: the consent gate of video jobs (V3): the consent read server-side when a job starts, recorded on the job (ids, numbers and counts only), the shirt numbers it lets the worker read, the identifications it allows when the result loads, and the trial-day rule (analysed only with a consented trialist); a withdrawal narrows a snapshot, nothing widens one.
// Boundary: pure functions only; no Encore, no database, no service call.
// Runtime: encore service (video-analysis), also plain node for tests
// Governing contract: apps/academorix/docs/src/internal/adr/0073-video-analysis-cpu-doha.md (Addendum: phase B, decision 8)

/*
 * Who a job may identify is decided when it starts, from the server's own read of consent, and
 * kept on the job (`video_jobs.consent_record`, `consent_read_at`):
 *  - a match: the roster athletes with a current video consent (safety `videoConsents`) are
 *    `identified`; the worker reads ONLY their shirt numbers (`numbers`), so everyone else is an
 *    anonymous track with no number; a number also worn by another roster athlete (consented or
 *    not) is never read, because it can't say who it is;
 *  - at the worker's signed start the consent is read again and the snapshot only narrows (a
 *    withdrawal since the job was created takes the athlete and their number out); each read is
 *    recorded with a millisecond time taken after it answered, never before the job's earlier
 *    read (`consentReadTime`);
 *  - when the result loads, a number is kept and a suggestion made only for an athlete in the
 *    snapshot who is STILL consented (`identifiableByNumber`): a withdrawal at any point before
 *    stops identification, and a later job starts from the later consent;
 *  - a trial day's session: the live trialists with a valid video consent on their registration;
 *    with none, the session's video is not analysed at all (`trialAnalysisRefusal`).
 * The snapshot holds public ids, shirt numbers and a count: never a name, a date of birth or a
 * consent text.
 */

export const CONSENT_SNAPSHOT_VERSION = 1;
/** At most this many ids on one snapshot (a squad is at most 60, a trial slot far fewer). */
export const CONSENT_SNAPSHOT_MAX_IDS = 200;
/** At most this many shirt numbers (the worker's own limit on `squadNumbers`). */
export const CONSENT_SNAPSHOT_MAX_NUMBERS = 60;
/** The highest shirt number the worker reads (two digits; 0 is a number too). */
export const MAX_SHIRT_NUMBER = 99;

/** The refusal of a trial day's analysis with no consented trialist (before anything changes). */
export const TRIAL_ANALYSIS_NEEDS_CONSENT =
  "No trialist on this session has a video consent yet: the video is analysed once one does";

/** What a snapshot was read from: a match's roster, or a trial session's trialists. */
export type ConsentBasis = "roster" | "trialists";

export type VideoConsentSnapshot = {
  v: typeof CONSENT_SNAPSHOT_VERSION;
  basis: ConsentBasis;
  /** Who the job may identify: roster athlete ids (ath_) or trial candidate ids (tcd_), sorted. */
  identified: string[];
  /** The shirt numbers the job may read and keep, ascending (always empty for a trial). */
  numbers: number[];
  /** How many on the roster or the session stay anonymous: a count, never who. */
  anonymous: number;
};

export type RosterEntry = { athleteId: string; jersey: number | null };
export type TrialistEntry = { id: string; status: string; consentValid: boolean };

const PUBLIC_ID = /^[a-z]{2,6}_[0-9A-Za-z]{10,40}$/;
const SNAPSHOT_KEYS = ["anonymous", "basis", "identified", "numbers", "v"];

const isShirtNumber = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= MAX_SHIRT_NUMBER;
const ascending = (a: number, b: number) => a - b;

/** The roster's shirt numbers that only one athlete wears (a shared one says nobody). */
function soleWearers(roster: readonly RosterEntry[]): Map<number, string> {
  const wearers = new Map<number, Set<string>>();
  for (const r of roster) {
    if (!isShirtNumber(r.jersey)) continue;
    const set = wearers.get(r.jersey) ?? new Set<string>();
    set.add(r.athleteId);
    wearers.set(r.jersey, set);
  }
  const out = new Map<number, string>();
  for (const [n, set] of wearers) {
    const [only] = [...set];
    if (set.size === 1 && only !== undefined) out.set(n, only);
  }
  return out;
}

function numbersOf(roster: readonly RosterEntry[], identified: ReadonlySet<string>): number[] {
  const out: number[] = [];
  for (const [n, athleteId] of soleWearers(roster)) if (identified.has(athleteId)) out.push(n);
  return out.sort(ascending).slice(0, CONSENT_SNAPSHOT_MAX_NUMBERS);
}

/** A match job's snapshot: of the roster, who has a current video consent (read by the caller). */
export function rosterConsentSnapshot(
  roster: readonly RosterEntry[],
  consented: ReadonlySet<string>,
): VideoConsentSnapshot {
  const everyone = [...new Set(roster.map((r) => r.athleteId))];
  const identified = everyone
    .filter((id) => consented.has(id) && PUBLIC_ID.test(id))
    .sort()
    .slice(0, CONSENT_SNAPSHOT_MAX_IDS);
  return {
    v: CONSENT_SNAPSHOT_VERSION,
    basis: "roster",
    identified,
    numbers: numbersOf(roster, new Set(identified)),
    anonymous: everyone.length - identified.length,
  };
}

/**
 * The snapshot read again later (the worker's signed start): only those still consented stay, with
 * their numbers; nobody is ever added, and a number leaves with its athlete.
 */
export function narrowConsentSnapshot(
  s: VideoConsentSnapshot,
  stillConsented: ReadonlySet<string>,
  roster: readonly RosterEntry[],
): VideoConsentSnapshot {
  const identified = s.identified.filter((id) => stillConsented.has(id));
  const kept = new Set(identified);
  const allowed = new Set(s.numbers);
  return {
    v: CONSENT_SNAPSHOT_VERSION,
    basis: s.basis,
    identified,
    numbers: s.basis === "roster" ? numbersOf(roster, kept).filter((n) => allowed.has(n)) : [],
    anonymous: s.anonymous + (s.identified.length - identified.length),
  };
}

/**
 * At load: shirt number -> athlete for the athletes the job may identify — in its snapshot, still
 * consented now, wearing a number the snapshot let the worker read. No snapshot (a job from before
 * the gate, or a trial's) identifies nobody: fail closed.
 */
export function identifiableByNumber(
  s: VideoConsentSnapshot | null,
  roster: readonly RosterEntry[],
  consentedNow: ReadonlySet<string>,
): Map<number, string> {
  const out = new Map<number, string>();
  if (!s || s.basis !== "roster") return out;
  const inSnapshot = new Set(s.identified);
  const readable = new Set(s.numbers);
  for (const [n, athleteId] of soleWearers(roster))
    if (readable.has(n) && inSnapshot.has(athleteId) && consentedNow.has(athleteId))
      out.set(n, athleteId);
  return out;
}

/** The shirt number a track of our side keeps: only one that names an identifiable athlete. */
export const keptShirtNumber = (n: number | null, byNumber: ReadonlyMap<number, string>) =>
  n !== null && byNumber.has(n) ? n : null;

/** A trial session's snapshot: its live trialists with a valid video consent on the registration. */
export function trialConsentSnapshot(trialists: readonly TrialistEntry[]): VideoConsentSnapshot {
  const live = trialists.filter((c) => c.status !== "cancelled");
  const identified = [
    ...new Set(live.filter((c) => c.consentValid && PUBLIC_ID.test(c.id)).map((c) => c.id)),
  ]
    .sort()
    .slice(0, CONSENT_SNAPSHOT_MAX_IDS);
  const ids = new Set(live.map((c) => c.id));
  return {
    v: CONSENT_SNAPSHOT_VERSION,
    basis: "trialists",
    identified,
    numbers: [],
    anonymous: ids.size - identified.length,
  };
}

/** A trial day's video is analysed only when at least one live trialist has a valid consent. */
export const trialAnalysisRefusal = (s: VideoConsentSnapshot): string | null =>
  s.basis === "trialists" && s.identified.length > 0 ? null : TRIAL_ANALYSIS_NEEDS_CONSENT;

/**
 * When a consent read is recorded on its job (`consent_read_at`): the millisecond clock taken once
 * the read has answered (`nowMs`), so the stamp is never before a consent decision the read saw;
 * never a whole-second clock, which can land up to 999 ms before the read it records. A re-read
 * (the worker's start) follows the job's earlier read by construction, so it is never recorded
 * before it (`previous`), even when two instances' clocks differ by a few milliseconds. A
 * previous stamp that is not a real time is ignored; a `nowMs` that is not one reads the clock.
 * The stamp is a record only: no consent decision reads it.
 */
export function consentReadTime(previous: Date | null | undefined, nowMs: number): Date {
  const at = Number.isFinite(nowMs) ? nowMs : Date.now();
  const before = previous ? previous.getTime() : Number.NaN;
  return new Date(Number.isFinite(before) && before > at ? before : at);
}

/**
 * A stored snapshot, read back strictly (exactly its fields, of their types): anything else is
 * null, and a null snapshot identifies nobody.
 */
export function parseConsentSnapshot(raw: unknown): VideoConsentSnapshot | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const o: Map<string, unknown> = new Map(Object.entries(raw));
  if ([...o.keys()].sort().join(",") !== SNAPSHOT_KEYS.join(",")) return null;
  if (o.get("v") !== CONSENT_SNAPSHOT_VERSION) return null;
  const basis = o.get("basis");
  if (basis !== "roster" && basis !== "trialists") return null;
  const identified = o.get("identified");
  const numbers = o.get("numbers");
  const anonymous = o.get("anonymous");
  if (
    !Array.isArray(identified) ||
    identified.length > CONSENT_SNAPSHOT_MAX_IDS ||
    !identified.every((x): x is string => typeof x === "string" && PUBLIC_ID.test(x))
  )
    return null;
  if (
    !Array.isArray(numbers) ||
    numbers.length > CONSENT_SNAPSHOT_MAX_NUMBERS ||
    !numbers.every(isShirtNumber) ||
    new Set(numbers).size !== numbers.length ||
    (basis === "trialists" && numbers.length > 0)
  )
    return null;
  if (typeof anonymous !== "number" || !Number.isInteger(anonymous) || anonymous < 0) return null;
  return {
    v: CONSENT_SNAPSHOT_VERSION,
    basis,
    identified: [...identified],
    numbers: [...numbers],
    anonymous,
  };
}
