import { specialTerms } from "../../capabilities/functions/checks.function";
import { splitByConsent } from "../../ai_consent/functions/ai-consent-rule.function";
import type { HandleRecord } from "../../chat/functions/handles.function";

/*
 * The coach's phase 4 tools (agent/tools/coach.ts), the pure part: what the model may read about
 * team goals and missed sessions, and the rules of a guardian note. No Encore, no I/O.
 *
 * - Athletes appear only with their AI consent (C9), by first name and handle; the rest are a count.
 * - Free text a person wrote (a goal title or description) is never sent; the goal's kind and
 *   progress are. A note the model drafts is checked before the approval card: one paragraph,
 *   no markup, never a health or safeguarding word.
 */

type AddHandle = (r: HandleRecord) => string;

/** The fields of development's goal view read here (GoalViewWire). */
export interface GoalLike {
  id: string;
  athleteId: string;
  athleteName: string;
  teamName: string | null;
  type: string;
  status: string;
  dueDate: string;
  progress: { pct: number; pace: string; daysLeft: number; met: boolean };
}

/** The fields of development's team overview read here (TeamGoalsOverviewWire). */
export interface GoalsOverviewLike {
  counts: object;
  behindGoals: GoalLike[];
  dueSoonGoals: GoalLike[];
  recentlyAchieved: GoalLike[];
}

const firstName = (full: string) => full.trim().split(/\s+/)[0] ?? "";

/** One goal as the model reads it: no id, no title, no description, the athlete by handle. */
export function goalFact(g: GoalLike, add: AddHandle) {
  return {
    athlete: add({ kind: "athlete", id: g.athleteId, label: firstName(g.athleteName) }),
    firstName: firstName(g.athleteName),
    team: g.teamName,
    kind: g.type,
    status: g.status,
    dueDate: g.dueDate,
    progressPercent: Math.round(g.progress.pct),
    pace: g.progress.pace,
    daysLeft: g.progress.daysLeft,
  };
}

/** Team goals for the model: counts, then behind / due soon / achieved for consented athletes. */
export function teamGoalFacts(o: GoalsOverviewLike, allowed: ReadonlySet<string>, add: AddHandle) {
  const read = new Set<string>();
  const pick = (list: readonly GoalLike[]) => {
    const s = splitByConsent(list, (g) => g.athleteId, allowed);
    const kept = s.kept.slice(0, 20);
    for (const g of kept) read.add(g.athleteId);
    return { goals: kept.map((g) => goalFact(g, add)), withheld: s.withheld };
  };
  const behind = pick(o.behindGoals);
  const dueSoon = pick(o.dueSoonGoals);
  const achieved = pick(o.recentlyAchieved);
  const withheld = behind.withheld + dueSoon.withheld + achieved.withheld;
  return {
    model: {
      counts: { ...o.counts },
      behind: behind.goals,
      dueSoon: dueSoon.goals,
      recentlyAchieved: achieved.goals,
      ...(withheld ? { goalsOfAthletesWithoutAiConsent: withheld } : {}),
    },
    records: behind.goals.length + dueSoon.goals.length + achieved.goals.length,
    /** The athletes whose data was read (server-only: the access-log line). */
    athleteIds: [...read],
  };
}

/**
 * What a session plan should work on, from the goals that are behind or due soon (consented
 * athletes only): each goal kind with how many athletes, most first. Never a name.
 */
export function planFocus(o: GoalsOverviewLike, allowed: ReadonlySet<string>) {
  const active = splitByConsent(
    [...o.behindGoals, ...o.dueSoonGoals],
    (g) => g.athleteId,
    allowed,
  ).kept;
  const byKind = new Map<string, Set<string>>();
  for (const g of active) byKind.set(g.type, (byKind.get(g.type) ?? new Set()).add(g.athleteId));
  return [...byKind.entries()]
    .map(([kind, ids]) => ({ kind, athletes: ids.size }))
    .sort((a, b) => b.athletes - a.athletes || a.kind.localeCompare(b.kind))
    .slice(0, 6);
}

/** The fields of attendance's missed list read here (MissedAthleteWire). */
export interface MissedLike {
  athleteId: string;
  teamId: string;
  streak: number;
  absences: number;
}

/** Missed sessions for the model: consented athletes by handle, the rest only counted. */
export function missedFacts(
  missed: readonly MissedLike[],
  allowed: ReadonlySet<string>,
  names: ReadonlyMap<string, string>,
  teams: ReadonlyMap<string, string>,
  add: AddHandle,
) {
  const s = splitByConsent(missed, (m) => m.athleteId, allowed);
  const athletes = s.kept.slice(0, 30).map((m) => {
    const name = firstName(names.get(m.athleteId) ?? "") || "Athlete";
    return {
      athlete: add({ kind: "athlete", id: m.athleteId, label: name }),
      firstName: name,
      team: teams.get(m.teamId) ?? null,
      missedInARow: m.streak,
      missedInWindow: m.absences,
    };
  });
  return {
    model: { athletes, ...(s.withheld ? { athletesWithoutAiConsent: s.withheld } : {}) },
    athleteIds: s.kept.slice(0, 30).map((m) => m.athleteId),
  };
}

export const NOTE_MAX = 600;
export const NOTE_SUBJECT_MAX = 80;
export const NOTE_REFUSED =
  "That note can't be sent: keep it to one short paragraph of plain text, with no health or safeguarding details.";

/** A guardian note's text, cleaned: plain text, at most 600 characters, no special words. */
export function cleanNote(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v
    .replace(/[\p{Cc}\p{Cf}<>]/gu, (c) => (c === "\n" ? "\n" : " "))
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (!s || [...s].length > NOTE_MAX || specialTerms(s).length) return null;
  if (/https?:\/\/|www\./i.test(s)) return null;
  return s;
}

/** The thread subject for a note about a child (no health words; the child's first name). */
export function noteSubject(childFirstName: string): string {
  return `About ${childFirstName}`.slice(0, NOTE_SUBJECT_MAX);
}

/** The fields of messaging's contact list read here (ContactWire). */
export interface ContactLike {
  userId: string;
  kind: string;
  athleteIds: string[];
}

/** The child's guardians the caller may message (messaging decided who is a contact). */
export function guardianRecipients(contacts: readonly ContactLike[], athleteId: string): string[] {
  return [
    ...new Set(
      contacts
        .filter((c) => c.kind === "guardian" && c.athleteIds.includes(athleteId))
        .map((c) => c.userId),
    ),
  ].sort();
}

/** What a guardian-note confirmation is bound to (the write re-checks exactly this). */
export const noteSubjectOf = (athleteId: string, userIds: readonly string[], text: string) => ({
  athleteId,
  userIds: [...userIds].sort(),
  text,
});
