/*
 * Story stickers (ACA-699, FA-12b). A story may carry a few stickers placed over its one photo or
 * clip. Every sticker is coded: an emoji from a fixed list, a label word from a fixed list (the
 * phone words it in the member's language) or a score (two whole numbers, ours and theirs; the
 * opponent is never named). There is no free text, so a sticker can't carry a name, a contact
 * detail or anything the moderation filter would need to read, and nothing here is personal data.
 *
 * Positions are shares of the stage (0..1 from the start edge and the top), so a sticker lands in
 * the same place on every screen size; the phone mirrors x in a right-to-left language.
 */

/** The emoji a sticker may show. Sport-agnostic on purpose. */
export const STORY_STICKER_EMOJI = [
  "🔥",
  "👏",
  "💪",
  "🏆",
  "⭐",
  "🎉",
  "❤️",
  "🙌",
  "😀",
  "🥇",
  "📣",
  "✅",
] as const;

/** The label words a sticker may show; each is worded on the phone (en, ar, ru). */
export const STORY_STICKER_LABELS = [
  "match_day",
  "training_day",
  "well_done",
  "new_skill",
  "team_spirit",
  "personal_best",
  "see_you_there",
  "thank_you",
] as const;

export type StoryStickerKind = "emoji" | "label" | "score";

/** At most this many stickers on one story. */
export const STORY_STICKER_MAX = 5;
/** The highest number a score sticker shows on either side. */
export const STORY_SCORE_MAX = 999;

/** One sticker as stored (`posts.stickers`) and as sent. Unused fields are null. */
export interface StickerJson {
  kind: StoryStickerKind;
  emoji: string | null;
  label: string | null;
  ours: number | null;
  theirs: number | null;
  /** 0..1 from the start edge. */
  x: number;
  /** 0..1 from the top. */
  y: number;
  /** Degrees, -45..45. */
  rotation: number;
  /** 0.5..2. */
  scale: number;
}

/** What a client sends for one sticker. */
export interface StickerInput {
  kind: string;
  emoji?: string | null;
  label?: string | null;
  ours?: number | null;
  theirs?: number | null;
  x: number;
  y: number;
  rotation?: number | null;
  scale?: number | null;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const round3 = (n: number) => Math.round(n * 1000) / 1000;
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/**
 * Check and normalise the stickers sent with a new post. Answers the stored list, or a reason the
 * request is refused (worded for the member). Only a story takes stickers.
 */
export function parseStoryStickers(
  kind: "post" | "story",
  input: readonly StickerInput[] | undefined,
): { stickers: StickerJson[] } | { error: string } {
  if (!input || input.length === 0) return { stickers: [] };
  if (kind !== "story") return { error: "Only a story can have stickers" };
  if (input.length > STORY_STICKER_MAX) return { error: `Add up to ${STORY_STICKER_MAX} stickers` };
  const out: StickerJson[] = [];
  for (const s of input) {
    if (!s || typeof s !== "object") return { error: "That sticker isn't available" };
    if (!finite(s.x) || !finite(s.y)) return { error: "Place the sticker on the story" };
    if (s.rotation != null && !finite(s.rotation))
      return { error: "Place the sticker on the story" };
    if (s.scale != null && !finite(s.scale)) return { error: "Place the sticker on the story" };
    const base = {
      x: round3(clamp(s.x, 0, 1)),
      y: round3(clamp(s.y, 0, 1)),
      rotation: Math.round(clamp(s.rotation ?? 0, -45, 45)),
      scale: round3(clamp(s.scale ?? 1, 0.5, 2)),
    };
    if (s.kind === "emoji") {
      if (!s.emoji || !(STORY_STICKER_EMOJI as readonly string[]).includes(s.emoji))
        return { error: "That sticker isn't available" };
      out.push({ kind: "emoji", emoji: s.emoji, label: null, ours: null, theirs: null, ...base });
    } else if (s.kind === "label") {
      if (!s.label || !(STORY_STICKER_LABELS as readonly string[]).includes(s.label))
        return { error: "That sticker isn't available" };
      out.push({ kind: "label", emoji: null, label: s.label, ours: null, theirs: null, ...base });
    } else if (s.kind === "score") {
      const ok = (n: unknown): n is number =>
        finite(n) && Number.isInteger(n) && n >= 0 && n <= STORY_SCORE_MAX;
      if (!ok(s.ours) || !ok(s.theirs))
        return { error: `A score is two whole numbers from 0 to ${STORY_SCORE_MAX}` };
      out.push({
        kind: "score",
        emoji: null,
        label: null,
        ours: s.ours,
        theirs: s.theirs,
        ...base,
      });
    } else return { error: "That sticker isn't available" };
  }
  return { stickers: out };
}

/** Stored stickers as sent: only the known kinds, so a hand-edited row can't add a field. */
export function stickersWire(stored: readonly StickerJson[] | null | undefined): StickerJson[] {
  if (!stored?.length) return [];
  const r = parseStoryStickers("story", stored.slice(0, STORY_STICKER_MAX));
  return "stickers" in r ? r.stickers : [];
}
