import type { GoalProgress } from "@academorix/domain";

/*
 * Spec 057 V.44 (A1, A4): which active goals get a nudge today. Positive framing only — a
 * fortnightly "how's it going?" check-in prompt, and one "nearly there" at 80 % of the target.
 * Never a streak, a shortfall or a number (numbers may be hidden for young athletes).
 */

export const CHECK_IN_EVERY_DAYS = 14;
export const NEARLY_THERE_PCT = 0.8;
const DAY_MS = 86_400_000;

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

export interface NudgeGoal {
  id: string;
  status: string;
  startedOn: string;
  checkInPromptedOn: string | null;
  nearlySent: boolean;
  /** The goal's latest check-in date (YYYY-MM-DD), if any. */
  lastCheckIn: string | null;
}

/** Pure: today's nudges. A goal gets at most one, "nearly there" first. */
export function goalNudges(
  goals: readonly NudgeGoal[],
  progress: ReadonlyMap<string, Pick<GoalProgress, "pct" | "met">>,
  today: string,
): { checkIn: string[]; nearly: string[] } {
  const checkIn: string[] = [];
  const nearly: string[] = [];
  for (const g of goals) {
    if (g.status !== "active") continue;
    const p = progress.get(g.id);
    if (p && !g.nearlySent && !p.met && p.pct >= NEARLY_THERE_PCT) {
      nearly.push(g.id);
      continue;
    }
    const last = [g.startedOn, g.lastCheckIn, g.checkInPromptedOn]
      .filter((d): d is string => !!d)
      .sort()
      .at(-1)!;
    if (daysBetween(last, today) >= CHECK_IN_EVERY_DAYS) checkIn.push(g.id);
  }
  return { checkIn, nearly };
}
