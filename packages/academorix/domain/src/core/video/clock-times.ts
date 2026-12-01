// Academorix file contract:
// Purpose: finds the match-video times ("12:34" and "12:34–12:44") an answer about a match mentions, so a screen with the video can jump to them.
// Boundary: pure text reading; a time is a clock in the match video, never a date or a person; the screen decides whether to offer a jump (only where a player is mounted).
// Runtime: any
// Governing contract: apps/academorix/help/src/internal/adr/0041-video-analysis-pipeline.md

/** A time or range found in a text: where it sits, and the video times it names. */
export interface ClockTime {
  /** Offset of the match in the text and its length (to cut the text around it). */
  index: number;
  length: number;
  text: string;
  fromMs: number;
  /** The end of a range ("12:34–12:44"), else null. */
  toMs: number | null;
}

const CLOCK = String.raw`\d{1,3}:[0-5]\d(?::[0-5]\d)?`;
// A time of day ("10:30 am", "10:30-11:30 am") is not a match time: no am/pm may follow the time or
// the range it starts. (A 24-hour time of day such as 18:30 cannot be told from a match time.)
const AMPM = String.raw`\s*[apAP]\.?[mM]\b`;
const RE = new RegExp(
  String.raw`(?<![\d:.])(${CLOCK})(?:\s*[–—-]\s*(${CLOCK}))?(?![\d:])(?!${AMPM})(?!\s*[–—-]\s*${CLOCK}${AMPM})`,
  "g",
);

/** "12:34" → 754000 and "1:02:03" → 3723000. */
function ms(clock: string): number {
  const p = clock.split(":").map(Number);
  const seconds = p.length === 3 ? p[0]! * 3600 + p[1]! * 60 + p[2]! : p[0]! * 60 + p[1]!;
  return seconds * 1000;
}

/**
 * Every clock time or range in the text, in order. A range whose end is before its start is read
 * as two times in a row: only the first is returned as a range's start, the end is dropped.
 */
export function findClockTimes(text: string): ClockTime[] {
  const out: ClockTime[] = [];
  for (const m of text.matchAll(RE)) {
    const from = ms(m[1]!);
    const to = m[2] ? ms(m[2]) : null;
    if (to !== null && to < from)
      out.push({ index: m.index!, length: m[1]!.length, text: m[1]!, fromMs: from, toMs: null });
    else out.push({ index: m.index!, length: m[0].length, text: m[0], fromMs: from, toMs: to });
  }
  return out;
}

/** The text cut into plain pieces and times, for a renderer to map over. */
export function splitClockTimes(
  text: string,
): ({ kind: "text"; text: string } | ({ kind: "time" } & ClockTime))[] {
  const parts: ReturnType<typeof splitClockTimes> = [];
  let at = 0;
  for (const t of findClockTimes(text)) {
    if (t.index > at) parts.push({ kind: "text", text: text.slice(at, t.index) });
    parts.push({ kind: "time", ...t });
    at = t.index + t.length;
  }
  if (at < text.length) parts.push({ kind: "text", text: text.slice(at) });
  return parts;
}
