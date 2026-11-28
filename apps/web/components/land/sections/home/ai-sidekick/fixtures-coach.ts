/**
 * The coach demo's fake data (ACA-2386): one invented academy, one coach's Wednesday, the U12
 * squad's attendance and who can play. Nothing here is a real academy, child or coach. Names, the
 * branch and the day are English keys of the website dictionaries (`COACH_WORDS`), read in the
 * page's language by `copy.ts` (in that dictionary's script); every figure is a plain number
 * formatted by the demo in the page's language (Latin digits).
 */

/** The demo's sport: the session and venue words come from its terminology. */
export const COACH_SPORT = "football";

export const COACH_ACADEMY = "Desert Falcons Academy";
export const COACH_BRANCH = "Mirdif";
/** The coach's initials on the avatar. */
export const COACH_INITIALS = "AR";
/** The age groups the coach takes. */
export const COACH_SQUADS = [10, 12, 14] as const;
/** "Today" in the demo, as the console writes it (one text on the server and in the browser). */
export const COACH_DAY = "Wed 25 Nov";

export type SessionFocus = "technical" | "pressing" | "matchPrep";
export type SessionStatus = "done" | "next" | "later";

export interface CoachSession {
  id: string;
  time: string;
  age: number;
  focus: SessionFocus;
  venue: number;
  athletes: number;
  status: SessionStatus;
}

export const COACH_SESSIONS: readonly CoachSession[] = [
  {
    id: "u10",
    time: "16:00",
    age: 10,
    focus: "technical",
    venue: 1,
    athletes: 14,
    status: "done",
  },
  { id: "u12", time: "17:00", age: 12, focus: "pressing", venue: 2, athletes: 18, status: "next" },
  {
    id: "u14",
    time: "18:30",
    age: 14,
    focus: "matchPrep",
    venue: 1,
    athletes: 20,
    status: "later",
  },
];

/** The session the brief is about. */
export const BRIEF_SESSION = COACH_SESSIONS[1]!;
export const PLAN_LENGTH_MIN = 60;

/** The plan before the drill is added; `slot` is where the suggested drill goes. */
export const COACH_PLAN = [
  { key: "warmup", minutes: 10 },
  { key: "rondo", minutes: 15 },
  { key: "slot", minutes: 0 },
  { key: "game", minutes: 20 },
] as const;

/** U12 attendance, share of sessions attended, the last six weeks (oldest first), in per cent. */
export const ATTENDANCE_WEEKS = [76, 79, 78, 83, 86, 89] as const;

/** Athletes who can't play today. Only the word "Injured" is shown, never a reason. */
export const NOT_CLEARED: readonly string[] = ["Omar K.", "Yusuf A."];

export const DRILL_MINUTES = 12;

/** Every word of this fixture the demo shows, read through the page's dictionary (`copy.ts`). */
export const COACH_WORDS: readonly string[] = [
  COACH_ACADEMY,
  COACH_BRANCH,
  COACH_DAY,
  ...NOT_CLEARED,
];
