import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

/*
 * The record brief (ui.md, "The Assistant's fixed places": a brief card at the top of a record's
 * overview, two or three lines and up to three suggested actions). Pure: it reads facts the record
 * already holds and says which lines and which suggestions to show, most pressing first. It never
 * reads medical or safeguarding fields, and it never makes a number up: a fact that is not known
 * gives no line. The words are message keys; the card translates them.
 */

export type BriefTone = "default" | "success" | "warning" | "danger";

export interface BriefLine {
  id: string;
  key: AcademorixMessageKey;
  params: Readonly<Record<string, string | number>>;
  tone: BriefTone;
}

/** A suggestion opens the Assistant with `promptKey` filled in; it never acts on its own. */
export interface BriefSuggestion {
  id: string;
  labelKey: AcademorixMessageKey;
  promptKey: AcademorixMessageKey;
  params: Readonly<Record<string, string | number>>;
}

export interface RecordBriefModel {
  lines: readonly BriefLine[];
  suggestions: readonly BriefSuggestion[];
}

export const BRIEF_MAX_LINES = 3;
export const BRIEF_MAX_SUGGESTIONS = 3;
/** Below this whole percent, attendance is a thing to look at. */
export const LOW_ATTENDANCE = 75;

const cap = <T>(list: readonly T[], max: number): T[] => list.slice(0, max);

const line = (
  id: string,
  key: AcademorixMessageKey,
  tone: BriefTone,
  params: Readonly<Record<string, string | number>> = {},
): BriefLine => ({ id, key, params, tone });

const suggest = (
  id: string,
  labelKey: AcademorixMessageKey,
  promptKey: AcademorixMessageKey,
  params: Readonly<Record<string, string | number>>,
): BriefSuggestion => ({ id, labelKey, promptKey, params });

// --- athlete --------------------------------------------------------------------------------

export interface AthleteBriefFacts {
  firstName: string;
  status: "active" | "suspended" | "archived";
  activeTeams: number;
  /** Worst eligibility across placements; null when not placed. */
  eligibility: "eligible" | "action_needed" | "ineligible" | null;
  /** Documents that are not valid and not archived. */
  documentsNeedingAttention: number;
  /** Whole percent 0–100, or null when no session was recorded. */
  attendanceRate: number | null;
  openTransfers: number;
}

export function athleteBrief(f: AthleteBriefFacts): RecordBriefModel {
  const lines: BriefLine[] = [];
  const name = { name: f.firstName };
  if (f.status !== "active")
    lines.push(
      line(
        "status",
        f.status === "suspended"
          ? "console.record.brief.athlete.suspended"
          : "console.record.brief.athlete.archived",
        "warning",
        name,
      ),
    );
  else if (f.activeTeams === 0)
    lines.push(line("unplaced", "console.record.brief.athlete.unplaced", "warning", name));
  if (f.eligibility === "ineligible" || f.eligibility === "action_needed")
    lines.push(
      line(
        "eligibility",
        f.eligibility === "ineligible"
          ? "console.record.brief.athlete.ineligible"
          : "console.record.brief.athlete.actionNeeded",
        f.eligibility === "ineligible" ? "danger" : "warning",
        name,
      ),
    );
  if (f.documentsNeedingAttention > 0)
    lines.push(
      line("documents", "console.record.brief.athlete.documents", "warning", {
        count: f.documentsNeedingAttention,
      }),
    );
  if (f.openTransfers > 0)
    lines.push(
      line("transfer", "console.record.brief.athlete.transfer", "default", {
        count: f.openTransfers,
      }),
    );
  if (f.attendanceRate !== null)
    lines.push(
      line(
        "attendance",
        f.attendanceRate < LOW_ATTENDANCE
          ? "console.record.brief.athlete.attendanceLow"
          : "console.record.brief.athlete.attendance",
        f.attendanceRate < LOW_ATTENDANCE ? "warning" : "success",
        { rate: f.attendanceRate },
      ),
    );
  if (lines.length === 0)
    lines.push(line("clear", "console.record.brief.athlete.clear", "success", name));

  const suggestions: BriefSuggestion[] = [
    suggest(
      "summarise",
      "console.record.brief.suggest.summarise",
      "console.athletes.profile.summarise",
      { name: f.firstName },
    ),
  ];
  if (f.documentsNeedingAttention > 0)
    suggestions.push(
      suggest(
        "documents",
        "console.record.brief.suggest.documents",
        "console.record.brief.prompt.athlete.documents",
        name,
      ),
    );
  if (f.attendanceRate !== null && f.attendanceRate < LOW_ATTENDANCE)
    suggestions.push(
      suggest(
        "attendance",
        "console.record.brief.suggest.attendance",
        "console.record.brief.prompt.athlete.attendance",
        name,
      ),
    );
  else if (f.eligibility === "ineligible" || f.eligibility === "action_needed")
    suggestions.push(
      suggest(
        "eligibility",
        "console.record.brief.suggest.eligibility",
        "console.record.brief.prompt.athlete.eligibility",
        name,
      ),
    );
  return {
    lines: cap(lines, BRIEF_MAX_LINES),
    suggestions: cap(suggestions, BRIEF_MAX_SUGGESTIONS),
  };
}

// --- team -----------------------------------------------------------------------------------

export interface TeamBriefFacts {
  name: string;
  status: "active" | "archived";
  athleteCount: number;
  capacity: number | null;
  hasHeadCoach: boolean;
  hasNextSession: boolean;
  attendanceRate: number | null;
}

export function teamBrief(f: TeamBriefFacts): RecordBriefModel {
  const lines: BriefLine[] = [];
  const name = { name: f.name };
  if (f.status === "archived")
    lines.push(line("archived", "console.record.brief.team.archived", "default", name));
  else {
    if (!f.hasHeadCoach)
      lines.push(line("coach", "console.record.brief.team.noCoach", "warning", name));
    if (f.capacity !== null && f.capacity > 0 && f.athleteCount >= f.capacity)
      lines.push(
        line("full", "console.record.brief.team.full", "warning", {
          count: f.athleteCount,
          capacity: f.capacity,
        }),
      );
    else if (f.capacity !== null && f.capacity > 0)
      lines.push(
        line("places", "console.record.brief.team.places", "default", {
          count: f.athleteCount,
          capacity: f.capacity,
        }),
      );
    if (!f.hasNextSession)
      lines.push(line("schedule", "console.record.brief.team.noSession", "warning", name));
  }
  if (f.attendanceRate !== null)
    lines.push(
      line(
        "attendance",
        f.attendanceRate < LOW_ATTENDANCE
          ? "console.record.brief.team.attendanceLow"
          : "console.record.brief.team.attendance",
        f.attendanceRate < LOW_ATTENDANCE ? "warning" : "success",
        { rate: f.attendanceRate },
      ),
    );
  if (lines.length === 0)
    lines.push(line("clear", "console.record.brief.team.clear", "success", name));

  // No suggestions: the Assistant has no team facts to answer from yet (server gap), so none are offered.
  return { lines: cap(lines, BRIEF_MAX_LINES), suggestions: [] };
}

// --- guardian -------------------------------------------------------------------------------

export interface GuardianBriefFacts {
  name: string;
  linkStatus: string;
  /** Consents the guardian has not given (photo, medical, transport). */
  consentsNotGiven: number;
  hasPhone: boolean;
  isPayer: boolean;
}

export function guardianBrief(f: GuardianBriefFacts): RecordBriefModel {
  const lines: BriefLine[] = [];
  const name = { name: f.name };
  if (f.linkStatus === "suspended")
    lines.push(line("suspended", "console.record.brief.guardian.suspended", "warning", name));
  if (f.consentsNotGiven > 0)
    lines.push(
      line("consents", "console.record.brief.guardian.consents", "default", {
        count: f.consentsNotGiven,
      }),
    );
  if (!f.hasPhone) lines.push(line("phone", "console.record.brief.guardian.noPhone", "default"));
  if (f.isPayer) lines.push(line("payer", "console.record.brief.guardian.payer", "default", name));
  if (lines.length === 0)
    lines.push(line("clear", "console.record.brief.guardian.clear", "success", name));
  // No suggestions: the Assistant has no guardian context to draft from yet (server gap).
  return { lines: cap(lines, BRIEF_MAX_LINES), suggestions: [] };
}

// --- record actions -------------------------------------------------------------------------

export type AthleteRecordActionId =
  | "edit"
  | "transfer"
  | "message"
  | "suspend"
  | "reactivate"
  | "archive";

export interface AthleteRecordActionFacts {
  can: { edit: boolean; requestTransfer: boolean; changeStatus: boolean };
  activeEnrollments: number;
  /** What the server offers: each status action and why it is blocked, or null. */
  statusActions: readonly {
    action: "suspend" | "reactivate" | "archive";
    blockedReason: string | null;
  }[];
  hasGuardian: boolean;
}

export interface AthleteRecordActionPlan {
  id: AthleteRecordActionId;
  /** Why it cannot run now, or null. A blocked action stays visible. */
  blockedReason: string | null;
}

/**
 * The record actions this person is offered, in menu order. The server's `can` and `statusActions`
 * decide; nothing here widens them.
 */
export function athleteRecordActions(f: AthleteRecordActionFacts): AthleteRecordActionPlan[] {
  const plan: AthleteRecordActionPlan[] = [];
  if (f.can.edit) plan.push({ id: "edit", blockedReason: null });
  if (f.can.requestTransfer && f.activeEnrollments > 0)
    plan.push({ id: "transfer", blockedReason: null });
  if (f.hasGuardian) plan.push({ id: "message", blockedReason: null });
  if (f.can.changeStatus)
    for (const s of f.statusActions) plan.push({ id: s.action, blockedReason: s.blockedReason });
  return plan;
}
