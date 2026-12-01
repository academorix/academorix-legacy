// Academorix file contract:
// Purpose: the short texts the Vision search indexes (ADR 0080 decision 6): an event's description, a tagged moment's tag and note, a playlist's title and note, a playlist item's note.
// Boundary: pure; an event's text names no one (kind, outcome, direction, set piece, side and period only); a coach's own words are kept as typed, cut to the entry's length.
// Runtime: encore service (video-analysis), also plain node for tests
// Governing contract: apps/academorix/docs/src/internal/adr/0080-vision-data-platform.md

/** What an entry is about. */
export const SEARCH_SOURCE_KINDS = ["event", "tag_mark", "playlist", "playlist_item"] as const;
export type SearchSourceKind = (typeof SEARCH_SOURCE_KINDS)[number];

/** The longest entry text (the column allows 600). */
export const MAX_BODY_CHARS = 600;
/** A cited moment around an event (an event has no length of its own): 4 s before, 8 s after. */
export const EVENT_LEAD_MS = 4000;
export const EVENT_WINDOW_MS = 12_000;

const KIND_WORDS: Readonly<Record<string, string>> = {
  sprint: "sprint",
  pass: "pass",
  shot: "shot",
  possession: "possession change",
  press: "press",
  goal: "goal",
  save: "save",
  set_piece: "set piece",
};
const SET_PIECE_WORDS: Readonly<Record<string, string>> = {
  corner: "corner",
  free_kick: "free kick",
  throw_in: "throw in",
  penalty: "penalty",
  goal_kick: "goal kick",
  kick_off: "kick off",
};

export interface EventForText {
  kind: string;
  outcome: string | null;
  direction: string | null;
  setPiece: string | null;
  /** ours | theirs | null (the match's side already applied). */
  side: "ours" | "theirs" | null;
  period: number | null;
  /** A coach added or corrected it. */
  byCoach: boolean;
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const cut = (s: string) => clean(s).slice(0, MAX_BODY_CHARS);
const humanise = (key: string) => key.replace(/[_-]+/g, " ").trim();

/** An event as words: "pass · complete · forward · period 1 · our side · coach". Names no one. */
export function eventSearchText(e: EventForText): string {
  const parts = [KIND_WORDS[e.kind] ?? humanise(e.kind)];
  if (e.setPiece) parts.push(SET_PIECE_WORDS[e.setPiece] ?? humanise(e.setPiece));
  if (e.outcome) parts.push(humanise(e.outcome));
  if (e.direction) parts.push(e.direction);
  if (e.period !== null) parts.push(`period ${e.period}`);
  if (e.side) parts.push(e.side === "ours" ? "our side" : "their side");
  if (e.byCoach) parts.push("coach");
  return cut(parts.join(" · "));
}

/** A tagged moment: its tag (the coach's name or the sport preset's words) and the coach's note. */
export function markSearchText(
  tag: { name: string | null; presetKey: string | null },
  note: string | null,
): string {
  const label = tag.name ?? (tag.presetKey ? humanise(tag.presetKey) : "tag");
  return cut(note ? `${label} · ${note}` : label);
}

/** A playlist: its title and note. */
export function playlistSearchText(title: string, note: string | null): string {
  return cut(note ? `${title} · ${note}` : title);
}

/** A playlist item: the playlist's title and the item's own note. */
export function playlistItemSearchText(playlistTitle: string, note: string): string {
  return cut(`${playlistTitle} · ${note}`);
}

/** The cited window of an event: from 4 s before it, 12 s long, never before the video starts. */
export function eventWindow(tMs: number): { tMs: number; durationMs: number } {
  const start = Math.max(0, tMs - EVENT_LEAD_MS);
  return { tMs: start, durationMs: EVENT_WINDOW_MS };
}
