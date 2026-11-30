import type { AdminAthleteDetail, CoachNote, GuardianView } from "@academorix/api";
import { fullName } from "@academorix/domain";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

/*
 * Coach notes, the pure parts: which teams a note can be written on, whether the form may be
 * sent, what the share dialog says and how a list of notes is grouped. Who may add or share, and
 * how long a note may be, are the server's answers (`canAdd`, `canShare`, its own error); nothing
 * here decides them.
 */

type Enrollment = AdminAthleteDetail["enrollments"][number];

/** A team the athlete is on now, with the season it runs in (the period field's placeholder). */
export interface NoteTeam {
  id: string;
  name: string;
  sportKey: string;
  ageGroup: string;
  seasonName: string;
}

/** The teams the athlete is enrolled on today: an ended enrollment cannot take a new note. */
export function activeTeams(enrollments: readonly Enrollment[]): NoteTeam[] {
  const seen = new Set<string>();
  const out: NoteTeam[] = [];
  for (const e of enrollments) {
    if (e.endedOn !== null || seen.has(e.team.id)) continue;
    seen.add(e.team.id);
    out.push({
      id: e.team.id,
      name: e.team.name,
      sportKey: e.team.sportKey,
      ageGroup: e.team.ageGroup,
      seasonName: e.seasonName,
    });
  }
  return out;
}

/** The only team there is, preselected; with several the coach chooses. */
export function defaultTeamId(teams: readonly NoteTeam[]): string | null {
  return teams.length === 1 ? teams[0]!.id : null;
}

/** A note needs words and a team. Its length limit is the server's, answered in its own words. */
export function canSubmit(input: { body: string; teamId: string | null }): boolean {
  return input.teamId !== null && input.body.trim().length > 0;
}

/** What is sent: trimmed text, and no period rather than an empty one. */
export function noteInput(input: { body: string; period: string }): {
  body: string;
  period: string | null;
} {
  const period = input.period.trim();
  return { body: input.body.trim(), period: period === "" ? null : period };
}

/** The guardians whose accounts are linked to the athlete, by name (a pending claim has none yet). */
export function guardianNames(guardians: readonly GuardianView[]): string[] {
  return guardians
    .filter((g) => g.linkStatus === "active")
    .map((g) => fullName(g.user).trim())
    .filter((n) => n !== "");
}

/** The words of the confirmation before a note reaches the family, or is taken back. */
export interface ShareCopy {
  titleKey: AcademorixMessageKey;
  bodyKey: AcademorixMessageKey;
  confirmKey: AcademorixMessageKey;
}

export function shareCopy(input: {
  toShare: boolean;
  guardianNames: readonly string[];
}): ShareCopy {
  if (!input.toShare)
    return {
      titleKey: "console.coachNotes.confirm.unshare.title",
      bodyKey: "console.coachNotes.confirm.unshare.body",
      confirmKey: "console.coachNotes.unshare",
    };
  return {
    titleKey: "console.coachNotes.confirm.share.title",
    bodyKey:
      input.guardianNames.length > 0
        ? "console.coachNotes.confirm.share.bodyNames"
        : "console.coachNotes.confirm.share.body",
    confirmKey: "console.coachNotes.share",
  };
}

export interface NoteGroup {
  /** The period label; null for notes that carry none. */
  period: string | null;
  notes: readonly CoachNote[];
}

/** Is any note labelled with a period? Without one the list is not grouped at all. */
export function hasPeriods(notes: readonly CoachNote[]): boolean {
  return notes.some((n) => (n.period ?? "").trim() !== "");
}

/**
 * Notes grouped by period label, groups in the order they first appear (the server's order,
 * newest first), the notes with no period last.
 */
export function groupByPeriod(notes: readonly CoachNote[]): NoteGroup[] {
  const groups = new Map<string, CoachNote[]>();
  const none: CoachNote[] = [];
  for (const n of notes) {
    const period = (n.period ?? "").trim();
    if (period === "") {
      none.push(n);
      continue;
    }
    const list = groups.get(period);
    if (list) list.push(n);
    else groups.set(period, [n]);
  }
  const out: NoteGroup[] = [...groups].map(([period, list]) => ({ period, notes: list }));
  if (none.length > 0) out.push({ period: null, notes: none });
  return out;
}
