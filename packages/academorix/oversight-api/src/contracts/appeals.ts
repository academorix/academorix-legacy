import type {
  AcademyRef,
  ClockTime,
  Idempotent,
  Revisioned,
  IsoDate,
  IsoDateTime,
  LicenceStatus,
  LocalizedText,
  OfficialRef,
  TextRef,
} from "./common";
import type { CaseEntry, CaseLadderStep, CaseMeasure, CasesSummary } from "./cases";

/*
 * APPEALS and the enforcement ladder (boards CcAppeal and CcEnforcementMap), part of the CASES
 * domain: the same case, the same reach, the same four eyes.
 *
 * - An appeal is against one step of a case (a warning, a fine reference or a measure). The
 *   window to file it is the profile's `appealWindowDays`, counted from the day the step was
 *   issued; a later filing is "late" and waits for the committee chair to accept or decline it.
 * - The committee is three officials who sit under the rule "nobody who issued, approved or
 *   inspected in the case". Two of three agree for a decision to stand; it is final.
 * - A decision moves the case, its timeline, the public register and the academy's own Activity
 *   the moment it stands. Nothing is edited: it is an entry after the others.
 * - A fine is contested in the government's fines system, never in an appeal here.
 * - The academy files from its portal or console; the demo's `fileAppeal` stands in for that.
 * - A child is never named: the grounds, the documents and the reasons are about the academy.
 */

export type AppealStatus =
  /** Filed after the window: waiting for the committee chair to accept or decline it. */
  | "late_waiting"
  /** On time, or accepted late: the committee is formed and the hearing is set. */
  | "in_progress"
  /** One member recorded a decision; the others confirm (two of three are enough). */
  | "decision_proposed"
  | "decided"
  /** A late appeal the chair declined: the step stands. */
  | "declined_late";

export type AppealOutcome = "uphold" | "vary" | "set_aside";

/** The step of a case an appeal is against. */
export type AppealAgainst = Extract<CaseLadderStep, "warning" | "measure">;

export type AppealDocumentKind =
  | "appeal_grounds"
  | "credential_renewal"
  | "coach_checks"
  | "session_counts";

export interface AppealDocument {
  kind: AppealDocumentKind;
  pages?: number;
  /** The last four characters of a credential's reference. */
  maskedReference?: string;
  /** The uploaded file of a document filed with `documentFileIds`; open it with `createDownload`. */
  fileId?: string;
  fileName?: string;
  on: IsoDate;
  /** Who verified it and when, or what it holds, in the catalogue's words. */
  note?: TextRef;
}

export interface AppealMember {
  official: OfficialRef;
  seat: "chair" | "member";
  /** What the member is outside the committee (their role), as the catalogue's key. */
  roleKey: "safeguarding_lead" | "inspector" | "analyst";
  /** Their office, for an inspector. */
  officeId?: string;
}

/** A member's confirmation of the recorded decision. */
export interface AppealConfirmation {
  official: OfficialRef;
  status: "confirmed" | "waiting";
  at?: IsoDateTime;
  /** How the member confirmed: the profile's sign-in, or a passkey. */
  method?: "passkey" | "sign_in";
}

export interface AppealDecision {
  outcome: AppealOutcome;
  /** For `vary`: the new end date of the measure. Never later than the one appealed. */
  newEnd?: IsoDate;
  /** What the academy reads word for word. Never a child's name. */
  reasons: string;
  recordedBy: OfficialRef;
  recordedAt: IsoDateTime;
  confirmations: readonly AppealConfirmation[];
  /** How many of the committee must agree. */
  needed: number;
  of: number;
  /** Once decided: when, and the decision's own reference. */
  decidedAt?: IsoDateTime;
  reference?: string;
}

export interface AppealHearing {
  date: IsoDate;
  time: ClockTime;
  /** The end, known once the hearing is held. */
  until?: ClockTime;
  place: LocalizedText;
  held: boolean;
  /** Whether the academy's owner attended, said once the hearing is held. */
  academyAttended?: boolean;
}

/** What the public register shows for the academy (level A): never the fine, notice or score. */
export interface AppealRegisterLine {
  licenceStatus: LicenceStatus;
  measure?: CaseMeasure;
  appealInProgress: boolean;
}

export interface AppealView {
  /** Changes on every write to the appeal. Send it back with `scheduleAppealHearing`. */
  revision: string;
  /** `AP-2026-004`: the appeal's own reference. */
  id: string;
  caseId: string;
  caseTitleKey: string;
  academy: AcademyRef;
  licenceNumber: string;
  officeId: string;
  status: AppealStatus;
  filed: { on: IsoDate; at: ClockTime; by: "academy_owner" };
  /** The step appealed, the day it was issued and what it was. */
  against: {
    step: AppealAgainst;
    issuedOn: IsoDate;
    entry: CaseEntry;
    measure?: CaseMeasure;
    /** The authority's law the step rests on, in its own words. */
    legal: { pack: LocalizedText; packVersion: string; article: LocalizedText };
    /** On the register since, when the measure is shown. */
    onRegisterSince?: IsoDateTime;
  };
  window: {
    /** From the profile: days, and the day the window ended or ends. */
    days: number;
    endsOn: IsoDate;
    onTime: boolean;
    /** Days after the window it was filed. 0 when on time. */
    daysLate: number;
  };
  /** The academy's grounds: a typed text, or a sample sentence of the catalogue. */
  grounds: { text?: string; ref?: TextRef };
  documents: readonly AppealDocument[];
  /** Named from the filing: while a late appeal waits, it is who would hear it. */
  committee: {
    members: readonly AppealMember[];
    /** Officials the rule keeps out, with why. */
    left: readonly { official: OfficialRef; why: "issued" | "approved" | "inspected" }[];
  };
  hearing: AppealHearing | null;
  /** The day the committee must decide by, from the filing. */
  decisionDue: IsoDate;
  lateRuling: {
    by: OfficialRef;
    at: IsoDateTime;
    outcome: "accepted" | "declined";
    /** What the academy reads. */
    reason: string;
  } | null;
  decision: AppealDecision | null;
  /** The fine reference of the case, when it is not part of this appeal. */
  fineNotPart?: { reference: string };
  /** The register as it stands, and what it shows after the decision (when one stands). */
  register: { now: AppealRegisterLine; afterDecision?: AppealRegisterLine };
  can: {
    /** The chair may accept or decline a late appeal. */
    decideLate: boolean;
    /** A member may record the decision (hearing set, nothing recorded yet). */
    recordDecision: boolean;
    /** A member who has not confirmed may confirm. */
    confirm: boolean;
    /** The chair may set or move the hearing. */
    scheduleHearing: boolean;
  };
}

export interface AppealEffectQuery {
  caseId: string;
  outcome: AppealOutcome;
  /** For `vary`. */
  newEnd?: IsoDate;
}

/** What a decision would change, shown before it is recorded (and never applied by asking). */
export interface AppealEffect {
  outcome: AppealOutcome;
  register: { before: AppealRegisterLine; after: AppealRegisterLine };
  /** The day a shown measure leaves the register by itself, when it does. */
  measureEndsOn?: IsoDate;
  /** The measure may not be made longer: the latest end the committee may set. */
  latestEnd?: IsoDate;
  /** Field errors for the date, empty when it is fine. */
  problems: readonly { field: "newEnd"; reason: "required" | "not_shorter" | "not_future" }[];
}

export interface FileAppealInput extends Idempotent {
  caseId: string;
  /** 20 to 1000 characters. The academy's own words; never a child's name. */
  grounds: string;
  /**
   * How many documents came with it (0 to 5). Deprecated: send `documentFileIds`, and the count is
   * the number of files. When both are sent they must agree.
   */
  documents?: number;
  /**
   * The uploaded files (purpose `appeal_document`, at most 5, each `clean`): the documents of the
   * appeal, kept as files. `invalid_argument` (`documentFileIds`) for a count that disagrees with
   * `documents`, `not_found` for a file that is not the caller's.
   */
  documentFileIds?: readonly string[];
}

export interface ScheduleHearingInput extends Idempotent, Revisioned {
  caseId: string;
  date: IsoDate;
  time: ClockTime;
}

export interface DecideLateAppealInput extends Idempotent {
  caseId: string;
  outcome: "accepted" | "declined";
  /** 20 to 500 characters. The academy reads it word for word. */
  reason: string;
}

export interface ProposeAppealDecisionInput extends Idempotent {
  caseId: string;
  outcome: AppealOutcome;
  newEnd?: IsoDate;
  /** 20 to 700 characters. */
  reasons: string;
}

export interface ConfirmAppealDecisionInput extends Idempotent {
  caseId: string;
  method: "passkey" | "sign_in";
}

/** The rows of the ladder: one per step the authority's pack knows. */
export type LadderRowKey =
  | "opened"
  | "notice"
  | "warning"
  | "fine_reference"
  | "pause"
  | "suspension"
  | "revoke"
  | "ban"
  | "appeal"
  | "closed";

export interface LadderRow {
  key: LadderRowKey;
  /** The days a notice may give, a corrective period, an appeal window: whichever the row has. */
  windowDays?: number;
  /** A range, for a notice's reply time. */
  windowRange?: readonly [number, number];
  /** Corrective periods the case may choose. */
  correctiveDays?: readonly number[];
  /** The longest a measure runs, in months. */
  maxMonths?: number;
  /** Days within which the academy may appeal this step. */
  appealDays?: number;
  /** A second official with the approver role is needed. */
  second: "never" | "required" | "set_by_authority" | "only_if_ends_early";
}

export interface LadderExample {
  caseId: string;
  academy: AcademyRef;
  licenceNumber: string;
  measure: CaseMeasure;
  issued: { by: OfficialRef; at: IsoDateTime };
  approved: { by: OfficialRef; at: IsoDateTime };
  /** When the measure went on the public register, before the appeal window ended. */
  onRegisterAt: IsoDateTime;
  appealWindowEndsOn: IsoDate;
  appealInProgress: boolean;
  decisionDue?: IsoDate;
}

export interface EnforcementLadder {
  pack: LocalizedText;
  packVersion: string;
  articles: { measures: LocalizedText; appeals: LocalizedText };
  rows: readonly LadderRow[];
  settings: {
    appealWindowDays: { warning: number; fine: number; measure: number };
    appealDecisionDays: number;
    measureMaxMonths: { pause: number; suspension: number; ban: number };
    fineSchedule: {
      currency: string;
      minMinor: number;
      maxMinor: number;
      repeatMultiplier: number;
      repeatWithinMonths: number;
      capMinor: number;
    } | null;
    /** The steps that need a second approver here. */
    secondApproverFor: readonly CaseLadderStep[];
  };
  /** A measure for safety that went on the register before its window ended, when one exists. */
  example: LadderExample | null;
  /** Cases now, by step: the same counts as the overview and the wall. */
  summary: CasesSummary;
}

export interface AppealsApi {
  /**
   * The appeal of a case: grounds, documents, committee, hearing and decision. `not_found` for a
   * case outside reach, for a role without the cases section, and for a case with no appeal.
   */
  getAppeal(query: { caseId: string }): Promise<AppealView>;
  /** What a decision would change, before it is recorded. Reads only. */
  getAppealEffect(query: AppealEffectQuery): Promise<AppealEffect>;
  /**
   * Records an appeal the academy sent (the demo's stand-in for its portal). Needs
   * `can.issueCaseSteps`. `failed_precondition`: `case_closed`, `appeal_exists`,
   * `step_not_appealable`. `invalid_argument` for the grounds.
   */
  fileAppeal(input: FileAppealInput): Promise<AppealView>;
  /** The committee chair sets or moves the hearing. `permission_denied` for anyone else. */
  scheduleAppealHearing(input: ScheduleHearingInput): Promise<AppealView>;
  /** The committee chair accepts or declines a late appeal, with a reason the academy reads. */
  decideLateAppeal(input: DecideLateAppealInput): Promise<AppealView>;
  /**
   * A committee member records the decision (uphold, vary or set aside). It stands when two of
   * three agree: the recorder's agreement counts. `failed_precondition`: `not_in_progress`,
   * `already_recorded`.
   */
  proposeAppealDecision(input: ProposeAppealDecisionInput): Promise<AppealView>;
  /** Another member confirms the recorded decision; the second agreement makes it final. */
  confirmAppealDecision(input: ConfirmAppealDecisionInput): Promise<AppealView>;
  /** The authority's ladder, its windows and limits, and a live example. */
  getEnforcementLadder(): Promise<EnforcementLadder>;
}
