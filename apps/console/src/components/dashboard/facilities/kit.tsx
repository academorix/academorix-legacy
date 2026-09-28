import type { AcademorixPermission } from "@academorix/iam";
import { roleCan } from "@academorix/iam";
import {
  BOOKING_STATUS_LABEL,
  formatMinutes,
  formatMoney,
  money,
  PERSON_LINK_STATUS_LABEL,
  utcToLocal,
  zonedWallToUtc,
  type FacilityBookingStatus,
  type FacilityQuote,
  type PersonLinkStatus,
} from "@academorix/domain";
import {
  CircleCheck,
  CircleExclamation,
  CircleInfo,
  CircleXmark,
  Clock,
  Wrench,
} from "@gravity-ui/icons";

import { useConsoleSession } from "@/lib/console-session";

import { Pill } from "../commerce/kit";

/*
 * Shared bits for the Facilities (M11) and Global ID links pages: permission checks through
 * @academorix/iam, status pills, money / time formatting in the facility's own time zone.
 */

export function useIamCan(permission: AcademorixPermission): { can: boolean; reason: string } {
  const { me } = useConsoleSession();
  const can = roleCan(me?.consoleRole ?? null, permission);
  return { can, reason: can ? "" : "Your role can't do this." };
}

export const BOOKING_PILL: Record<
  FacilityBookingStatus,
  {
    tone: "default" | "accent" | "success" | "warning" | "danger";
    icon: typeof Clock;
    label: string;
  }
> = {
  held: { tone: "accent", icon: CircleInfo, label: BOOKING_STATUS_LABEL.held },
  pending_payment: { tone: "warning", icon: Clock, label: BOOKING_STATUS_LABEL.pending_payment },
  confirmed: { tone: "success", icon: CircleCheck, label: BOOKING_STATUS_LABEL.confirmed },
  cancelled: { tone: "default", icon: CircleXmark, label: BOOKING_STATUS_LABEL.cancelled },
};
export const BookingStatusPill = ({ status }: { status: FacilityBookingStatus }) => (
  <Pill {...BOOKING_PILL[status]} />
);

export const LINK_PILL: Record<
  PersonLinkStatus,
  {
    tone: "default" | "accent" | "success" | "warning" | "danger";
    icon: typeof Clock;
    label: string;
  }
> = {
  pending: { tone: "warning", icon: Clock, label: PERSON_LINK_STATUS_LABEL.pending },
  approved: { tone: "success", icon: CircleCheck, label: PERSON_LINK_STATUS_LABEL.approved },
  declined: { tone: "default", icon: CircleXmark, label: PERSON_LINK_STATUS_LABEL.declined },
  withdrawn: { tone: "default", icon: CircleInfo, label: PERSON_LINK_STATUS_LABEL.withdrawn },
  revoked: { tone: "danger", icon: CircleExclamation, label: PERSON_LINK_STATUS_LABEL.revoked },
  expired: { tone: "default", icon: Clock, label: PERSON_LINK_STATUS_LABEL.expired },
};
export const LinkStatusPill = ({ status }: { status: PersonLinkStatus }) => (
  <Pill {...LINK_PILL[status]} />
);

export const BlockPill = ({ kind }: { kind: "blackout" | "maintenance" }) => (
  <Pill
    icon={kind === "maintenance" ? Wrench : CircleExclamation}
    label={kind === "maintenance" ? "Maintenance" : "Blackout"}
    tone={kind === "maintenance" ? "warning" : "danger"}
  />
);

export const minor = (amountMinor: number, currency: string) =>
  formatMoney(money(amountMinor, currency));

export function quoteSummary(q: FacilityQuote | null): string {
  if (!q) return "—";
  return `${minor(q.totalMinor, q.currency)} · ${formatMinutes(q.minutes)}`;
}

/** "Tue 29 Sep, 17:00–18:30" in the facility's zone. */
export function formatSlot(start: string, end: string, timeZone: string): string {
  const day = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(new Date(start));
  return `${day}, ${utcToLocal(start, timeZone).slice(11)}–${utcToLocal(end, timeZone).slice(11)}`;
}

/** A `datetime-local` value (academy wall time) → ISO instant. */
export const wallToIso = (wall: string, timeZone: string) =>
  zonedWallToUtc(wall, timeZone).toISOString();
export const isoToWall = (iso: string, timeZone: string) => utcToLocal(iso, timeZone);

export const percentOf = (x: number) => `${Math.round(x * 100)}%`;
