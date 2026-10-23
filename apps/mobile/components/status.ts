import type { PrivateBookingStatus } from "@academorix/api";
import type {
  AttendanceStatus,
  InvoiceStatus,
  MembershipStatus,
  RsvpStatus,
} from "@academorix/domain";

import type { AcademorixMessageKey } from "@/lib/message";

import type { Tone } from "./ui/pill";

/**
 * One place for status wording + tone, so every screen says the same thing. Wording is a
 * catalog key (`labelKey`): render it with `t(entry.labelKey)`.
 */
export const RSVP: Record<RsvpStatus, { labelKey: AcademorixMessageKey; tone: Tone }> = {
  pending: { labelKey: "mobile.labels.rsvp.pending", tone: "warning" },
  confirmed: { labelKey: "mobile.labels.rsvp.confirmed", tone: "success" },
  declined: { labelKey: "mobile.labels.rsvp.declined", tone: "neutral" },
  cancelled: { labelKey: "mobile.labels.state.cancelled", tone: "danger" },
};

export const ATTENDANCE: Record<
  AttendanceStatus,
  { labelKey: AcademorixMessageKey; shortKey: AcademorixMessageKey; tone: Tone }
> = {
  present: {
    labelKey: "mobile.labels.attendance.present",
    shortKey: "mobile.labels.attendance.presentShort",
    tone: "success",
  },
  late: {
    labelKey: "mobile.labels.attendance.late",
    shortKey: "mobile.labels.attendance.lateShort",
    tone: "warning",
  },
  absent: {
    labelKey: "mobile.labels.attendance.absent",
    shortKey: "mobile.labels.attendance.absentShort",
    tone: "danger",
  },
  excused: {
    labelKey: "mobile.labels.attendance.excused",
    shortKey: "mobile.labels.attendance.excusedShort",
    tone: "neutral",
  },
};

export const INVOICE: Record<InvoiceStatus, { labelKey: AcademorixMessageKey; tone: Tone }> = {
  draft: { labelKey: "mobile.labels.state.draft", tone: "neutral" },
  issued: { labelKey: "mobile.labels.invoice.issued", tone: "warning" },
  partially_paid: { labelKey: "mobile.labels.invoice.partiallyPaid", tone: "warning" },
  paid: { labelKey: "mobile.labels.state.paid", tone: "success" },
  overdue: { labelKey: "mobile.labels.invoice.overdue", tone: "danger" },
  void: { labelKey: "mobile.labels.invoice.void", tone: "neutral" },
};

export const MEMBERSHIP: Record<MembershipStatus, { labelKey: AcademorixMessageKey; tone: Tone }> =
  {
    trialing: { labelKey: "mobile.labels.membership.trialing", tone: "info" },
    active: { labelKey: "mobile.labels.state.active", tone: "success" },
    past_due: { labelKey: "mobile.labels.membership.pastDue", tone: "danger" },
    paused: { labelKey: "mobile.labels.membership.paused", tone: "neutral" },
    cancelled: { labelKey: "mobile.labels.state.cancelled", tone: "neutral" },
  };

export const PRIVATE_BOOKING: Record<
  PrivateBookingStatus,
  { labelKey: AcademorixMessageKey; tone: Tone }
> = {
  requested: { labelKey: "mobile.privateSessions.status.requested", tone: "info" },
  proposed: { labelKey: "mobile.privateSessions.status.proposed", tone: "warning" },
  booked: { labelKey: "mobile.privateSessions.status.booked", tone: "success" },
  completed: { labelKey: "mobile.privateSessions.status.completed", tone: "neutral" },
  cancelled: { labelKey: "mobile.privateSessions.status.cancelled", tone: "neutral" },
  no_show: { labelKey: "mobile.privateSessions.status.noShow", tone: "warning" },
};
