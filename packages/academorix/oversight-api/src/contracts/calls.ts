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

/**
 * The state of a call (a state machine the server moves, never the screen):
 * `ringing` (offered to the queue, not answered) → `open` (an agent answered) → `wrapping` (the
 * agent ended the call and is writing it up; logs still link to it) → `ended`. A ringing call nobody
 * answered in time is `missed`. A call never goes back.
 */
export type CallState = "ringing" | "open" | "wrapping" | "ended" | "missed";

/** What the agent says became of a call when ending it. */
export type CallOutcome = "resolved" | "passed_on" | "no_action" | "dropped";
export const CALL_OUTCOMES: readonly CallOutcome[] = [
  "resolved",
  "passed_on",
  "no_action",
  "dropped",
];

/** An agent's availability for the queue. `busy` is the server's (an open or wrapping call). */
export type AgentAvailability = "available" | "busy" | "away" | "offline";

/**
 * The telephony provider's health as the server last saw it. The provider is a vendor behind the
 * contract (undecided): the screens and these calls are vendor-neutral.
 */
export type CallProviderStatus = "up" | "degraded" | "down";

/** One call. The caller's number is masked (`+971 50 ••• 0047`); no name exists. */
export interface CallSession {
  /** `CALL-2026-0007`. */
  callId: string;
  state: CallState;
  startedAt: IsoDateTime;
  answeredAt?: IsoDateTime;
  endedAt?: IsoDateTime;
  callerMasked: string;
  /** The queue it came in on (the office's, in the authority's own word). */
  queue: { officeId: string };
  /** The agent who answered; absent while ringing or missed. */
  agent?: OfficialRef;
  /** Seconds since it started (the server's clock), for the timer. */
  elapsedSeconds: number;
  /** While ringing: seconds before it is missed. */
  ringSecondsLeft?: number;
  /** While wrapping: seconds before the call is closed by itself. */
  wrapSecondsLeft?: number;
  outcome?: CallOutcome;
  /** What was logged on this call so far. */
  logged: { complaints: number; unlicensed: number; safety: number };
}

/** The desk: who is on it, who waits, the call in hand, and the provider. Poll with `retryAfterSeconds`. */
export interface CallDeskState {
  provider: { status: CallProviderStatus; checkedAt: IsoDateTime };
  agent: { official: OfficialRef; availability: AgentAvailability };
  /** Calls ringing in this queue now (not yet answered), oldest first. */
  queue: readonly CallSession[];
  /**
   * The queue as the server counts it, for an agent on a call (who is not offered the rows' Answer):
   * how many calls ring now, and how many seconds the oldest has rung (`null` when none does).
   * `queue` may list fewer calls than `count`; the number is the server's, never worked out from the list.
   */
  waiting: { count: number; oldestWaitSeconds: number | null };
  /** The call this agent has open or is wrapping up, or none. */
  session: CallSession | null;
  /** The agent's last finished calls, newest first (at most 5). */
  recent: readonly CallSession[];
  /** Seconds the client waits before asking again (a hint; faster while a call rings). */
  retryAfterSeconds: number;
}

/** The call that is open on the desk. Deprecated: read `session`. */
export interface CallDesk extends CallDeskState {
  /**
   * Deprecated: the old always-open call. Now the answered call's start and elapsed time, or the
   * server's own clock and 0 while there is none. Read `session` instead.
   */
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
  /**
   * The call this is logged on (`CallSession.callId`): it must be the agent's own call and `open` or
   * `wrapping`, else `failed_precondition` (`call_not_open`; `not_found` for another agent's).
   * Absent: logged outside a call, as before.
   */
  callId?: string;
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
  /** The call it was logged on, when it was. */
  callId?: string;
  academy: AcademyRef;
  relation: CallerRelation;
  callback: { masked: string } | null;
  /** Whether the academy is told (the caller agreed), and by when. */
  academyTold: { by: IsoDate } | null;
  passedTo: { officeId: string };
}

export interface LogUnlicensedInput extends Idempotent {
  /** The call it is logged on, as for `LogComplaintInput.callId`. */
  callId?: string;
  /** Where it trains and what it is called on its signs or flyers. 20 to 500 characters. */
  description: string;
  callbackNumber?: string;
}

export interface UnlicensedLogged {
  callId?: string;
  id: string;
  at: IsoDateTime;
  by: OfficialRef;
  callback: { masked: string } | null;
  /** The serious alert raised for licensing. */
  alertRaised: true;
}

export interface LogSafetyCallInput extends Idempotent {
  /** The call it is logged on, as for `LogComplaintInput.callId`. */
  callId?: string;
  /** The academy the caller named, when they did. A name or a place is never asked for. */
  academyId?: string;
  /** Transferred to the child protection line, or the official called the line themself. */
  handling: "transferred" | "self";
}

export interface SafetyCallLogged {
  callId?: string;
  id: string;
  at: IsoDateTime;
  handling: "transferred" | "self";
  by: OfficialRef;
  /** The safeguarding lead sees one more alert and one more concern. The academy is not told. */
  alertRaised: true;
  academyTold: false;
}

export interface AnswerCallInput extends Idempotent {
  callId: string;
}

export interface EndCallInput extends Idempotent {
  callId: string;
  outcome: CallOutcome;
}

export interface SetAgentAvailabilityInput extends Idempotent {
  /**
   * `available`, `away` (a short break: still on the desk) or `offline` (off the desk). `busy` is the
   * server's, never set. An agent who goes `away` or `offline` is offered no calls. While the agent is
   * on a call the desk answers `busy` whatever was set; the choice is kept for after the call.
   */
  availability: Exclude<AgentAvailability, "busy">;
}

export interface CallsApi {
  /**
   * The desk (section 4, CALLS): the agent's availability, the queue, the call in hand or none, and
   * the provider's status. A read the screen polls every `retryAfterSeconds`; it moves by the
   * server's clock (a call rings, is missed after a while, a wrap-up closes by itself).
   */
  getCallDesk(): Promise<CallDesk>;
  /**
   * Answers a ringing call. `not_found` for a call that is not in this agent's queue;
   * `failed_precondition`: `call_not_ringing` (answered by someone else, missed or ended),
   * `agent_busy` (already on a call), `provider_down`, `agent_unavailable`.
   */
  answerCall(input: AnswerCallInput): Promise<CallSession>;
  /**
   * Ends the agent's open call with an outcome (the call is `wrapping`, then `ended` by itself).
   * `failed_precondition` `call_not_open`; `invalid_argument` (`outcome`). Ending a call already
   * ended answers it unchanged.
   */
  endCall(input: EndCallInput): Promise<CallSession>;
  /** Sets whether this agent is offered calls. */
  setAgentAvailability(input: SetAgentAvailabilityInput): Promise<CallDeskState>;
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
