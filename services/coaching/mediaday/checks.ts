/*
 * Media day (MD-4, ACA-1099): the automatic likeness, age and kit checks on a finished studio
 * portrait. The pure half, no I/O and no Encore: the worker runs an analyser over the provider's
 * portrait (after `checkPortraitResult`), passes the measurements here and stores only the verdict
 * and its reason words, never an image or a score beside a name. A refused portrait fails the
 * attempt as `result_unusable` (failure.ts) and its stored file is deleted.
 *
 * The owner's method decision is that the face is kept and only kit, light and background change.
 * A portrait is therefore refused when:
 *   - the face is no longer the athlete's (likeness below the limit),
 *   - the person looks the wrong age, or an adult when the athlete is a minor (age),
 *   - the kit is not the team's real kit shown in the kit photos (kit).
 * FAIL CLOSED: a measurement that is missing, not a number or out of range is `unmeasured`, never a
 * pass. Nothing here decides who may see a portrait (consent, review and the mark are MD-2, MD-5,
 * MD-6): a pass only means "worth a coach's review", a refusal means it never reaches one.
 *
 * Policy numbers are settings with these defaults (a policy choice is a setting, owner direction
 * 2026-11-18): `mediaday.checks.likenessMin`, `mediaday.checks.ageToleranceYears`,
 * `mediaday.checks.kitMatchMin`, `mediaday.checks.reviewMargin`. The keys are registered with the
 * service's settings definitions; until then the defaults below are the values, and a bad stored
 * number always falls back to its default, never to "no limit".
 */

/** The age from which a person is an adult; a minor's portrait must never look this old. */
export const ADULT_YEARS = 18;

export const PORTRAIT_CHECK_SETTING_KEYS = {
  likenessMin: "mediaday.checks.likenessMin",
  ageToleranceYears: "mediaday.checks.ageToleranceYears",
  kitMatchMin: "mediaday.checks.kitMatchMin",
  reviewMargin: "mediaday.checks.reviewMargin",
} as const;

export interface PortraitCheckLimits {
  /** The least face similarity (0..1) to the reference photo. */
  likenessMin: number;
  /** The most years the portrait may look older or younger than the athlete is. */
  ageToleranceYears: number;
  /** The least match (0..1) between the portrait's kit and the kit photos. */
  kitMatchMin: number;
  /** A score within this distance above its limit still passes but is flagged for the reviewer. */
  reviewMargin: number;
}

export const PORTRAIT_CHECK_DEFAULTS: Readonly<PortraitCheckLimits> = Object.freeze({
  likenessMin: 0.8,
  ageToleranceYears: 2,
  kitMatchMin: 0.7,
  reviewMargin: 0.05,
});

/** Bounds a stored limit must sit inside to be used (outside them the default applies). */
const LIMIT_BOUNDS: Readonly<Record<keyof PortraitCheckLimits, readonly [number, number]>> = {
  likenessMin: [0.5, 1],
  ageToleranceYears: [0, 10],
  kitMatchMin: [0.3, 1],
  reviewMargin: [0, 0.2],
};

/** What the analyser measured on the portrait against the reference and the kit photos. */
export interface PortraitMeasures {
  /** Face similarity to the reference photo, 0..1. */
  likeness: number | null | undefined;
  /** The age the portrait looks, in years. */
  looksYears: number | null | undefined;
  /** How well the portrait's kit matches the kit photos, 0..1. */
  kitMatch: number | null | undefined;
}

export type PortraitCheckName = "likeness" | "age" | "kit";

export const PORTRAIT_CHECK_NAMES = [
  "likeness",
  "age",
  "kit",
] as const satisfies readonly PortraitCheckName[];

export type PortraitRefusal =
  | "likeness_low"
  | "age_off"
  | "looks_adult"
  | "kit_mismatch"
  | "unmeasured";

export const PORTRAIT_REFUSALS = [
  "likeness_low",
  "age_off",
  "looks_adult",
  "kit_mismatch",
  "unmeasured",
] as const satisfies readonly PortraitRefusal[];

export type PortraitFlag = "likeness_borderline" | "age_borderline" | "kit_borderline";

export const PORTRAIT_FLAGS = [
  "likeness_borderline",
  "age_borderline",
  "kit_borderline",
] as const satisfies readonly PortraitFlag[];

export type PortraitVerdict =
  | { verdict: "pass"; flags: readonly PortraitFlag[] }
  | {
      verdict: "refuse";
      reasons: readonly PortraitRefusal[];
      failed: readonly PortraitCheckName[];
    };

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isScore = (v: unknown): v is number => isNum(v) && v >= 0 && v <= 1;
const isYears = (v: unknown): v is number => isNum(v) && v >= 0 && v <= 120;

/**
 * A limit set read from settings: each value outside its bounds (or not a number) falls back to
 * its default, never to "no limit". A limit below its floor would wave a stranger's face through.
 */
export function portraitLimits(over: Partial<PortraitCheckLimits> = {}): PortraitCheckLimits {
  const pick = (key: keyof PortraitCheckLimits): number => {
    const v = over[key];
    const [lo, hi] = LIMIT_BOUNDS[key];
    return isNum(v) && v >= lo && v <= hi ? v : PORTRAIT_CHECK_DEFAULTS[key];
  };
  return {
    likenessMin: pick("likenessMin"),
    ageToleranceYears: pick("ageToleranceYears"),
    kitMatchMin: pick("kitMatchMin"),
    reviewMargin: pick("reviewMargin"),
  };
}

/**
 * The athlete's age in whole years on `onDay`, from the date of birth (YYYY-MM-DD, never typed by
 * the caller). An unreadable or future date gives `null`, which the age check treats as unmeasured.
 */
export function ageOnDay(dateOfBirth: string | null | undefined, onDay: Date): number | null {
  if (!dateOfBirth) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateOfBirth);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const born = new Date(Date.UTC(y, mo - 1, d));
  if (born.getUTCFullYear() !== y || born.getUTCMonth() !== mo - 1 || born.getUTCDate() !== d) {
    return null;
  }
  if (born.getTime() > onDay.getTime()) return null;
  let years = onDay.getUTCFullYear() - y;
  const beforeBirthday =
    onDay.getUTCMonth() < mo - 1 || (onDay.getUTCMonth() === mo - 1 && onDay.getUTCDate() < d);
  if (beforeBirthday) years -= 1;
  return years;
}

/**
 * The verdict for one portrait. `athleteYears` is the athlete's age on the day (`ageOnDay`); a
 * minor (under 18) must never look an adult, whatever the tolerance says. Limits are normalised
 * through `portraitLimits`, so an out-of-bounds limit can never loosen a check.
 */
export function checkPortrait(
  m: PortraitMeasures,
  athleteYears: number | null | undefined,
  limits: Partial<PortraitCheckLimits> = PORTRAIT_CHECK_DEFAULTS,
): PortraitVerdict {
  const l = portraitLimits(limits);
  const reasons: PortraitRefusal[] = [];
  const failed: PortraitCheckName[] = [];
  const flags: PortraitFlag[] = [];
  const fail = (name: PortraitCheckName, reason: PortraitRefusal) => {
    if (!failed.includes(name)) failed.push(name);
    if (!reasons.includes(reason)) reasons.push(reason);
  };

  if (!isScore(m.likeness)) fail("likeness", "unmeasured");
  else if (m.likeness < l.likenessMin) fail("likeness", "likeness_low");
  else if (m.likeness < l.likenessMin + l.reviewMargin) flags.push("likeness_borderline");

  if (!isYears(m.looksYears) || !isYears(athleteYears)) fail("age", "unmeasured");
  else {
    const minorLooksAdult = athleteYears < ADULT_YEARS && m.looksYears >= ADULT_YEARS;
    if (minorLooksAdult) fail("age", "looks_adult");
    const off = Math.abs(m.looksYears - athleteYears);
    if (off > l.ageToleranceYears) fail("age", "age_off");
    else if (!minorLooksAdult && l.ageToleranceYears >= 0.5 && off > l.ageToleranceYears - 0.5) {
      flags.push("age_borderline");
    }
  }

  if (!isScore(m.kitMatch)) fail("kit", "unmeasured");
  else if (m.kitMatch < l.kitMatchMin) fail("kit", "kit_mismatch");
  else if (m.kitMatch < l.kitMatchMin + l.reviewMargin) flags.push("kit_borderline");

  return reasons.length ? { verdict: "refuse", reasons, failed } : { verdict: "pass", flags };
}

/** One image handed to the analyser: bytes stay in memory for the call and are never stored. */
export interface AnalyserImage {
  mime: string;
  bytes: Uint8Array;
}

/**
 * The analyser the worker calls. A real one needs the signed privacy assessment, like the portrait
 * provider, and goes through the same allow-list; only the local fake exists today.
 */
export interface PortraitAnalyser {
  key: string;
  measure(input: {
    portrait: AnalyserImage;
    reference: AnalyserImage;
    kit: readonly AnalyserImage[];
    /**
     * The athlete's age, for the local fake only (it has no model to estimate with). A real
     * analyser estimates blind and must ignore it, or the age check would check itself.
     */
    fakeAthleteYears?: number | null;
  }): Promise<PortraitMeasures>;
}

/** The analysers the worker may use; any other key is refused by the service. */
export const PORTRAIT_ANALYSERS = ["fake"] as const;
export type PortraitAnalyserKey = (typeof PORTRAIT_ANALYSERS)[number];
export const isAllowedAnalyser = (key: string): key is PortraitAnalyserKey =>
  (PORTRAIT_ANALYSERS as readonly string[]).includes(key);

/**
 * Deterministic stand-in (no network, no model), so tests and the local environment run the whole
 * path. A portrait whose bytes start `mismatch:<likeness>:<years>:<kit>` is measured as written;
 * any other bytes are measured as a clean pass (likeness 0.95, the athlete's own age, kit 0.9). An
 * unknown age is measured as unmeasured, so the fake fails closed like the real checks.
 */
export function fakePortraitAnalyser(): PortraitAnalyser {
  const dec = new TextDecoder();
  return {
    key: "fake",
    async measure({ portrait, fakeAthleteYears }) {
      const text = dec.decode(portrait.bytes.subarray(0, 64));
      const m = /^mismatch:([\d.]+):([\d.]+):([\d.]+)/.exec(text);
      if (m) return { likeness: Number(m[1]), looksYears: Number(m[2]), kitMatch: Number(m[3]) };
      return { likeness: 0.95, looksYears: fakeAthleteYears ?? null, kitMatch: 0.9 };
    },
  };
}

/**
 * What the worker stores and audits for a check: the verdict, the check names and reason / flag
 * words only (no scores beside a person, no image). A clean pass has no words.
 */
export function portraitCheckRecord(v: PortraitVerdict): {
  verdict: PortraitVerdict["verdict"];
  words: readonly string[];
} {
  return v.verdict === "pass"
    ? { verdict: "pass", words: [...v.flags] }
    : { verdict: "refuse", words: [...v.failed.map((f) => `check:${f}`), ...v.reasons] };
}
