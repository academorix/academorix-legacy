/*
 * Showcase (spec 059, ACA-2483): the academy's own studio for making pieces from media it already
 * holds with consent. Pure rules only; `services/comms/showcase` enforces them at every moment the
 * spec names (adding a source, queueing a render, the worker's start, publishing, every read).
 *
 * A Piece is one of three kinds:
 *   - `clip`       a short video from still photos (scenes with motion and words), rendered in the
 *                  vertical, square and landscape video formats;
 *   - `collage`    one picture from 3 or 4 photos in a fixed layout, square;
 *   - `photo_set`  up to 10 slides to swipe through, each its own square picture.
 * Every format is rendered once per chosen language (English, Arabic, Russian).
 *
 * Consent (requirements 2.3, SC-4): every athlete shown needs photo consent (people's
 * every-guardian answer and the Consent Centre's; an explicit no in either wins); a video format
 * also needs an explicit Consent Centre Video "yes"; the website also an explicit Marketing "yes".
 * No decision is no. An archived athlete or one with no facts is refused (fail closed).
 *
 * Names (requirement 4): no athlete's name in any form in any text of a piece. The check runs on
 * normalised text (case, accents, Arabic marks and letter forms, ё, Latin look-alikes read as
 * Cyrillic) and answers a count, never the name.
 */

// --- formats, kinds, layouts ---------------------------------------------------------------------

export const SHOWCASE_FORMATS = [
  "vertical_video",
  "square_video",
  "landscape_video",
  "collage",
  "photo_set",
] as const;
export type ShowcaseFormat = (typeof SHOWCASE_FORMATS)[number];

export const SHOWCASE_FORMAT_SIZE: Readonly<
  Record<ShowcaseFormat, { width: number; height: number }>
> = {
  vertical_video: { width: 1080, height: 1920 },
  square_video: { width: 1080, height: 1080 },
  landscape_video: { width: 1920, height: 1080 },
  collage: { width: 1080, height: 1080 },
  photo_set: { width: 1080, height: 1080 },
};

export const isShowcaseFormat = (v: string): v is ShowcaseFormat =>
  (SHOWCASE_FORMATS as readonly string[]).includes(v);

/** A moving format: needs Video consent for everyone shown (SC-4) and the video renderer. */
export const isShowcaseVideoFormat = (f: ShowcaseFormat): boolean =>
  f === "vertical_video" || f === "square_video" || f === "landscape_video";

export const SHOWCASE_KINDS = ["clip", "collage", "photo_set"] as const;
export type ShowcaseKind = (typeof SHOWCASE_KINDS)[number];

export const isShowcaseKind = (v: string): v is ShowcaseKind =>
  (SHOWCASE_KINDS as readonly string[]).includes(v);

/** The formats each kind renders in. */
export const SHOWCASE_KIND_FORMATS: Readonly<Record<ShowcaseKind, readonly ShowcaseFormat[]>> = {
  clip: ["vertical_video", "square_video", "landscape_video"],
  collage: ["collage"],
  photo_set: ["photo_set"],
};

export const SHOWCASE_COLLAGE_LAYOUTS = [
  "four_squares",
  "one_big_three_small",
  "strip_of_three",
] as const;
export type ShowcaseCollageLayout = (typeof SHOWCASE_COLLAGE_LAYOUTS)[number];

export const isShowcaseCollageLayout = (v: string): v is ShowcaseCollageLayout =>
  (SHOWCASE_COLLAGE_LAYOUTS as readonly string[]).includes(v);

/** How many pictures a collage layout holds. */
export const SHOWCASE_LAYOUT_PICTURES: Readonly<Record<ShowcaseCollageLayout, number>> = {
  four_squares: 4,
  one_big_three_small: 4,
  strip_of_three: 3,
};

export const SHOWCASE_LANGUAGES = ["en", "ar", "ru"] as const;
export type ShowcaseLanguage = (typeof SHOWCASE_LANGUAGES)[number];

export const isShowcaseLanguage = (v: string): v is ShowcaseLanguage =>
  (SHOWCASE_LANGUAGES as readonly string[]).includes(v);

export const SHOWCASE_DESTINATIONS = ["community", "website"] as const;
export type ShowcaseDestination = (typeof SHOWCASE_DESTINATIONS)[number];

export const isShowcaseDestination = (v: string): v is ShowcaseDestination =>
  (SHOWCASE_DESTINATIONS as readonly string[]).includes(v);

/**
 * The library purposes a Piece may take a picture from (SC-2, requirement 1.1). Nothing else: a
 * medical, safety, document, video-analysis or original file is never a source.
 */
export const SHOWCASE_SOURCE_PURPOSES = [
  "community_media",
  "goal_photo",
  "staff_official_photo",
] as const;
export type ShowcaseSourcePurpose = (typeof SHOWCASE_SOURCE_PURPOSES)[number];

export const isShowcaseSourcePurpose = (v: string): v is ShowcaseSourcePurpose =>
  (SHOWCASE_SOURCE_PURPOSES as readonly string[]).includes(v);

export const SHOWCASE_LIMITS = {
  /** Pictures one Piece may hold. */
  sources: 10,
  photoSetSlides: 10,
  clipScenes: 6,
  clipSeconds: 30,
  sceneSecondsMin: 2,
  sceneSecondsMax: 8,
  titleChars: 80,
  headingChars: 60,
  lineChars: 120,
  captionChars: 500,
  altChars: 300,
  /** Shown athletes one Piece may carry. */
  athletes: 60,
} as const;

/** How many pictures a Piece of this kind needs (at least, at most). */
export function showcasePictureRange(
  kind: ShowcaseKind,
  layout: ShowcaseCollageLayout | null,
): { min: number; max: number } {
  if (kind === "collage") {
    const n = SHOWCASE_LAYOUT_PICTURES[layout ?? "four_squares"];
    return { min: n, max: n };
  }
  if (kind === "photo_set") return { min: 1, max: SHOWCASE_LIMITS.photoSetSlides };
  return { min: 1, max: SHOWCASE_LIMITS.clipScenes };
}

// --- render jobs and outputs ----------------------------------------------------------------------

export const SHOWCASE_JOB_STATES = [
  "queued",
  "rendering",
  "done",
  "failed",
  "cancelled",
  "taken_down",
] as const;
export type ShowcaseJobState = (typeof SHOWCASE_JOB_STATES)[number];

/** A failed attempt is retried at most twice (requirement 5.6). */
export const SHOWCASE_JOB_MAX_ATTEMPTS = 3;

const JOB_MOVES: Readonly<Record<ShowcaseJobState, readonly ShowcaseJobState[]>> = {
  queued: ["rendering", "cancelled", "taken_down"],
  // Back to the queue for a retry (or a dead worker), or settled.
  rendering: ["queued", "done", "failed", "cancelled", "taken_down"],
  done: ["taken_down"],
  // "Try once more" queues a failed job again, with its attempts reset.
  failed: ["queued"],
  cancelled: [],
  taken_down: [],
};

export function canMoveShowcaseJob(from: ShowcaseJobState, to: ShowcaseJobState): boolean {
  return JOB_MOVES[from].includes(to);
}

export const isLiveShowcaseJob = (s: ShowcaseJobState): boolean =>
  s === "queued" || s === "rendering";

/** Closed failure words a job carries; never the renderer's own text. */
export const SHOWCASE_FAILURES = [
  "renderer_failed",
  "source_missing",
  "consent_changed",
  "name_in_text",
  "output_rejected",
  "timeout",
] as const;
export type ShowcaseFailure = (typeof SHOWCASE_FAILURES)[number];

/** Worth another attempt: a renderer hiccup or a timeout, never a refusal. */
export const isRetryableShowcaseFailure = (f: ShowcaseFailure): boolean =>
  f === "renderer_failed" || f === "timeout";

export const SHOWCASE_OUTPUT_STATES = ["ready", "published", "taken_down"] as const;
export type ShowcaseOutputState = (typeof SHOWCASE_OUTPUT_STATES)[number];

export const SHOWCASE_TAKEDOWN_REASONS = [
  "source_taken_down",
  "consent_withdrawn",
  "athlete_archived",
  "post_removed",
] as const;
export type ShowcaseTakedownReason = (typeof SHOWCASE_TAKEDOWN_REASONS)[number];

/** The file name of an Output: ids and the format only, never a name (requirement 4.4). */
export function showcaseOutputName(outputId: string, format: ShowcaseFormat, ext: string): string {
  return `showcase-${outputId}-${format}.${ext}`;
}

/**
 * Only an Output with nobody in it may be downloaded, and only by a Publisher (SC-5): a file on a
 * phone can't be recalled when a consent is withdrawn.
 */
export function showcaseDownloadAllowed(o: {
  athleteCount: number;
  noAthletesConfirmed: boolean;
}): boolean {
  return o.athleteCount === 0 && o.noAthletesConfirmed;
}

// --- retention ----------------------------------------------------------------------------------

export const SHOWCASE_RETENTION = {
  /** A draft Piece untouched this long is deleted (requirement 9.1). */
  draftDays: 180,
  /** An Output never published is deleted this long after it was made. */
  unpublishedOutputDays: 30,
} as const;

const DAY_MS = 86_400_000;

export function showcaseDraftExpired(updatedAt: Date, now: Date): boolean {
  return now.getTime() - updatedAt.getTime() >= SHOWCASE_RETENTION.draftDays * DAY_MS;
}

export function showcaseOutputExpired(createdAt: Date, now: Date): boolean {
  return now.getTime() - createdAt.getTime() >= SHOWCASE_RETENTION.unpublishedOutputDays * DAY_MS;
}

// --- consent --------------------------------------------------------------------------------------

/** What Showcase knows of an athlete at a check: people's facts and the Consent Centre's answers. */
export interface ShowcaseAthleteFacts {
  status: string;
  /** People's every-guardian photo consent (one guardian refusing wins). */
  photoConsent: boolean;
  /** The Consent Centre's latest explicit answer; null = no decision. */
  ccPhoto: boolean | null;
  ccVideo: boolean | null;
  ccMarketing: boolean | null;
}

export const SHOWCASE_REFUSALS = [
  "no_pictures",
  "too_many_pictures",
  "people_unconfirmed",
  "source_unavailable",
  "athlete_inactive",
  "photo_consent",
  "video_consent",
  "marketing_consent",
  "name_in_text",
  "website_off",
  "video_renderer_off",
  "alt_text_missing",
  "no_destination",
] as const;
export type ShowcaseRefusalCode = (typeof SHOWCASE_REFUSALS)[number];

export interface ShowcaseRefusal {
  code: ShowcaseRefusalCode;
  /** How many items or people the reason holds for. */
  count: number;
}

/**
 * Why this athlete may not appear in this format at this destination: an empty list means they may.
 * No facts at all (not on the roster, a failed read) is refused as missing photo consent.
 */
export function showcaseAthleteRefusals(
  f: ShowcaseAthleteFacts | undefined,
  ctx: { video: boolean; destination: ShowcaseDestination },
): ShowcaseRefusalCode[] {
  if (!f) return ["photo_consent"];
  if (f.status !== "active") return ["athlete_inactive"];
  const out: ShowcaseRefusalCode[] = [];
  const photo = f.photoConsent === true && f.ccPhoto !== false;
  if (!photo) out.push("photo_consent");
  if (ctx.video && f.ccVideo !== true) out.push("video_consent");
  if (ctx.destination === "website" && f.ccMarketing !== true) out.push("marketing_consent");
  return out;
}

export interface ShowcaseCheckInput {
  kind: ShowcaseKind;
  layout: ShowcaseCollageLayout | null;
  formats: readonly ShowcaseFormat[];
  destinations: readonly ShowcaseDestination[];
  /** Each picture: still listed by the media library (consent and take-down) or not. */
  sources: readonly { listed: boolean }[];
  /** Each athlete shown, with their facts (undefined = unknown, refused). */
  athletes: readonly { facts: ShowcaseAthleteFacts | undefined }[];
  noAthletesConfirmed: boolean;
  /** How many athletes the piece's words name (`showcaseNamesInText`). */
  namedCount: number;
  /** The website News destination is switched on (SC-6: off until the owner rules). */
  websiteEnabled: boolean;
  /** A video renderer is wired (SC-1). */
  videoRenderer: boolean;
  /** For a publish only: the Output's alt text is missing. */
  altTextMissing?: boolean;
}

export interface ShowcaseCheck {
  ok: boolean;
  refusals: ShowcaseRefusal[];
  /** Per destination: may the piece go there, and how many athletes block it. */
  destinations: { destination: ShowcaseDestination; ok: boolean; blocked: number }[];
}

/**
 * The whole check of a Piece at one moment. Refusals are counts and reasons, never a name
 * (requirement 2.5). A piece may go to a destination only when nothing at all refuses it there.
 */
export function showcaseCheck(input: ShowcaseCheckInput): ShowcaseCheck {
  const counts = new Map<ShowcaseRefusalCode, number>();
  const add = (code: ShowcaseRefusalCode, n = 1) => counts.set(code, (counts.get(code) ?? 0) + n);
  const range = showcasePictureRange(input.kind, input.layout);
  if (input.sources.length < range.min) add("no_pictures", range.min - input.sources.length);
  if (input.sources.length > range.max) add("too_many_pictures", input.sources.length - range.max);
  const unlisted = input.sources.filter((s) => !s.listed).length;
  if (unlisted > 0) add("source_unavailable", unlisted);
  if (input.sources.length > 0 && input.athletes.length === 0 && !input.noAthletesConfirmed)
    add("people_unconfirmed");
  if (input.namedCount > 0) add("name_in_text", input.namedCount);
  if (input.destinations.length === 0) add("no_destination");
  const video = input.formats.some(isShowcaseVideoFormat);
  if (video && !input.videoRenderer) add("video_renderer_off");
  if (input.altTextMissing) add("alt_text_missing");
  const common = counts.size;
  const destinations = input.destinations.map((destination) => {
    let blocked = 0;
    const own = new Map<ShowcaseRefusalCode, number>();
    for (const a of input.athletes) {
      const r = showcaseAthleteRefusals(a.facts, { video, destination });
      if (r.length > 0) blocked += 1;
      for (const code of r) own.set(code, (own.get(code) ?? 0) + 1);
    }
    if (destination === "website" && !input.websiteEnabled) own.set("website_off", 1);
    for (const [code, n] of own) counts.set(code, Math.max(counts.get(code) ?? 0, n));
    return { destination, ok: common === 0 && own.size === 0, blocked };
  });
  const refusals = SHOWCASE_REFUSALS.filter((c) => counts.has(c)).map((code) => ({
    code,
    count: counts.get(code) ?? 0,
  }));
  return {
    ok: refusals.length === 0 && destinations.length > 0,
    refusals,
    destinations,
  };
}

// --- names ----------------------------------------------------------------------------------------

/** Arabic letter forms unified: dotless ya, ta marbuta, alef wasla, Persian ya and kaf. */
const ARABIC_FORMS: Readonly<Record<string, string>> = {
  "\u0649": "\u064a",
  "\u0629": "\u0647",
  "\u0671": "\u0627",
  "\u06cc": "\u064a",
  "\u06a9": "\u0643",
};

/**
 * A text as the name check reads it: lower case; accents, Arabic vowel marks, hamza and madda
 * (split off by NFKD) and tatweel removed; Arabic letter forms unified; ё → е; apostrophes joined;
 * everything but letters and digits a space. Digits stay digits (a score is never initials).
 */
export function normaliseShowcaseText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g, "")
    .replace(/[\u0649\u0629\u0671\u06cc\u06a9]/g, (c) => ARABIC_FORMS[c] ?? c)
    .replace(/\u0451/g, "\u0435")
    .replace(/['\u2019\u02bc\u0060]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Latin letters that pass for Cyrillic ones ("Pахман" with a Latin P). */
const CYRILLIC_LOOKALIKE: Readonly<Record<string, string>> = {
  a: "\u0430",
  b: "\u0432",
  c: "\u0441",
  e: "\u0435",
  h: "\u043d",
  k: "\u043a",
  m: "\u043c",
  o: "\u043e",
  p: "\u0440",
  t: "\u0442",
  u: "\u0438",
  x: "\u0445",
  y: "\u0443",
};

const cyrillicised = (s: string): string =>
  s.replace(/[abcehkmoptuxy]/g, (c) => CYRILLIC_LOOKALIKE[c] ?? c);

/** A text in the forms it is compared in: normalised, and read as Cyrillic too. */
function forms(text: string): string[] {
  const n = normaliseShowcaseText(text);
  const c = cyrillicised(n);
  return c === n ? [n] : [n, c];
}

const hasWord = (body: string, word: string): boolean =>
  word.length > 0 && ` ${body} `.includes(` ${word} `);

/**
 * How many distinct people these texts name, in any form: the first name, the last name, both, the
 * short form the app shows for an under-18 ("Sara A."), or their initials ("S. A."). Stricter than
 * the community's check on purpose: a rendered picture travels further than a post, so a first
 * name alone counts. Answers a count only, never who.
 */
export function showcaseNamesInText(
  texts: readonly string[],
  people: readonly { id: string; firstName: string; lastName: string }[],
): number {
  const bodies = texts.filter((t) => t.trim() !== "").flatMap(forms);
  if (bodies.length === 0) return 0;
  const named = new Set<string>();
  for (const p of people) {
    const firsts = forms(p.firstName).flatMap((f) => f.split(" ").filter((w) => w.length >= 2));
    const lasts = forms(p.lastName).flatMap((l) => l.split(" ").filter((w) => w.length >= 2));
    const initials: string[] = [];
    const f0 = [...normaliseShowcaseText(p.firstName)][0];
    const l0 = [...normaliseShowcaseText(p.lastName)][0];
    if (f0 && l0 && /\p{L}/u.test(f0) && /\p{L}/u.test(l0)) initials.push(`${f0} ${l0}`);
    const hit = bodies.some(
      (b) =>
        firsts.some((w) => hasWord(b, w)) ||
        lasts.some((w) => hasWord(b, w)) ||
        initials.some((w) => hasWord(b, w)),
    );
    if (hit) named.add(p.id);
  }
  return named.size;
}

/** Every text of a piece the name check reads: title, words, captions, alt text, in every language. */
export function showcaseTexts(p: {
  title: string;
  words: Readonly<Record<string, readonly string[]>>;
  caption: Readonly<Record<string, string>>;
  altText: Readonly<Record<string, string>>;
}): string[] {
  return [
    p.title,
    ...Object.values(p.words).flat(),
    ...Object.values(p.caption),
    ...Object.values(p.altText),
  ];
}

// --- the month's renders ---------------------------------------------------------------------------

/**
 * Where the academy stands against its monthly render allowance (a platform setting until plans
 * price it, SC-1). Rendering never stops at the allowance; owners and admins are told at 80% and
 * 100%. A failed render is never counted.
 */
export function showcaseAllowanceState(
  used: number,
  allowance: number,
): "ok" | "nearly" | "reached" {
  if (allowance <= 0) return "ok";
  if (used >= allowance) return "reached";
  if (used >= Math.ceil(allowance * 0.8)) return "nearly";
  return "ok";
}
