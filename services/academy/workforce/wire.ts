import type {
  AssignmentEntity,
  AvailabilityEntity,
  ClockEventEntity,
  LeaveBalanceEntity,
  LeaveRequestEntity,
  ShiftEntity,
  SwapEntity,
  TaskEntity,
} from "./entities";
import type { WorkforceTaskState, WorkforceTaskWire } from "../../lib/contracts/workforce";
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
} from "./rules";
import type { ClockWord } from "./rules-clock";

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
  createdAt: string;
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
