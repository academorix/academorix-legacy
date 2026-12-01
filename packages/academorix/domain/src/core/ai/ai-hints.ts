/*
 * "Let AI draft this" hints (cbc6fc6270:docs/plans/ai-full-scope-2026-11-11.md §5): the shared, pure part.
 *
 * A service that creates a notification or a to-do may ask for a hint (`ai: { kind, recordRef }`);
 * the server attaches it only when Academorix AI is allowed for that person and that record
 * (assistant `aiHintAllowed`), and only in the app (never in push, email, SMS or WhatsApp). The
 * person's counters live in their own user setting `ai.hints.state`, so the rules follow them to
 * every device:
 *
 *   - at most 3 showings while unused
 *   - stops for good after "Don't suggest this", or after 2 uses
 *   - at most 1 hint per screen and 3 per day
 *   - never on safeguarding, medical or emergency items
 *
 * No Encore, no I/O. The server applies the same functions in `POST /assistant/hints/...`.
 */

/** Who a hint is for. A hint is offered only to a person whose server profile has the audience. */
export type AiHintAudience = "staff" | "family";

export interface AiHintKindDef {
  /** The assistant capability the hint opens (services/academorix/insights/assistant `CAPABILITIES`). */
  capability: string;
  audience: AiHintAudience;
}

/** Every hint kind (a coded key; the analytics catalogue lists the same keys). */
export const AI_HINT_KIND_KEYS: readonly AiHintKind[] = [
  "coach.session-notes",
  "coach.player-summary",
  "coach.assessment-wording",
  "coach.brief",
  "family.billing",
  "family.week",
  "family.todo",
];

/** Spelled out (not `(typeof …)[number]`): the Encore parser reads it on notification intents. */
export type AiHintKind =
  | "coach.session-notes"
  | "coach.player-summary"
  | "coach.assessment-wording"
  | "coach.brief"
  | "family.billing"
  | "family.week"
  | "family.todo";

/**
 * The capability each hint kind opens. A kind about a child (`family.*`, `coach.*` on an athlete)
 * still needs that child's current guardian "yes" for AI (checked by the server).
 */
export const AI_HINT_KINDS: Readonly<Record<AiHintKind, AiHintKindDef>> = {
  "coach.session-notes": { capability: "coach.session-notes", audience: "staff" },
  "coach.player-summary": { capability: "coach.player-summary", audience: "staff" },
  "coach.assessment-wording": { capability: "coach.assessment-wording", audience: "staff" },
  "coach.brief": { capability: "coach.brief", audience: "staff" },
  "family.billing": { capability: "family.billing", audience: "family" },
  "family.week": { capability: "family.week", audience: "family" },
  "family.todo": { capability: "assistant.ask", audience: "family" },
};

/** What a producing service asks for on a notification intent. */
export interface AiHintRequest {
  kind: AiHintKind;
  /** The record the draft is about (a public id the recipient can open), if any. */
  recordRef?: string | null;
}

/** What an inbox item carries once the server allowed it (in-app only). */
export interface AiHint {
  kind: AiHintKind;
  capability: string;
  recordRef: string | null;
}

/** At most this many showings while the person never used the hint. */
export const AI_HINT_MAX_UNUSED_SHOWINGS = 3;
/** After this many uses the hint has done its job and stops. */
export const AI_HINT_MAX_USES = 2;
/** At most this many hint showings per person per day (UTC). */
export const AI_HINT_MAX_PER_DAY = 3;
/** At most this many hints on one screen. */
export const AI_HINT_MAX_PER_SCREEN = 1;

const DENIED_WORDS = [
  "safeguard",
  "concern",
  "medical",
  "injur",
  "incident",
  "clearance",
  "emergency",
  "allerg",
  "custody",
  "pickup",
];

/**
 * Never a hint on a safeguarding, medical or emergency item: the notification category or kind,
 * or the hint kind itself, naming any of them refuses it.
 */
export function isDeniedHintSource(category: string | null | undefined, kind?: string | null) {
  const c = (category ?? "").toLowerCase();
  if (c === "safeguarding") return true;
  const k = `${c} ${(kind ?? "").toLowerCase()}`;
  return DENIED_WORDS.some((w) => k.includes(w));
}

export const isAiHintKind = (k: unknown): k is AiHintKind =>
  typeof k === "string" && (AI_HINT_KIND_KEYS as readonly string[]).includes(k);

/** A known hint kind that is not about safeguarding, medical or emergency matters. */
export const hintKindAllowed = (k: unknown): k is AiHintKind =>
  isAiHintKind(k) && !isDeniedHintSource(null, k);

// ───────────────────────────── the person's counters ─────────────────────────────

export interface AiHintCounter {
  /** Times the hint was shown. */
  shown: number;
  /** Times the person used it (opened the Sidekick from it). */
  used: number;
  /** "Don't suggest this". */
  off: boolean;
}

/** `ai.hints.state` (user scope): per-kind counters and today's showings. */
export interface AiHintState {
  v: 1;
  kinds: Partial<Record<AiHintKind, AiHintCounter>>;
  /** The UTC day `today` counts (YYYY-MM-DD), "" before the first showing. */
  day: string;
  /** Showings on `day`. */
  today: number;
}

export const EMPTY_AI_HINT_STATE: AiHintState = { v: 1, kinds: {}, day: "", today: 0 };

/** The UTC day of a date (YYYY-MM-DD). */
export const aiHintDay = (d: Date = new Date()): string => d.toISOString().slice(0, 10);

const isCount = (n: unknown, max: number) =>
  Number.isInteger(n) && Number(n) >= 0 && Number(n) <= max;

/** The settings validator for `ai.hints.state`: null when valid, else a sentence. */
export function validateAiHintState(v: unknown): string | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return "Hint state must be an object";
  const s = v as Record<string, unknown>;
  if (s.v !== 1) return "Hint state version must be 1";
  if (typeof s.day !== "string" || (s.day !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(s.day)))
    return "Hint state day must be YYYY-MM-DD";
  if (!isCount(s.today, 1000)) return "Hint state today must be a whole number";
  if (!s.kinds || typeof s.kinds !== "object" || Array.isArray(s.kinds))
    return "Hint state kinds must be an object";
  for (const [k, c] of Object.entries(s.kinds as Record<string, unknown>)) {
    if (!isAiHintKind(k)) return `Unknown hint kind ${k.slice(0, 40)}`;
    if (!c || typeof c !== "object") return "Each hint counter must be an object";
    const x = c as Record<string, unknown>;
    if (!isCount(x.shown, 100_000) || !isCount(x.used, 100_000) || typeof x.off !== "boolean")
      return "Each hint counter needs shown, used and off";
    if (Object.keys(x).some((key) => !["shown", "used", "off"].includes(key)))
      return "Hint counters hold shown, used and off only";
  }
  if (Object.keys(s).some((key) => !["v", "kinds", "day", "today"].includes(key)))
    return "Hint state holds v, kinds, day and today only";
  return null;
}

/** A stored value, or the empty state when it is missing or invalid. */
export const parseAiHintState = (v: unknown): AiHintState =>
  validateAiHintState(v) === null ? (v as AiHintState) : EMPTY_AI_HINT_STATE;

const counterOf = (s: AiHintState, kind: AiHintKind): AiHintCounter =>
  s.kinds[kind] ?? { shown: 0, used: 0, off: false };

const todayOf = (s: AiHintState, day: string) => (s.day === day ? s.today : 0);

/** This kind may still be suggested to the person (ignores the daily cap). */
export function hintKindLive(s: AiHintState, kind: AiHintKind): boolean {
  if (!hintKindAllowed(kind)) return false;
  const c = counterOf(s, kind);
  if (c.off || c.used >= AI_HINT_MAX_USES) return false;
  return !(c.used === 0 && c.shown >= AI_HINT_MAX_UNUSED_SHOWINGS);
}

/** This kind may be shown now: live and today's cap not reached. */
export const canShowHint = (s: AiHintState, kind: AiHintKind, day: string): boolean =>
  hintKindLive(s, kind) && todayOf(s, day) < AI_HINT_MAX_PER_DAY;

/**
 * The one hint a screen shows (at most 1 per screen): the first candidate that may be shown now,
 * else null. Candidates are the screen's items' hint kinds in display order.
 */
export function pickScreenHint<T extends { kind: AiHintKind }>(
  s: AiHintState,
  candidates: readonly (T | null | undefined)[],
  day: string,
): T | null {
  for (const c of candidates) if (c && canShowHint(s, c.kind, day)) return c;
  return null;
}

/** After a showing (the server refuses one that `canShowHint` says no to). */
export function recordHintShown(s: AiHintState, kind: AiHintKind, day: string): AiHintState {
  const c = counterOf(s, kind);
  return {
    v: 1,
    kinds: { ...s.kinds, [kind]: { ...c, shown: c.shown + 1 } },
    day,
    today: todayOf(s, day) + 1,
  };
}

/** After the person used the hint (opened the Sidekick from it). */
export function recordHintUsed(s: AiHintState, kind: AiHintKind): AiHintState {
  const c = counterOf(s, kind);
  return { ...s, kinds: { ...s.kinds, [kind]: { ...c, used: c.used + 1 } } };
}

/** "Don't suggest this": the kind stops for good (until the person resets hints). */
export function recordHintDismissed(s: AiHintState, kind: AiHintKind): AiHintState {
  const c = counterOf(s, kind);
  return { ...s, kinds: { ...s.kinds, [kind]: { ...c, off: true } } };
}
