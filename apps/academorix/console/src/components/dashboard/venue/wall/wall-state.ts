import { liveLabel, type LiveWord, type VenueLive, type VenueLiveStatus } from "@academorix/venue-geometry";

/*
 * The Venue wall's pure helpers (VENUE-3D-REQUIREMENTS G9, S2): what a label says (a space's name, the status
 * word, the counts: never what is on and never a person), how stale the data is, whether the live state really
 * changed since the last poll (so a day-long screen rebuilds nothing on a poll that said the same thing), and the
 * size of the large labels. No React, no three.js.
 */

/** Without a fresh answer for this long, the wall says when it last had one (six polls of 5 s). */
export const STALE_AFTER_MS = 30_000;

/**
 * Whether the stamp "Updated hh:mm" shows. `receivedAt` is when this browser last received an answer (the
 * query's own clock, so a wrong device clock never decides it against the server's time); a failing refresh or
 * a browser that says offline is stale at once. Nothing received yet: nothing to stamp.
 */
export function isStale(o: {
  receivedAt: number | null | undefined;
  now: number;
  failing: boolean;
  maxAgeMs?: number;
}): boolean {
  if (!o.receivedAt) return false;
  return o.failing || o.now - o.receivedAt > (o.maxAgeMs ?? STALE_AFTER_MS);
}

/**
 * A short text that changes only when what the wall draws changes: each space's status, line and counts and
 * the floodlights. The moment (`at`) is left out, so a poll that found nothing new compares equal.
 */
export function liveSignature(live: VenueLive | null | undefined): string {
  if (!live) return "none";
  const rows = Object.keys(live.spaces)
    .sort()
    .map((id) => {
      const s = live.spaces[id]!;
      const c = s.count ? `${s.count.in}/${s.count.expected}` : "";
      return `${id}:${s.status}:${s.line ?? ""}:${c}`;
    });
  return `${rows.join("|")}#${[...live.lightsOn].sort().join(",")}`;
}

/**
 * What follows a space's name on the wall: the status word and the counts ("On now · 13 of 14 in"). Null for a
 * free space. The name of what is on (a session or group) is left out on purpose: the wall is read from across
 * a lobby.
 */
export function wallDetail(
  id: string,
  live: VenueLive | null,
  words: Record<LiveWord, string>,
  countLine: (count: { in: number; expected: number } | null) => string | null,
): string | null {
  if (!live) return null;
  const l = liveLabel(id, live);
  if (l.word === "free") return null;
  return [words[l.word], countLine(l.count)].filter(Boolean).join(" · ");
}

/** The dot beside a label's name: a token colour per status (the word carries the meaning too). */
export const STATUS_DOT: Record<VenueLiveStatus, string> = {
  live: "bg-accent",
  next: "bg-warning",
  hired: "bg-foreground",
  clash: "bg-danger",
  closed: "bg-muted",
  free: "bg-transparent",
};

/** The label's look: sized in `em`, so one font size on the box scales the whole chip. */
export const WALL_CHIP_CLASS =
  "pointer-events-none absolute top-0 flex max-w-[26em] items-center gap-[0.45em] whitespace-nowrap rounded-control border border-separator bg-overlay px-[0.7em] py-[0.25em] leading-tight text-foreground shadow-[var(--overlay-shadow)]";

export const MIN_FONT_PX = 14;
export const MAX_FONT_PX = 30;

/** The label font for a screen this wide: readable from a distance on a big screen, never under 14 px. */
export function wallFontPx(width: number): number {
  if (!Number.isFinite(width) || width <= 0) return MIN_FONT_PX;
  return Math.min(MAX_FONT_PX, Math.max(MIN_FONT_PX, Math.round(width / 70)));
}

/** Where the plan's metres land in a box: the SVG fits its viewBox (-2..size+2) with `meet`, centred. */
export function fitPlan(
  box: { w: number; h: number },
  size: readonly [number, number],
  margin = 2,
): { scale: number; x(m: number): number; y(m: number): number } {
  const vw = size[0] + margin * 2;
  const vh = size[1] + margin * 2;
  const scale = vw > 0 && vh > 0 ? Math.min(box.w / vw, box.h / vh) : 0;
  const ox = (box.w - vw * scale) / 2;
  const oy = (box.h - vh * scale) / 2;
  return { scale, x: (m) => ox + (m + margin) * scale, y: (m) => oy + (m + margin) * scale };
}

/** A label's size before it is measured (the plan draws in SVG units, so its HTML labels are estimated). */
export function estimateChip(
  chars: number,
  fontPx: number,
  dot: boolean,
): { w: number; h: number } {
  return {
    w: Math.ceil(chars * fontPx * 0.58 + fontPx * 1.4 + (dot ? fontPx * 0.9 : 0)),
    h: Math.ceil(fontPx * 1.75),
  };
}
