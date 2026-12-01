import type {
  AssignmentEntity,
  AvailabilityEntity,
  ClockEventEntity,
  HandoverEntity,
  LeaveBalanceEntity,
  LeaveRequestEntity,
  ShiftEntity,
  SwapEntity,
  TaskEntity,
  TaskTemplateEntity,
  TemplateEntity,
  TemplateSlotEntity,
} from "../../../database/entities/entities";
import type {
  WorkforceTaskState,
  WorkforceTaskWire,
} from "../../../../../../platform/service-kit/contracts/workforce";
import type { PlanFindingKind, PlanSeverity } from "../functions/rules-plan";
import type { ChecklistKind, TaskTemplateKind } from "../functions/rules-task-templates";
import type { TemplateCredential } from "../functions/rules-templates";
import type {
  AssignmentStatus,
  AvailabilityKind,
  ClockKind,
  ClockMethod,
  LeaveKind,
  LeaveState,
  ShiftStatus,
  SwapKind,
  SwapState,
} from "../functions/rules.function";
import type { ClockWord } from "../functions/rules-clock.function";
import type { StaffStatusSource, StaffStatusWord } from "@academorix/domain";

/*
 * workforce's wire types: what the endpoints send, with public ids at the boundary and ISO
 * instants. One file for every area so the endpoint files share one shape per record. The
 * mappers take an entity read inside `withTenant`; no mapper reads anything else.
 *
 * Personal data on the wire: a leave `note` and `decisionNote` (the staff member's own words),
 * a clock event's `distanceM`. A coordinate is never on the wire.
 */

export interface ShiftWire {
  id: string;
  venueId: string;
  role: string;
  startsAt: string;
  endsAt: string;
  status: ShiftStatus;
  offSite: boolean;
  remoteAllowed: boolean;
  note: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  version: number;
  /** When the rota was published to the people on it; null while a draft. */
  publishedAt: string | null;
  publishedBy: string | null;
  /** The template slot this shift was generated from, and which seat of it; else null. */
  templateSlotId: string | null;
  templateSeat: number | null;
}

export interface AssignmentWire {
  id: string;
  shiftId: string;
  /** Null once the person's account was erased. */
  staffId: string | null;
  status: AssignmentStatus;
  assignedBy: string | null;
  createdAt: string;
}

/** A shift with who is on it (live assignments only). */
export interface ShiftWithAssignmentsWire extends ShiftWire {
  assignments: AssignmentWire[];
}

export interface SwapWire {
  id: string;
  shiftId: string;
  fromStaffId: string | null;
  /** The named taker; null = an open cover offer. */
  toStaffId: string | null;
  kind: SwapKind;
  offeredShiftId: string | null;
  state: SwapState;
  reason: string | null;
  respondedBy: string | null;
  respondedAt: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AvailabilityWire {
  id: string;
  staffId: string | null;
  kind: AvailabilityKind;
  /** 0 (Sunday) to 6; only for a weekly window. */
  weekday: number | null;
  /** YYYY-MM-DD; only for a date window. */
  onDate: string | null;
  fromMinute: number;
  toMinute: number;
  available: boolean;
  note: string | null;
  updatedAt: string;
}

export interface LeaveWire {
  id: string;
  staffId: string | null;
  kind: LeaveKind;
  fromDate: string;
  toDate: string;
  days: number;
  note: string | null;
  state: LeaveState;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  updatedAt: string;
}

/** An entitlement with the days used (approved requests of that year and kind) and what is left. */
export interface LeaveBalanceWire {
  staffId: string;
  year: number;
  kind: LeaveKind;
  entitledDays: number;
  usedDays: number;
  remainingDays: number;
  setBy: string | null;
  updatedAt: string | null;
}

export interface ClockEventWire {
  id: string;
  staffId: string | null;
  shiftId: string | null;
  kind: ClockKind;
  method: ClockMethod;
  at: string;
  phoneSeenAt: string | null;
  recordedOffline: boolean;
  /** Whether the phone was at the venue; null when no check was possible. Never a coordinate. */
  atVenue: boolean | null;
  distanceM: number | null;
  /** The closed words of `CLOCK_WORDS`: the stored flags plus duplicate_in, no_open_in, weak_location. */
  flags: ClockWord[];
  reason: string | null;
  enteredBy: string | null;
  /** The presence proof that backed a phone event (ACA-1975); null without one. Never a signature or anything biometric. */
  proof: ClockEventProofWire | null;
  createdAt: string;
}

/** A clock event's presence proof: the bound phone's signed yes, its device id and when the server recorded it. */
export interface ClockEventProofWire {
  proofId: string;
  deviceId: string | null;
  verified: boolean;
  at: string;
}

function clockProofWire(v: Record<string, unknown> | null | undefined): ClockEventProofWire | null {
  if (!v || typeof v.proofId !== "string" || typeof v.at !== "string") return null;
  return {
    proofId: v.proofId,
    deviceId: typeof v.deviceId === "string" ? v.deviceId : null,
    verified: v.verified === true,
    at: v.at,
  };
}

export interface TemplateSlotWire {
  id: string;
  templateId: string;
  /** 0 (Sunday) to 6, in the academy's zone. */
  weekday: number;
  /** Local minute of the day the slot starts (0..1439) and ends (1..1440). */
  startMinute: number;
  endMinute: number;
  role: string;
  requiredStaff: number;
  requiredCredential: TemplateCredential | null;
  offSite: boolean;
  remoteAllowed: boolean;
}

export interface TemplateWire {
  id: string;
  name: string;
  venueId: string;
  note: string | null;
  archivedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  version: number;
  slots: TemplateSlotWire[];
}

/** One thing the plan check found: ids, closed words and numbers only (never a name or free text). */
export interface PlanFindingWire {
  kind: PlanFindingKind;
  severity: PlanSeverity;
  staffId: string | null;
  shiftId: string | null;
  value: number | null;
  limit: number | null;
}

/*
 * Staff status (ACA-1837). A status is a WORD (a closed list), where it came from and when it clears;
 * never a place, a session, a shift or a reason. `ReachableStaffWire` is all a family or the front
 * desk is given: the person and the word.
 */

/** What is shown for one staff member now: their live word, else the one worked out for them. */
export interface ShownStatusWire {
  word: StaffStatusWord;
  source: StaffStatusSource;
  /** When it clears itself (ISO). */
  clearsAt: string;
}

/** The staff member's own view: what they set, their automatic choice and what is shown for them. */
export interface MyStatusWire {
  /** The word they set, while it is live; null when none was set or it cleared itself. */
  manual: { word: StaffStatusWord; setAt: string; clearsAt: string } | null;
  /** They chose to have a status worked out from the schedule and the clock-in. */
  autoFromSchedule: boolean;
  shown: ShownStatusWire | null;
}

/** A manager's row: one staff member (`usr_…`) with the status shown for them. */
export interface StaffStatusWire extends ShownStatusWire {
  staffId: string;
}

export interface StatusListWire {
  staff: StaffStatusWire[];
  /** The instant it was worked out at (ISO). */
  asOf: string;
  /** True when more people held a status than one read returns. */
  truncated: boolean;
}

/** All a family, the front desk or another staff member sees: who, and the word. */
export interface ReachableStaffWire {
  staffId: string;
  word: StaffStatusWord;
}

export interface ReachableWire {
  staff: ReachableStaffWire[];
  asOf: string;
  truncated: boolean;
}

const iso = (d: Date | null | undefined): string | null => d?.toISOString() ?? null;

export const shiftWire = (r: ShiftEntity): ShiftWire => ({
  id: r.id as string,
  venueId: r.venueId as string,
  role: r.role,
  startsAt: r.startsAt.toISOString(),
  endsAt: r.endsAt.toISOString(),
  status: r.status as ShiftStatus,
  offSite: r.offSite,
  remoteAllowed: r.remoteAllowed,
  note: r.note ?? null,
  createdBy: r.createdBy as string,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
  version: r.version,
  publishedAt: iso(r.publishedAt),
  publishedBy: (r.publishedBy as string | null) ?? null,
  templateSlotId: (r.templateSlotId as string | null) ?? null,
  templateSeat: r.templateSeat ?? null,
});

export const assignmentWire = (r: AssignmentEntity): AssignmentWire => ({
  id: r.id as string,
  shiftId: r.shiftId as string,
  staffId: (r.staffId as string | null) ?? null,
  status: r.status as AssignmentStatus,
  assignedBy: (r.assignedBy as string | null) ?? null,
  createdAt: r.createdAt.toISOString(),
});

export const swapWire = (r: SwapEntity): SwapWire => ({
  id: r.id as string,
  shiftId: r.shiftId as string,
  fromStaffId: (r.fromStaffId as string | null) ?? null,
  toStaffId: (r.toStaffId as string | null) ?? null,
  kind: r.kind as SwapKind,
  offeredShiftId: (r.offeredShiftId as string | null) ?? null,
  state: r.state as SwapState,
  reason: r.reason ?? null,
  respondedBy: (r.respondedBy as string | null) ?? null,
  respondedAt: iso(r.respondedAt),
  decidedBy: (r.decidedBy as string | null) ?? null,
  decidedAt: iso(r.decidedAt),
  decisionNote: r.decisionNote ?? null,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});

export const availabilityWire = (r: AvailabilityEntity): AvailabilityWire => ({
  id: r.id as string,
  staffId: (r.staffId as string | null) ?? null,
  kind: r.kind as AvailabilityKind,
  weekday: r.weekday ?? null,
  onDate: r.onDate ?? null,
  fromMinute: r.fromMinute,
  toMinute: r.toMinute,
  available: r.available,
  note: r.note ?? null,
  updatedAt: r.updatedAt.toISOString(),
});

export const leaveWire = (r: LeaveRequestEntity): LeaveWire => ({
  id: r.id as string,
  staffId: (r.staffId as string | null) ?? null,
  kind: r.kind as LeaveKind,
  fromDate: r.fromDate,
  toDate: r.toDate,
  days: r.days,
  note: r.note ?? null,
  state: r.state as LeaveState,
  decidedBy: (r.decidedBy as string | null) ?? null,
  decidedAt: iso(r.decidedAt),
  decisionNote: r.decisionNote ?? null,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});

/** `usedDays` = the approved requests' days for the staff member, year and kind (computed by the caller). */
export const leaveBalanceWire = (r: LeaveBalanceEntity, usedDays: number): LeaveBalanceWire => ({
  staffId: r.staffId as string,
  year: r.year,
  kind: r.kind as LeaveKind,
  entitledDays: r.entitledDays,
  usedDays,
  remainingDays: r.entitledDays - usedDays,
  setBy: (r.setBy as string | null) ?? null,
  updatedAt: r.updatedAt.toISOString(),
});

export const clockEventWire = (r: ClockEventEntity): ClockEventWire => ({
  id: r.id as string,
  staffId: (r.staffId as string | null) ?? null,
  shiftId: (r.shiftId as string | null) ?? null,
  kind: r.kind as ClockKind,
  method: r.method as ClockMethod,
  at: r.at.toISOString(),
  phoneSeenAt: iso(r.phoneSeenAt),
  recordedOffline: r.recordedOffline,
  atVenue: r.atVenue ?? null,
  distanceM: r.distanceM ?? null,
  flags: [...r.flags] as ClockWord[],
  reason: r.reason ?? null,
  enteredBy: (r.enteredBy as string | null) ?? null,
  proof: clockProofWire(r.proof),
  createdAt: r.createdAt.toISOString(),
});

/** A duty task as the contract shapes it (`WorkforceTaskWire`, version 1). */
export const taskWire = (r: TaskEntity): WorkforceTaskWire => ({
  id: r.id as string,
  shiftId: (r.shiftId as string | null) ?? null,
  staffId: (r.staffId as string | null) ?? null,
  title: r.title,
  dueOn: r.dueOn,
  state: r.state as WorkforceTaskState,
  doneBy: (r.doneBy as string | null) ?? null,
  doneAt: iso(r.doneAt),
  createdBy: r.createdBy as string,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});

export const templateSlotWire = (r: TemplateSlotEntity): TemplateSlotWire => ({
  id: r.id as string,
  templateId: r.templateId as string,
  weekday: r.weekday,
  startMinute: r.startMinute,
  endMinute: r.endMinute,
  role: r.role,
  requiredStaff: r.requiredStaff,
  requiredCredential: (r.requiredCredential ?? null) as TemplateCredential | null,
  offSite: r.offSite,
  remoteAllowed: r.remoteAllowed,
});

export const templateWire = (
  r: TemplateEntity,
  slots: readonly TemplateSlotEntity[],
): TemplateWire => ({
  id: r.id as string,
  name: r.name,
  venueId: r.venueId as string,
  note: r.note ?? null,
  archivedAt: iso(r.archivedAt),
  createdBy: r.createdBy as string,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
  version: r.version,
  slots: [...slots]
    .sort(
      (a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute || a.id.localeCompare(b.id),
    )
    .map(templateSlotWire),
});

/** A task template (ACA-937): the academy's own name and lines; never a person or a child. */
export interface TaskTemplateWire {
  id: string;
  name: string;
  kind: TaskTemplateKind;
  /** The venue (`res_…`); always set on an opening or closing checklist. */
  venueId: string | null;
  /** The task lines, in order (1 to 30). */
  items: string[];
  archivedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export const taskTemplateWire = (r: TaskTemplateEntity): TaskTemplateWire => ({
  id: r.id as string,
  name: r.name,
  kind: r.kind as TaskTemplateKind,
  venueId: (r.venueId as string | null) ?? null,
  items: [...r.items],
  archivedAt: iso(r.archivedAt),
  createdBy: r.createdBy as string,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
  version: r.version,
});

/** One opening or closing checklist: a template's lines on one shift, with their progress. */
export interface ChecklistWire {
  shiftId: string;
  venueId: string;
  /** The shift's role (the academy's word). */
  role: string;
  startsAt: string;
  endsAt: string;
  templateId: string;
  /** The template's name; null when it can't be read. */
  templateName: string | null;
  checklist: ChecklistKind;
  /** Live lines. */
  total: number;
  done: number;
  /** Every live line is done. */
  complete: boolean;
  /** The live lines, in template order. */
  tasks: WorkforceTaskWire[];
}

// --- shift handover (ACA-1507) ------------------------------------------------------------------

export interface HandoverChecksWire {
  keysReturned: boolean;
  pickupsDone: boolean;
  issueReported: boolean;
  equipmentBack: boolean;
}

/**
 * A shift handover as its author, its recipient (for one to the next shift: the people who take
 * over at its venue) and `workforce.view` holders read it. Names come
 * from the academy's own member list at read time (null when not found); the venue's name from
 * the schedule. The note is the author's words (never a child's health).
 */
export interface HandoverWire {
  id: string;
  shiftId: string | null;
  venueId: string | null;
  venueName: string | null;
  /** The handed-over shift's end (ISO), null once the shift is gone. */
  shiftEndsAt: string | null;
  fromStaffId: string | null;
  fromName: string | null;
  /**
   * null: for whoever runs the venue's next shift, that is everyone with a live shift at the venue
   * starting from an hour before the handed-over shift ends until 12 hours after. Also null once a
   * named recipient's account is erased; that handover never goes to the next shift (it stays with
   * its author and `workforce.view` holders).
   */
  toStaffId: string | null;
  toName: string | null;
  checks: HandoverChecksWire;
  note: string | null;
  createdAt: string;
  expiresAt: string;
  readAt: string | null;
  readBy: string | null;
  /**
   * Nobody has read it yet and the caller is its recipient, or (for one to the next shift) takes
   * over at its venue; the first of them to read it marks it read.
   */
  canMarkRead: boolean;
}

/** What the read adds to a row: names and the shift's end, all looked up by the endpoint. */
export interface HandoverLookups {
  names: ReadonlyMap<string, string>;
  venueNames: ReadonlyMap<string, string>;
  shiftEnds: ReadonlyMap<string, Date>;
  viewer: string;
  /** The handovers to the next shift that the viewer takes over (`rules-handover.ts` `takenOver`). */
  takenOver: ReadonlySet<string>;
}

export const handoverWire = (r: HandoverEntity, l: HandoverLookups): HandoverWire => {
  const from = r.fromStaffId ?? null;
  const to = r.toStaffId ?? null;
  const venue = r.venueId ?? null;
  const shift = r.shiftId ?? null;
  return {
    id: r.id,
    shiftId: shift,
    venueId: venue,
    venueName: venue ? (l.venueNames.get(venue) ?? null) : null,
    shiftEndsAt: iso(shift ? (l.shiftEnds.get(shift) ?? null) : null),
    fromStaffId: from,
    fromName: from ? (l.names.get(from) ?? null) : null,
    toStaffId: to,
    toName: to ? (l.names.get(to) ?? null) : null,
    checks: {
      keysReturned: r.keysReturned,
      pickupsDone: r.pickupsDone,
      issueReported: r.issueReported,
      equipmentBack: r.equipmentBack,
    },
    note: r.note ?? null,
    createdAt: r.createdAt.toISOString(),
    expiresAt: r.expiresAt.toISOString(),
    readAt: iso(r.readAt ?? null),
    readBy: r.readBy ?? null,
    canMarkRead: !r.readAt && (to === null ? l.takenOver.has(r.id) : to === l.viewer),
  };
};

/** The shift a staff member can hand over now, and who comes next at its venue. */
export interface HandoverDraftWire {
  shift: {
    id: string;
    venueId: string;
    venueName: string | null;
    role: string;
    startsAt: string;
    endsAt: string;
  } | null;
  /** The people on the venue's next shifts, earliest first (the first is the suggestion). */
  nextPeople: { staffId: string; name: string | null; shiftStartsAt: string }[];
  suggestedToStaffId: string | null;
  /** The longest note the server takes, in characters. */
  noteMax: number;
}
