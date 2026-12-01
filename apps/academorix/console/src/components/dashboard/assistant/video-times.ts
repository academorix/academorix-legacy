// Academorix file contract:
// Purpose: decides which answer rows and texts carry a match-video clock time the Assistant answer can turn into a jump (pure, no React).
// Boundary: reads text and block items only; a row linked to a record never offers a jump (its card is already a link); the jump itself and its "only while a player is on the page" rule live in lib/video-seek.ts.
// Runtime: any
// Governing contract: apps/academorix/help/src/internal/adr/0041-video-analysis-pipeline.md

import type { AssistantBlock, AssistantBlockItem } from "@academorix/api";
import { findClockTimes, type ClockTime } from "@academorix/domain";

/** A value that is only a clock ("12:40", "1:02:03"): a block can carry a match time as `at`. */
const CLOCK_ONLY = /^\s*\d{1,3}:[0-5]\d(?::[0-5]\d)?\s*$/;

/** The kinds that never hold a video row (a source chip names a tool or a web page). */
const NOT_VIDEO = new Set(["tool", "web"]);

/** True when the text names at least one match-video time or range. */
export function textHasVideoTimes(text: string | null | undefined): boolean {
  return !!text && findClockTimes(text).length > 0;
}

/** The clock an item's `at` carries when it is a video time and not a date, else null. */
export function atClock(at: string | null | undefined): ClockTime | null {
  if (!at || !CLOCK_ONLY.test(at)) return null;
  return findClockTimes(at.trim())[0] ?? null;
}

/**
 * Whether a row may turn its clock times into jump buttons: it has no record behind it (no id,
 * so no link overlay) and is not a source chip. A row linked to a record shows its time as text.
 */
export function rowCanJump(item: Pick<AssistantBlockItem, "kind" | "id">): boolean {
  return !item.id && !NOT_VIDEO.has(item.kind);
}

/** Which parts of a row carry a video time: its label, its sub line, its `at` value. */
export function rowVideoTimes(item: AssistantBlockItem): {
  label: boolean;
  sub: boolean;
  at: ClockTime | null;
} {
  const at = atClock(item.at);
  if (!rowCanJump(item)) return { label: false, sub: false, at: null };
  return { label: textHasVideoTimes(item.label), sub: textHasVideoTimes(item.sub), at };
}

/**
 * Whether any record_list row of the blocks can jump (for the one hint under the answer). Only
 * what can really be clicked counts: a timeline block shows its times as text, so it never
 * promises a jump.
 */
export function blocksHaveVideoTimes(blocks: readonly AssistantBlock[] | undefined): boolean {
  for (const b of blocks ?? []) {
    if (b.kind !== "record_list") continue;
    for (const it of b.items ?? []) {
      const r = rowVideoTimes(it);
      if (r.label || r.sub || r.at) return true;
    }
  }
  return false;
}
