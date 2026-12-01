import { COMMUNITY_EMOJI_GROUPS } from "../community/emoji";

/*
 * Academy quick reactions (L3, ACA-1839). Each academy picks the three reactions its members tap
 * first, without opening the picker: one set for the Community, one for messaging, the way a Slack
 * admin sets the one-click reactions. Exactly three, each from the reaction list the picker offers
 * (`COMMUNITY_EMOJI_GROUPS`), no repeats. A member can still react with any other emoji from the
 * picker: the set only decides what is shown first.
 *
 * The sets are Settings keys (`community.quickReactions`, `messaging.quickReactions`), written only
 * by each service's own endpoint (`PUT /community/quick-reactions`, `PUT /messages/quick-reactions`)
 * by staff holding `settings.tenant.edit` at the academy, and only while the capability flag
 * `comms.quickReactions` is on (off everywhere). The server stays the authority: this module holds
 * the rule both services and the clients share, nothing that decides who may change it.
 */

/** How many quick reactions an academy picks per surface. */
export const QUICK_REACTION_COUNT = 3;

/** Where an academy's quick reactions show. */
export const QUICK_REACTION_SURFACES = ["community", "messaging"] as const;
export type QuickReactionSurface = (typeof QUICK_REACTION_SURFACES)[number];

/** Every reaction an academy may pick: the picker's list, each emoji once, in picker order. */
export const QUICK_REACTION_CHOICES: readonly string[] = [
  ...new Set(COMMUNITY_EMOJI_GROUPS.flatMap((g) => g.emoji.map((e) => e.emoji))),
];

/**
 * The three each surface shows until the academy picks its own: the first three of the reactions
 * each surface offered before (the Community's ❤️ 👏 🔥, messaging's 👍 ❤️ 😂).
 */
export const DEFAULT_QUICK_REACTIONS: Readonly<Record<QuickReactionSurface, readonly string[]>> = {
  community: ["❤️", "👏", "🔥"],
  messaging: ["👍", "❤️", "😂"],
};

export const isQuickReactionSurface = (v: unknown): v is QuickReactionSurface =>
  v === "community" || v === "messaging";

/** Whether `v` is one of the reactions an academy may pick. */
export const isQuickReactionChoice = (v: unknown): v is string =>
  typeof v === "string" && QUICK_REACTION_CHOICES.includes(v);

/** Trims each entry of a list of strings; anything else is returned as it came (pure). */
export function normaliseQuickReactions(v: unknown): unknown {
  if (!Array.isArray(v)) return v;
  return v.map((x) => (typeof x === "string" ? x.trim() : x));
}

/**
 * Why `v` is not a valid set, or null: exactly three, each from the reaction list, all different.
 * The Settings key validates with this too, so no write path can store anything else.
 */
export function quickReactionsError(v: unknown): string | null {
  if (!Array.isArray(v) || v.length !== QUICK_REACTION_COUNT)
    return "Choose exactly three quick reactions";
  if (!v.every(isQuickReactionChoice)) return "Choose each quick reaction from the reaction list";
  if (new Set(v).size !== v.length) return "Choose three different quick reactions";
  return null;
}

/** The set in effect: the stored one when it is valid, else the surface's default (pure). */
export function effectiveQuickReactions(stored: unknown, surface: QuickReactionSurface): string[] {
  if (Array.isArray(stored) && quickReactionsError(stored) === null)
    return stored.filter(isQuickReactionChoice);
  return [...DEFAULT_QUICK_REACTIONS[surface]];
}

/** Whether two sets are the same reactions in the same order. */
export const sameQuickReactions = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/** `GET /community/quick-reactions` and `GET /messages/quick-reactions`. */
export interface QuickReactionsView {
  surface: QuickReactionSurface;
  /** The three in effect, in the order they show. */
  reactions: readonly string[];
  /** Every reaction the academy may pick, in picker order. */
  choices: readonly string[];
  /** How many to pick (always `QUICK_REACTION_COUNT`). */
  count: number;
  /** The academy shows the surface's default three. */
  isDefault: boolean;
  /** The caller may change the set (the server's answer: `settings.tenant.edit` at the academy). */
  canManage: boolean;
}

/** The view for a caller (pure). */
export function quickReactionsView(
  surface: QuickReactionSurface,
  stored: unknown,
  canManage: boolean,
): QuickReactionsView {
  const reactions = effectiveQuickReactions(stored, surface);
  return {
    surface,
    reactions,
    choices: QUICK_REACTION_CHOICES,
    count: QUICK_REACTION_COUNT,
    isDefault: sameQuickReactions(reactions, DEFAULT_QUICK_REACTIONS[surface]),
    canManage,
  };
}

/**
 * The quick reactions a reaction bar shows: the academy's three while its quick reactions are on,
 * else what the surface offered before (`fallback`) (pure).
 */
export function quickReactionsShown(
  on: boolean,
  stored: unknown,
  surface: QuickReactionSurface,
  fallback: readonly string[],
): string[] {
  return on ? effectiveQuickReactions(stored, surface) : [...fallback];
}

/** The audit row of a change (pure): the emoji before and after, nothing when nothing changed. */
export function quickReactionsChanges(
  before: readonly string[],
  after: readonly string[],
): { field: "quickReactions"; before: string[]; after: string[]; class: "public" }[] {
  return sameQuickReactions(before, after)
    ? []
    : [{ field: "quickReactions", before: [...before], after: [...after], class: "public" }];
}
