import type {
  AcademyRef,
  Idempotent,
  IsoDate,
  IsoDateTime,
  LocalizedText,
  OfficialRef,
  TextRef,
} from "./common";
import type { PublicRegisterEntry } from "./register";

/*
 * CALLS domain (board CcCallCentre): the call centre official's desk. Look an academy up on the
 * public facts, log what a caller says as a complaint, log an operator the register does not know,
 * and hand a safety concern to the child protection line as a count and a time.
 *
 * - The desk shows nothing a family could not see on the public register, except the complaints
 *   already logged about the academy.
 * - **No child's name, ever.** A complaint is the caller's words about the academy; a safety call
 *   is a time and a count, with no name and no detail. The server refuses a text that looks like it
 *   holds a person's contact details.
 * - The caller's number is kept masked (`+971 50 ••• 0047`, the form is the authority's): the
 *   number as typed is never stored here.
 * - Reach and role come from the session: the `calls` section and `can.logCalls`.
 */

export type CallerRelation = "parent_or_guardian" | "athlete" | "public" | "other";
export type ComplaintTopic =
  | "fees_refunds"
  | "facilities"
  | "coaching"
  | "communication"
  | "safety"
  | "other";

export const CALLER_RELATIONS: readonly CallerRelation[] = [
  "parent_or_guardian",
  "athlete",
  "public",
  "other",
];
export const COMPLAINT_TOPICS: readonly ComplaintTopic[] = [
  "fees_refunds",
  "facilities",
  "coaching",
  "communication",
  "safety",
  "other",
];

/** The call that is open on the desk. The demo has one, started a few minutes ago. */
export interface CallDesk {
  call: { startedAt: IsoDateTime; elapsedSeconds: number };
  operator: OfficialRef;
  relations: readonly CallerRelation[];
  topics: readonly ComplaintTopic[];
  /** The authority's own numbers for an emergency, first, and the body safety calls go to. */
  emergencyNumbers: readonly { number: string; label: LocalizedText }[];
  childProtectionLine: LocalizedText;
  /** What this official has logged on this call so far. */
  logged: { complaints: number; unlicensed: number; safety: number };
  can: { log: boolean };
}

export interface CallMatch {
  academy: AcademyRef;
  slug: string;
  licenceNumber: string;
  areaId: string;
  place?: LocalizedText;
  licenceStatus: PublicRegisterEntry["licence"]["status"];
  sports: PublicRegisterEntry["sports"];
}

export interface CallLookup {
  query: string;
  /** `none`: no academy of the register, past or present, has this name or number. */
  outcome: "found" | "none";
  matches: readonly CallMatch[];
  /** When the register's facts were read. */
  readAt: IsoDateTime;
}

export interface ComplaintRow {
  /** `CMP-2026-0331`. */
  id: string;
  topic: ComplaintTopic;
  on: IsoDate;
  by: OfficialRef;
  /** What became of it. */
  status: "passed_to_licensing" | "answered_by_academy" | "logged";
  closed: boolean;
}

/** What to say to the caller, as catalogue sentences; the facts in them come from the register. */
export interface CallScript {
  say: TextRef;
  ifAsked?: TextRef;
  existingMembers?: TextRef;
}

export interface CallAcademy {
  academy: AcademyRef;
  /** The public register's entry, as a family sees it. */
  facts: PublicRegisterEntry;
  script: CallScript;
  complaints: { last12Months: number; items: readonly ComplaintRow[] };
  /** Where a complaint goes, and how soon the academy is told. */
  passTo: { officeId: string; academyToldWithinWorkingDays: number };
  readAt: IsoDateTime;
}

export interface LogComplaintInput extends Idempotent {
  academyId: string;
  relation: CallerRelation;
  topic: ComplaintTopic;
  /** 20 to 1000 characters, in the caller's words. */
  text: string;
  /** The number to call back on; kept masked. Optional. */
  callbackNumber?: string;
  /** The caller agrees the authority tells the academy, without their name. */
  academyMayBeTold: boolean;
}

export interface Complaint extends ComplaintRow {
  academy: AcademyRef;
  relation: CallerRelation;
  callback: { masked: string } | null;
  /** Whether the academy is told (the caller agreed), and by when. */
  academyTold: { by: IsoDate } | null;
  passedTo: { officeId: string };
}

export interface LogUnlicensedInput extends Idempotent {
  /** Where it trains and what it is called on its signs or flyers. 20 to 500 characters. */
  description: string;
  callbackNumber?: string;
}

export interface UnlicensedLogged {
  id: string;
  at: IsoDateTime;
  by: OfficialRef;
  callback: { masked: string } | null;
  /** The serious alert raised for licensing. */
  alertRaised: true;
}

export interface LogSafetyCallInput extends Idempotent {
  /** The academy the caller named, when they did. A name or a place is never asked for. */
  academyId?: string;
  /** Transferred to the child protection line, or the official called the line themself. */
  handling: "transferred" | "self";
}

export interface SafetyCallLogged {
  id: string;
  at: IsoDateTime;
  handling: "transferred" | "self";
  by: OfficialRef;
  /** The safeguarding lead sees one more alert and one more concern. The academy is not told. */
  alertRaised: true;
  academyTold: false;
}

export interface CallsApi {
  getCallDesk(): Promise<CallDesk>;
  /** A name or a licence number. Public facts only; `outcome: none` is an answer, not an error. */
  lookupCallAcademy(query: { query: string }): Promise<CallLookup>;
  /** One academy's public facts, the script, and the complaints already logged about it. */
  getCallAcademy(query: { academyId: string }): Promise<CallAcademy>;
  /**
   * Logs a complaint. Needs `can.logCalls`. `invalid_argument` with field details (`text`,
   * `topic`, `relation`, `callbackNumber`); `not_found` for an academy the register does not list.
   */
  logComplaint(input: LogComplaintInput): Promise<Complaint>;
  /** Logs an operator the register does not know; raises a serious alert for licensing. */
  logUnlicensedOperator(input: LogUnlicensedInput): Promise<UnlicensedLogged>;
  /** Hands a safety concern to the child protection line: a count and a time, no name, no detail. */
  logSafetyCall(input: LogSafetyCallInput): Promise<SafetyCallLogged>;
}
