/*
 * Workforce (services/academy/workforce, ACA-937, R1-113): the Operations add-on the console's
 * Workforce area reads — duty tasks, task templates, opening / closing checklists, the shifts they
 * go on, the overview numbers and hours to pay. Tenant and scope are never parameters: the server
 * takes them from the session and narrows managers by venue reach. People are user ids (`usr_…`),
 * venues scheduling resources (`res_…`). HOURS ONLY: nothing here carries a rate or an amount; pay
 * stays in finance.
 *
 * The phone side (W5, ACA-1975, ACA-2486): a staff member binds their phone (the public half of its
 * secure-chip key), asks for a one-time presence challenge, sends the signature their phone made
 * after its own Face ID / fingerprint check, and clocks in or out with the proof id. Nothing
 * biometric ever crosses: the server keeps a yes / no, the phone and the time.
 */

import type { Idempotent } from "../idempotency";

export type WorkforceTaskState = "open" | "done" | "cancelled";
export type WorkforceTaskTemplateKind = "tasks" | "opening" | "closing";
export type WorkforceChecklistKind = "opening" | "closing";
export type WorkforceShiftStatus = "open" | "assigned" | "cancelled";

export interface WorkforcePage<T> {
  items: T[];
  nextCursor: string | null;
}

/** A duty task: a checklist item on a shift, or for one staff member on a day. */
export interface WorkforceTask {
  id: string;
  /** The shift it belongs to (`wsh_…`); null for a task given to a person directly. */
  shiftId: string | null;
  /** Who it is for (`usr_…`); null = whoever is on the shift. */
  staffId: string | null;
  /** The academy's own words; never a child's name. */
  title: string;
  /** The local date it is due (YYYY-MM-DD). */
  dueOn: string;
  state: WorkforceTaskState;
  doneBy: string | null;
  doneAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

/** A named list of task lines; an opening or closing checklist names its venue. */
export interface WorkforceTaskTemplate {
  id: string;
  name: string;
  kind: WorkforceTaskTemplateKind;
  venueId: string | null;
  items: string[];
  archivedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}

/** One opening or closing checklist: a template's lines on one shift, with progress. */
export interface WorkforceChecklist {
  shiftId: string;
  venueId: string;
  role: string;
  startsAt: string;
  endsAt: string;
  templateId: string;
  templateName: string | null;
  checklist: WorkforceChecklistKind;
  total: number;
  done: number;
  complete: boolean;
  tasks: WorkforceTask[];
}

export interface WorkforceChecklistDay {
  /** The local date read (YYYY-MM-DD). */
  on: string;
  timeZone: string;
  items: WorkforceChecklist[];
}

export interface WorkforceAssignment {
  id: string;
  shiftId: string;
  staffId: string | null;
  status: "assigned" | "confirmed" | "released";
  assignedBy: string | null;
  createdAt: string;
}

/** A duty shift with who is on it (live assignments only). */
export interface WorkforceShift {
  id: string;
  venueId: string;
  /** The academy's word for the duty ("Head coach"). */
  role: string;
  startsAt: string;
  endsAt: string;
  status: WorkforceShiftStatus;
  offSite: boolean;
  remoteAllowed: boolean;
  note: string | null;
  publishedAt: string | null;
  version: number;
  assignments: WorkforceAssignment[];
}

/** The overview of a range: counts and minutes only. */
export interface WorkforceInsight {
  from: string;
  to: string;
  timeZone: string;
  shifts: {
    total: number;
    open: number;
    assigned: number;
    cancelled: number;
    plannedMinutes: number;
    /** 0..100, null with no live shift. */
    filledPercent: number | null;
  };
  tasks: {
    total: number;
    open: number;
    done: number;
    cancelled: number;
    overdue: number;
    donePercent: number | null;
  };
  checklists: { total: number; complete: number };
  hours: {
    workedMinutes: number;
    overtimeMinutes: number;
    openEntries: number;
    exceptions: number;
    late: number;
    noClock: number;
  };
  requests: { pendingLeave: number; pendingSwaps: number };
}

/** One person's hours for a pay period, in minutes. Never an amount. */
export interface WorkforceHoursLine {
  staffId: string;
  workedMinutes: number;
  scheduledMinutes: number;
  overtimeMinutes: number;
  outsideShiftMinutes: number;
  daysWorked: number;
  /** Entries still missing a side or in progress. */
  openEntries: number;
  exceptions: number;
  /** No open entry: the hours can go to payroll as they stand. */
  ready: boolean;
}

export interface WorkforceHoursToPay {
  from: string;
  to: string;
  timeZone: string;
  people: WorkforceHoursLine[];
  totals: {
    people: number;
    workedMinutes: number;
    scheduledMinutes: number;
    overtimeMinutes: number;
    outsideShiftMinutes: number;
    openEntries: number;
    exceptions: number;
    ready: number;
  };
}

// --- the bound phone, the presence proof and the clock (W5, ACA-1975, ACA-2486) --------------------

export type WorkforceDevicePlatform = "ios" | "android";
/** `requested` waits for a manager; `active` is the person's phone; the rest are closed. */
export type WorkforceDeviceStatus = "requested" | "active" | "rejected" | "revoked" | "replaced";

/**
 * A staff phone bound to its person (W5): only the PUBLIC half of the phone's secure-chip key is on
 * the server, and reads carry its 16-hex fingerprint, never the key. `canDecide` / `canRevoke` are
 * the server's answer for this caller.
 */
export interface WorkforceDevice {
  id: string;
  staffId: string;
  label: string;
  platform: WorkforceDevicePlatform;
  /** The first 16 hex characters of the SHA-256 of the public key (as sent, UTF-8). */
  fingerprint: string;
  status: WorkforceDeviceStatus;
  requestedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  /** The manager's words to the person (a rejection or revoke reason). */
  decisionNote: string | null;
  canDecide: boolean;
  canRevoke: boolean;
}

export type WorkforcePresencePurpose = "clock_in" | "clock_out" | "inspection_visit";
/** `device`: the bound phone signed after its own Face ID / fingerprint check; `manual`: a manager's entry. */
export type WorkforcePresenceMethod = "device" | "manual";

/** A one-time challenge (60 seconds) for the caller's active phone; the phone signs `text` exactly. */
export interface WorkforcePresenceChallenge {
  id: string;
  deviceId: string;
  purpose: WorkforcePresencePurpose;
  subject: string | null;
  expiresAt: string;
  text: string;
}

/** What the server keeps of a proof: a yes / no, the phone and the time. Never a signature or anything biometric. */
export interface WorkforcePresenceProof {
  id: string;
  staffId: string | null;
  method: WorkforcePresenceMethod;
  /** True only for a device proof whose signature verified. */
  verified: boolean;
  deviceId: string | null;
  purpose: WorkforcePresencePurpose;
  subject: string | null;
  at: string;
  spent: boolean;
}

export type WorkforceClockKind = "in" | "out";
export type WorkforceClockMethod = "own_phone" | "manager";
/** The closed words a clock event's `flags` hold. */
export type WorkforceClockWord =
  | "off_site"
  | "remote"
  | "offline"
  | "late"
  | "early"
  | "no_shift"
  | "no_venue_pin"
  | "manual"
  | "duplicate_in"
  | "no_open_in"
  | "weak_location";

/** One clock-in or clock-out. Never a coordinate: only at the venue yes / no and a distance. */
export interface WorkforceClockEvent {
  id: string;
  staffId: string | null;
  shiftId: string | null;
  kind: WorkforceClockKind;
  method: WorkforceClockMethod;
  at: string;
  phoneSeenAt: string | null;
  recordedOffline: boolean;
  atVenue: boolean | null;
  distanceM: number | null;
  flags: WorkforceClockWord[];
  reason: string | null;
  enteredBy: string | null;
  /** The presence proof that backed a phone event; null without one. */
  proof: { proofId: string; deviceId: string | null; verified: boolean; at: string } | null;
  createdAt: string;
}

export interface WorkforceApi {
  /** `GET /workforce/tasks` — view / manage see every task in reach; self sees its own. */
  workforceTasks(query?: {
    mine?: boolean;
    shiftId?: string;
    staffId?: string;
    from?: string;
    to?: string;
    state?: WorkforceTaskState;
    cursor?: string;
    limit?: number;
  }): Promise<WorkforcePage<WorkforceTask>>;
  /** `POST /workforce/tasks` — manage: on a shift and / or for a person. */
  createWorkforceTask(
    input: Idempotent & {
      shiftId?: string | null;
      staffId?: string | null;
      title: string;
      dueOn?: string | null;
    },
  ): Promise<WorkforceTask>;
  /** `PATCH /workforce/tasks/:id` — manage: an open task's title or person. */
  updateWorkforceTask(
    input: Idempotent & { id: string; title?: string; staffId?: string | null },
  ): Promise<WorkforceTask>;
  /** `POST /workforce/tasks/:id/done` — its person or a manager. */
  completeWorkforceTask(input: Idempotent & { id: string }): Promise<WorkforceTask>;
  /** `POST /workforce/tasks/:id/reopen` — its person or a manager. */
  reopenWorkforceTask(input: Idempotent & { id: string }): Promise<WorkforceTask>;
  /** `POST /workforce/tasks/:id/cancel` — manage. */
  cancelWorkforceTask(input: Idempotent & { id: string }): Promise<WorkforceTask>;

  /** `GET /workforce/task-templates` — view / manage. */
  workforceTaskTemplates(query?: {
    kind?: WorkforceTaskTemplateKind;
    venueId?: string;
    archived?: boolean;
    cursor?: string;
    limit?: number;
  }): Promise<WorkforcePage<WorkforceTaskTemplate>>;
  /** `POST /workforce/task-templates` — manage. */
  createWorkforceTaskTemplate(
    input: Idempotent & {
      name: string;
      kind: WorkforceTaskTemplateKind;
      venueId?: string | null;
      items: readonly string[];
    },
  ): Promise<WorkforceTaskTemplate>;
  /** `PATCH /workforce/task-templates/:id` — manage. */
  updateWorkforceTaskTemplate(
    input: Idempotent & {
      id: string;
      name?: string;
      venueId?: string | null;
      items?: readonly string[];
    },
  ): Promise<WorkforceTaskTemplate>;
  /** `POST /workforce/task-templates/:id/archive` — manage. */
  archiveWorkforceTaskTemplate(input: Idempotent & { id: string }): Promise<WorkforceTaskTemplate>;
  /** `POST /workforce/task-templates/:id/apply` — manage: one task per line on a shift. */
  applyWorkforceTaskTemplate(
    input: Idempotent & { id: string; shiftId: string },
  ): Promise<{ templateId: string; shiftId: string; tasks: WorkforceTask[] }>;

  /** `GET /workforce/checklists` — one day's opening and closing checklists. */
  workforceChecklists(query?: {
    on?: string;
    venueId?: string;
    kind?: WorkforceChecklistKind;
  }): Promise<WorkforceChecklistDay>;
  /** `GET /workforce/shifts` — view: the rota between two instants. */
  workforceShifts(query?: {
    from?: string;
    to?: string;
    venueId?: string;
    status?: WorkforceShiftStatus;
    cursor?: string;
    limit?: number;
  }): Promise<WorkforcePage<WorkforceShift>>;
  /** `GET /workforce/insight` — view / manage: the overview of a range (at most 62 days). */
  workforceInsight(query: { from: string; to: string }): Promise<WorkforceInsight>;
  /** `GET /workforce/hours-to-pay` — view / manage: minutes per person for a pay period. */
  workforceHoursToPay(query: { from: string; to: string }): Promise<WorkforceHoursToPay>;

  /**
   * `GET /workforce/devices` — phones, newest first. Without `staffId` a view / manage holder gets
   * everyone's in reach, so a screen about the caller's own phone passes the caller's own id; a
   * caller with `workforce.self` alone may pass only their own.
   */
  workforceDevices(query?: {
    status?: WorkforceDeviceStatus;
    staffId?: string;
  }): Promise<{ items: WorkforceDevice[] }>;
  /** `POST /workforce/devices` — self: ask to bind this phone (its key's public half); a manager approves it. */
  askWorkforceDevice(
    input: Idempotent & { label: string; platform: WorkforceDevicePlatform; publicKey: string },
  ): Promise<WorkforceDevice>;
  /** `POST /workforce/devices/:id/revoke` — the person their own active phone, a manager any. */
  revokeWorkforceDevice(
    input: Idempotent & { id: string; note?: string | null },
  ): Promise<WorkforceDevice>;
  /** `POST /workforce/presence/challenge` — self: a 60-second challenge for the caller's active phone. */
  requestWorkforcePresenceChallenge(
    input: Idempotent & { purpose: WorkforcePresencePurpose; subject?: string },
  ): Promise<WorkforcePresenceChallenge>;
  /** `POST /workforce/presence/proof` — self: the phone's signature over the challenge's text; a yes / no proof. */
  proveWorkforcePresence(
    input: Idempotent & { challengeId: string; signature: string },
  ): Promise<WorkforcePresenceProof>;
  /**
   * `GET /workforce/clock` — clock events, newest first. Without `staffId` a view / manage holder
   * gets everyone's in reach, so a screen about the caller's own clock passes the caller's own id; a
   * caller with `workforce.self` alone may pass only their own.
   */
  workforceClock(query?: {
    staffId?: string;
    from?: string;
    to?: string;
    exceptions?: boolean;
    cursor?: string;
    limit?: number;
  }): Promise<WorkforcePage<WorkforceClockEvent>>;
  /** `POST /workforce/clock` — self: clock in or out from the person's phone; `proofId` spends a presence proof. */
  clockWorkforce(
    input: Idempotent & {
      kind: WorkforceClockKind;
      shiftId?: string;
      phoneSeenAt?: string;
      proofId?: string;
    },
  ): Promise<WorkforceClockEvent>;
}
