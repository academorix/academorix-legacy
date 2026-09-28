import type {
  AttendanceStatus,
  InvoiceStatus,
  MembershipStatus,
  RsvpStatus,
} from "@academorix/domain";

import type { Tone } from "./ui/pill";

/** One place for status wording + tone, so every screen says the same thing. */
export const RSVP: Record<RsvpStatus, { label: string; tone: Tone }> = {
  pending: { label: "Awaiting reply", tone: "warning" },
  confirmed: { label: "Going", tone: "success" },
  declined: { label: "Not going", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "danger" },
};

export const ATTENDANCE: Record<AttendanceStatus, { label: string; short: string; tone: Tone }> = {
  present: { label: "Present", short: "P", tone: "success" },
  late: { label: "Late", short: "L", tone: "warning" },
  absent: { label: "Absent", short: "A", tone: "danger" },
  excused: { label: "Excused", short: "E", tone: "neutral" },
};

export const INVOICE: Record<InvoiceStatus, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "neutral" },
  issued: { label: "Due", tone: "warning" },
  partially_paid: { label: "Part paid", tone: "warning" },
  paid: { label: "Paid", tone: "success" },
  overdue: { label: "Overdue", tone: "danger" },
  void: { label: "Void", tone: "neutral" },
};

export const MEMBERSHIP: Record<MembershipStatus, { label: string; tone: Tone }> = {
  trialing: { label: "Trial", tone: "info" },
  active: { label: "Active", tone: "success" },
  past_due: { label: "Payment overdue", tone: "danger" },
  paused: { label: "Paused", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};
