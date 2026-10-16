import type { AcademorixPermission } from "@academorix/iam";
import { roleCan } from "@academorix/iam";
import {
  formatMinutes,
  formatMoney,
  money,
  utcToLocal,
  zonedWallToUtc,
  type FacilityBookingStatus,
  type FacilityKind,
  type FacilityQuote,
  type PersonLinkStatus,
} from "@academorix/domain";
import {
  CircleCheck,
  CircleExclamation,
  CircleInfo,
  CircleXmark,
  Clock,
  MapPin,
  Wrench,
} from "@gravity-ui/icons";

import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import { formatInZone } from "../datetime";
import { useT } from "@/lib/i18n";
import { useConsoleSession } from "@/lib/console-session";

import { Pill } from "../commerce/kit";

/*
 * Shared bits for the Facilities (M11) and Global ID links pages: permission checks through
 * @academorix/iam, status pills, money / time formatting in the facility's own time zone.
 */

export function useIamCan(permission: AcademorixPermission): { can: boolean; reason: string } {
  const { me } = useConsoleSession();
  const t = useT();
  const can = roleCan(me?.consoleRole ?? null, permission);
  return { can, reason: can ? "" : t("console.facilities.cantDo") };
}

export const BOOKING_PILL: Record<
  FacilityBookingStatus,
  {
    tone: "default" | "accent" | "success" | "warning" | "danger";
    icon: typeof Clock;
    label: AcademorixMessageKey;
  }
> = {
  held: { tone: "accent", icon: CircleInfo, label: "mobile.facilities.status.held" },
  pending_payment: {
    tone: "warning",
    icon: Clock,
    label: "mobile.facilities.status.pending_payment",
  },
  confirmed: { tone: "success", icon: CircleCheck, label: "mobile.facilities.status.confirmed" },
  cancelled: { tone: "default", icon: CircleXmark, label: "mobile.facilities.status.cancelled" },
};
export function BookingStatusPill({ status }: { status: FacilityBookingStatus }) {
  const t = useT();
  const { label, ...rest } = BOOKING_PILL[status];
  return <Pill {...rest} label={t(label)} />;
}

export const LINK_PILL: Record<
  PersonLinkStatus,
  {
    tone: "default" | "accent" | "success" | "warning" | "danger";
    icon: typeof Clock;
    label: AcademorixMessageKey;
  }
> = {
  pending: { tone: "warning", icon: Clock, label: "mobile.idLink.status.pending" },
  approved: { tone: "success", icon: CircleCheck, label: "mobile.idLink.status.approved" },
  declined: { tone: "default", icon: CircleXmark, label: "mobile.idLink.status.declined" },
  withdrawn: { tone: "default", icon: CircleInfo, label: "mobile.idLink.status.withdrawn" },
  revoked: { tone: "danger", icon: CircleExclamation, label: "mobile.idLink.status.revoked" },
  expired: { tone: "default", icon: Clock, label: "mobile.idLink.status.expired" },
};
export function LinkStatusPill({ status }: { status: PersonLinkStatus }) {
  const t = useT();
  const { label, ...rest } = LINK_PILL[status];
  return <Pill {...rest} label={t(label)} />;
}

export function BlockPill({ kind }: { kind: "blackout" | "maintenance" }) {
  const t = useT();
  return (
    <Pill
      icon={kind === "maintenance" ? Wrench : CircleExclamation}
      label={
        kind === "maintenance"
          ? t("console.facilities.block.maintenance")
          : t("console.facilities.block.blackout")
      }
      tone={kind === "maintenance" ? "warning" : "danger"}
    />
  );
}

export const minor = (amountMinor: number, currency: string) =>
  formatMoney(money(amountMinor, currency));

export function quoteSummary(q: FacilityQuote | null): string {
  if (!q) return "—";
  return `${minor(q.totalMinor, q.currency)} · ${formatMinutes(q.minutes)}`;
}

/** "Tue 29 Sep, 17:00–18:30" in the facility's zone. */
export function formatSlot(start: string, end: string, timeZone: string): string {
  const day = formatInZone(start, timeZone, { weekday: "short", day: "numeric", month: "short" });
  return `${day}, ${utcToLocal(start, timeZone).slice(11)}–${utcToLocal(end, timeZone).slice(11)}`;
}

/** A `datetime-local` value (academy wall time) → ISO instant. */
export const wallToIso = (wall: string, timeZone: string) =>
  zonedWallToUtc(wall, timeZone).toISOString();
export const isoToWall = (iso: string, timeZone: string) => utcToLocal(iso, timeZone);

export const percentOf = (x: number) => `${Math.round(x * 100)}%`;

/** Gravity icons for each facility kind. All use MapPin since they're location-based resources. */
export const FACILITY_ICON: Record<FacilityKind, typeof Clock> = {
  venue: MapPin,
  hall: MapPin,
  court: MapPin,
  pitch: MapPin,
  pool: MapPin,
  lane: MapPin,
};
