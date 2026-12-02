/*
 * The workforce contract (ACA-1339, W1; CTO ruling 26 Nov: workforce is `services/workforce/workforce`
 * and its contracts live here, as for the other academy services). The typed interface other services
 * build to when they read the duty rota, the clock, timesheets or duty tasks. Workforce owns all four;
 * nobody else stores a copy.
 *
 *   rota       `onDuty`     (POST /internal/workforce/on-duty)   is a staff member on a shift now, at a venue?
 *                            Readers: care/safety (the on-duty coach window), the inspection handshake.
 *   clock      `onDuty` also says whether the person is clocked in (`clockedIn`): the last clock event at or
 *              before the instant is an `in`. Clock events themselves stay in workforce (`GET /workforce/clock`).
 *   timesheet  `timesheets` (POST /internal/workforce/timesheets) worked minutes per person per local day,
 *              paired from the clock. Reader: money/finance payroll (hours only: pay stays in finance, and
 *              workforce never sees a rate or an amount). Members read their own at `GET /workforce/timesheet`.
 *   tasks      the duty-task shape (a checklist item on a shift: "open the store", "set out the cones").
 *              Version 1 of the shape is fixed here; workforce stores them and serves them at `/workforce/tasks`
 *              (`api-tasks.ts`): a manager creates, changes and cancels; the person (or whoever is on the
 *              shift, when nobody is named) ticks and unticks.
 *   presence   `usePresenceProof` (POST /internal/workforce/presence/use) spends the caller's presence proof (ACA-1975):
 *              a bound phone's signed yes / no for a clock-in, clock-out or inspection visit. Reader: the inspection
 *              handshake's confirm step. The proof is the caller's own (AuthData), never named in the body.
 *
 * Tenant and caller come from the AuthData each call carries, never from these bodies. The internal calls
 * are `expose: false`: the calling service has already authorised its own reader (finance asks
 * `payroll.view`, care/safety asks for its guardian or coach). Both answer `moduleOn: false` with nothing
 * else while the academy has the workforce module off, so a reader can fall back to its own rule.
 *
 * Wire rules: public ids (`wsh_` shift, `wsa_` assignment, `wck_` clock event, `res_` venue, `usr_` staff),
 * ISO instants, YYYY-MM-DD local dates in the academy's time zone, whole minutes. No coordinate, distance,
 * note or reason ever crosses this contract: a timesheet carries flags, never the words behind them.
 * Closed word lists are explicit unions (Encore's parser refuses `(typeof LIST)[number]`).
 */

export const WORKFORCE_CONTRACT_VERSION = 1 as const;

// --- rota ------------------------------------------------------------------------------------------

/** A live assignment's state (a released one is never on the contract). */
export type WorkforceDutyStatus = "assigned" | "confirmed";

/** One shift the person is on, as the rota holds it. */
export interface WorkforceDutyWire {
  shiftId: string;
  assignmentId: string;
  /** A scheduling resource of kind `venue` (`res_…`). */
  venueId: string;
  /** The academy's own word for the duty (free text set by a manager, e.g. "Head coach"). */
  role: string;
  startsAt: string;
  endsAt: string;
  status: WorkforceDutyStatus;
  offSite: boolean;
  remoteAllowed: boolean;
}

export interface WorkforceOnDutyRequest {
  /** The contract version: 1 (WORKFORCE_CONTRACT_VERSION). */
  version: number;
  /** The staff member (`usr_…`). */
  staffId: string;
  /** The instant asked about (ISO); default now. */
  at?: string;
  /** Only shifts at this venue (`res_…`). */
  venueId?: string;
  /** Minutes before a shift starts that already count as on duty (0..240, default 0). */
  beforeMinutes?: number;
  /** Minutes after a shift ends that still count as on duty (0..240, default 0). */
  afterMinutes?: number;
}

export interface WorkforceOnDutyResponse {
  /** The contract version: 1 (WORKFORCE_CONTRACT_VERSION). */
  version: number;
  /** False while the academy has the workforce module off: nothing below is meaningful. */
  moduleOn: boolean;
  /** At least one live shift (widened by the margins) holds the instant. */
  onDuty: boolean;
  /** The person's last clock event at or before the instant is an `in`. */
  clockedIn: boolean;
  /** The shifts that hold the instant, earliest first. */
  duties: WorkforceDutyWire[];
}

// --- clock -----------------------------------------------------------------------------------------

export type WorkforceClockKind = "in" | "out";
export type WorkforceClockMethod = "own_phone" | "manager";

// --- timesheet -------------------------------------------------------------------------------------

/**
 * What a timesheet entry says about itself. From the pairing: `missing_in` (an out with no in before it),
 * `missing_out` (an in never closed), `in_progress` (an in whose shift has not ended yet), `no_clock` (an
 * assigned shift that ended with no clock event at all). From the events: `manual` (a manager entered one
 * of its events), `not_at_venue` (a phone event checked away from the venue), `no_shift` (worked outside
 * any shift), `late`, `early`, `offline`, `off_site`, `remote`. From the sums: `overtime` (worked more than
 * the shift's length).
 */
export type WorkforceTimesheetFlag =
  | "missing_in"
  | "missing_out"
  | "in_progress"
  | "no_clock"
  | "manual"
  | "not_at_venue"
  | "no_shift"
  | "late"
  | "early"
  | "offline"
  | "off_site"
  | "remote"
  | "overtime";

/** One worked stretch: an `in` paired with the next `out`, or an assigned shift with no clock. */
export interface WorkforceTimesheetEntryWire {
  /** The local date (academy time zone) of the clock-in, or of the out / the shift when there is none. */
  date: string;
  /** The shift the stretch belongs to (`wsh_…`); null for work outside any shift. */
  shiftId: string | null;
  /** The clock events paired (`wck_…`); null when that side is missing. */
  inEventId: string | null;
  outEventId: string | null;
  inAt: string | null;
  outAt: string | null;
  /** Whole minutes between `inAt` and `outAt`; 0 when either side is missing. */
  workedMinutes: number;
  /** The shift's length in whole minutes; null with no shift. */
  scheduledMinutes: number | null;
  flags: WorkforceTimesheetFlag[];
}

/** One person's timesheet for a range of local dates. */
export interface WorkforceTimesheetWire {
  staffId: string;
  /** Inclusive local dates. */
  from: string;
  to: string;
  entries: WorkforceTimesheetEntryWire[];
  /** Sum of the entries' worked minutes. */
  workedMinutes: number;
  /** Sum of the lengths of the distinct shifts the entries belong to. */
  scheduledMinutes: number;
  /** Entries that need a person to look (any flag other than late, early, offline, off_site, remote). */
  exceptions: number;
}

export interface WorkforceTimesheetsRequest {
  /** The contract version: 1 (WORKFORCE_CONTRACT_VERSION). */
  version: number;
  /** Inclusive local dates (YYYY-MM-DD), at most 62 days. */
  from: string;
  to: string;
  /** Only these staff members (`usr_…`, at most 500); all staff with entries when omitted. */
  staffIds?: string[];
}

export interface WorkforceTimesheetsResponse {
  /** The contract version: 1 (WORKFORCE_CONTRACT_VERSION). */
  version: number;
  /** False while the academy has the workforce module off: `sheets` is empty. */
  moduleOn: boolean;
  /** The academy's IANA time zone the local dates are in. */
  timeZone: string;
  sheets: WorkforceTimesheetWire[];
}

// --- tasks -----------------------------------------------------------------------------------------

export type WorkforceTaskState = "open" | "done" | "cancelled";

/**
 * A duty task: a checklist item on a shift, or for one staff member on a day. Version 1 of the shape,
 * served by workforce's `/workforce/tasks` endpoints. The title is the academy's own words
 * (1..120 characters on one line); a task never names a child.
 */
export interface WorkforceTaskWire {
  id: string;
  /** The shift it belongs to (`wsh_…`); null for a task given to a person directly. */
  shiftId: string | null;
  /** Who it is for (`usr_…`); null = whoever is on the shift. */
  staffId: string | null;
  title: string;
  /** The local date it is due (YYYY-MM-DD); with a shift, the shift's start date. */
  dueOn: string;
  state: WorkforceTaskState;
  doneBy: string | null;
  doneAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

// --- presence proof --------------------------------------------------------------------------------

/**
 * Presence proof (ACA-1975, CTO decision 26 Nov): the person who owns a bound phone held it and passed the phone's own Face ID
 * or fingerprint check at a clock-in, a clock-out or an inspector visit. The phone signs a one-time server challenge with a key
 * its secure chip releases only after that check; workforce keeps a yes / no, the device id and the time, nothing biometric.
 */
export type WorkforcePresencePurpose = "clock_in" | "clock_out" | "inspection_visit";

/** `device`: a signed challenge from the bound phone. `manual`: a manager's recorded entry (never a yes). */
export type WorkforcePresenceMethod = "device" | "manual";

/** Why a proof could not be used: not the caller's (or no such proof), already spent, for another purpose or subject, older than
 * five minutes, a device "no", or a manual entry the reader did not accept. */
export type WorkforcePresenceRefusal =
  | "not_found"
  | "used"
  | "wrong_purpose"
  | "stale"
  | "not_verified"
  | "manual_not_accepted";

/**
 * `usePresenceProof` (POST /internal/workforce/presence/use): spend the CALLER's proof (the person comes from the AuthData the
 * call carries, never from this body) for a purpose and subject. Reader: the inspection handshake's confirm step (purpose
 * `inspection_visit`, subject the handshake id). A proof is spent once; a refusal spends nothing.
 */
export interface WorkforceUsePresenceProofRequest {
  /** The contract version: 1 (WORKFORCE_CONTRACT_VERSION). */
  version: number;
  /** The proof (`wpp_…`) the person's phone made. */
  proofId: string;
  purpose: WorkforcePresencePurpose;
  /** What it proves (the inspection handshake id); must match the challenge's subject. */
  subject?: string;
  /** Whether a manager's manual entry is acceptable to this reader (default false). */
  acceptManual?: boolean;
  /**
   * What spends it (the inspection handshake id), kept with the proof as what it proved: an id of 1 to 64 letters,
   * digits, - or _. Default: the subject, else the proof id. A reader that cannot know its id when the phone asks
   * for the challenge (the handshake: the person types the inspector's code) asks with no subject and names
   * itself here.
   */
  ref?: string;
}

export interface WorkforcePresenceProofWire {
  proofId: string;
  method: WorkforcePresenceMethod;
  /** The yes / no: true only for a device proof whose signature verified. */
  verified: boolean;
  /** The bound phone (`wdv_…`) for a device proof; null for a manual entry. */
  deviceId: string | null;
  /** When the server recorded the proof (ISO). */
  at: string;
}

export interface WorkforceUsePresenceProofResponse {
  /** The contract version: 1 (WORKFORCE_CONTRACT_VERSION). */
  version: number;
  /** False while the academy has the workforce module off: nothing below is meaningful. */
  moduleOn: boolean;
  /** The proof was the caller's, fitting and fresh, and is now spent. */
  accepted: boolean;
  refusal: WorkforcePresenceRefusal | null;
  /** The spent proof; null when refused. */
  proof: WorkforcePresenceProofWire | null;
}
