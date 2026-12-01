import { specialTerms } from "../../capabilities/functions/checks.function";
import type { HandleRecord } from "./handles.function";

/*
 * The model's view of a coach's Coach Studio boards (plan 2026-11-11 item 13), pure so the eval
 * harness uses the same rules: title (one line, ≤ 80 characters), team name, mode and last
 * update, each board by handle. Never tokens, notes, players or frames. A board whose title
 * carries health / safeguarding words (EN / AR / RU, checks.ts) is left out and only counted.
 */

/** The most boards one call lists (the most recently updated first, as Studio orders them). */
export const MY_BOARDS_MAX = 20;

export interface BoardSummaryIn {
  id: string;
  title: string;
  mode: string;
  team: { name: string } | null;
  updatedAt: string;
}

/** The model's view of the caller's boards, and the handle records behind it. Pure. */
export function boardFacts(
  boards: readonly BoardSummaryIn[],
  add: (r: HandleRecord) => string,
): { model: { boards: unknown[]; boardsWithheld?: number }; records: number } {
  const kept: unknown[] = [];
  let withheld = 0;
  for (const b of boards) {
    if (kept.length >= MY_BOARDS_MAX) break;
    const title = b.title.replace(/\s+/g, " ").trim().slice(0, 80);
    if (!title || specialTerms(title).length) {
      withheld++;
      continue;
    }
    kept.push({
      handle: add({
        kind: "board",
        id: b.id,
        label: title,
        sub: b.team?.name ?? null,
        at: b.updatedAt,
      }),
      title,
      team: b.team?.name ?? null,
      mode: b.mode,
      updatedAt: b.updatedAt,
    });
  }
  return {
    model: { boards: kept, ...(withheld ? { boardsWithheld: withheld } : {}) },
    records: kept.length,
  };
}
