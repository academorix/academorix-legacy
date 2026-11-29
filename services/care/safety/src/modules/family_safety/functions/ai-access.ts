/*
 * The family access-log line for Academorix AI (plan ai-full-scope §11, phase 4), the pure part.
 * Whenever the assistant drafts from a child's data for a member, the child's access log gets one
 * line "Academorix AI drafted from <source> for <member>", which the child's guardians and console
 * staff see ("who viewed my child's data"). No Encore, no I/O.
 *
 * - The source is a closed list of what the AI may read (attendance, the profile, goals …). There
 *   is no safeguarding or medical source: the AI never reads them, so they are never a line, and an
 *   unknown source is refused.
 * - A member reading their own child (a guardian) or their own record (an adult athlete) gets no
 *   line: the log is about other people reading a child's data.
 * - The same member, child and source within ten minutes is one line (a conversation of several
 *   questions is not several accesses), like every other access-log line.
 */

export const AI_ACCESS_SOURCES = [
  "attendance",
  "profile",
  "goals",
  "schedule",
  "billing",
  "progress",
  "term_report",
] as const;
export type AiAccessSource = (typeof AI_ACCESS_SOURCES)[number];

export const isAiAccessSource = (v: unknown): v is AiAccessSource =>
  typeof v === "string" && (AI_ACCESS_SOURCES as readonly string[]).includes(v);

/** The words for each source in the line (English: the access log is stored in English). */
const SOURCE_WORDS: Record<AiAccessSource, string> = {
  attendance: "attendance",
  profile: "the profile",
  goals: "goals",
  schedule: "the schedule",
  billing: "billing",
  progress: "progress",
  term_report: "the term's records",
};

/** At most this many children per call (one tool result never lists more). */
export const AI_ACCESS_MAX = 200;

/** The access-log line (the `reason` column). */
export function aiAccessLine(source: AiAccessSource, member: string): string {
  const who = member.replace(/\s+/g, " ").trim().slice(0, 80) || "a member";
  return `Academorix AI drafted from ${SOURCE_WORDS[source]} for ${who}`;
}

/** The children that get a line: not the member's own children, not the member themself. */
export function aiAccessTargets(
  athleteIds: readonly string[],
  own: { childIds: ReadonlySet<string>; selfAthleteId: string | null },
): string[] {
  return [...new Set(athleteIds)].filter((id) => !own.childIds.has(id) && id !== own.selfAthleteId);
}
