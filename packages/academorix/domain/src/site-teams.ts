import { underScoreAge } from "./site-results";

/*
 * The Teams page of the Website editor (board TeamWebsiteSwitches, sites revamp wave 3h): one
 * table of the academy's teams with a switch for each thing a visitor can see. Staged: a change is
 * kept apart ("2 changes waiting. The site updates when you publish.") until Publish changes;
 * Discard drops it.
 *
 *   On the site   the team is listed (it must be chosen in a Programmes or Timetable section;
 *                 turning a chosen team off hides it everywhere the site lists teams)
 *   Coach shown   the team's coach appears on its card, but only after the coach said yes in the
 *                 app ("Show me on the academy website"); the switch cannot override their answer
 *   Timetable     the team's weekly sessions appear on its card and in the timetable
 *   Results       fixtures and results (competition's switch); always hidden for under-9 groups,
 *                 fixed and never turned on
 *
 * Nothing here is a child's name: a team's name, its ages, its branch, its coach. Defaults for a
 * team nobody touched: everything on.
 */

/** What a coach answered to "Show me on the academy website". */
export type SiteTeamCoachAnswer = "yes" | "waiting" | "no";

export interface SiteTeamSwitches {
  onSite: boolean;
  showCoach: boolean;
  showTimetable: boolean;
  showResults: boolean;
}

export const SITE_TEAM_DEFAULTS: SiteTeamSwitches = {
  onSite: true,
  showCoach: true,
  showTimetable: true,
  showResults: true,
};

export interface SiteTeamCoachView {
  /** The coach's name as the academy keeps it (console only, never public). */
  name: string;
  /** `usr_…`: the console draws their approved official photo with it. */
  userId: string;
  answer: SiteTeamCoachAnswer;
  /** When they answered (ISO); null while waiting. */
  answeredAt: string | null;
}

export interface SiteTeamRowView {
  /** `tea_…` */
  teamId: string;
  name: string;
  sportKey: string;
  ageGroup: string;
  minAge: number | null;
  maxAge: number | null;
  /** The branch the team trains at, as staff name it; null without one. */
  branchName: string | null;
  /** The team is chosen in a Programmes or Timetable section of the published site. */
  chosen: boolean;
  coach: SiteTeamCoachView | null;
  /** The published switches as stored (results: competition's), before the coach's answer and the under-9 rule. */
  published: SiteTeamSwitches;
  /** The switches as the toggles show them: the staged ones, else the published ones. */
  switches: SiteTeamSwitches;
  /** What visitors see now: the published switches with the coach's answer and the under-9 rule applied. */
  live: SiteTeamSwitches;
  /** What visitors will see after Publish changes: `switches` with the same two rules applied. */
  next: SiteTeamSwitches;
  /** Staged and different from live. */
  changed: boolean;
  /** Results are fixed to hidden (an under-9 group). */
  resultsLocked: boolean;
  /** The caller may change this team's switches. */
  editable: boolean;
}

export interface SiteTeamsView {
  teams: SiteTeamRowView[];
  /** Teams listed on the site once staged changes are published ("4 of 5 teams shown"). */
  shown: number;
  total: number;
  /** Teams with a staged change ("2 changes waiting"). */
  changes: number;
  /** The caller may stage and publish (website editors). */
  canEdit: boolean;
}

/** A staged change for one team: only the switches given change. */
export interface SiteTeamStageInput {
  teamId: string;
  onSite?: boolean;
  showCoach?: boolean;
  showTimetable?: boolean;
  showResults?: boolean;
}

/**
 * The switches a visitor lives with: the stored ones, results never for an under-9 group, the coach
 * only after their own yes. Pure.
 */
export function siteTeamEffective(
  stored: SiteTeamSwitches,
  o: { ageGroup: string; chosen: boolean; coachAnswer: SiteTeamCoachAnswer | null },
): SiteTeamSwitches {
  const onSite = stored.onSite && o.chosen;
  return {
    onSite,
    showCoach: onSite && stored.showCoach && o.coachAnswer === "yes",
    showTimetable: onSite && stored.showTimetable,
    showResults: onSite && stored.showResults && !underScoreAge(o.ageGroup),
  };
}

export const siteTeamsEqual = (a: SiteTeamSwitches, b: SiteTeamSwitches): boolean =>
  a.onSite === b.onSite &&
  a.showCoach === b.showCoach &&
  a.showTimetable === b.showTimetable &&
  a.showResults === b.showResults;

/** `tea_…` as the editor and the database keep it. */
export const SITE_TEAM_REF = /^tea_[A-Za-z0-9]{6,40}$/;
