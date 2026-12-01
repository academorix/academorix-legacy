import type { WorkforceShift, WorkforceTaskTemplateKind } from "@academorix/api";
import { useAdminStaff, useVenues } from "@academorix/api/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Chip } from "@heroui/react";
import { useMemo } from "react";

import { useHolds } from "@/functions/access.function";
import { useT } from "@/components/i18n/i18n";

import { academyToday, formatNumber, formatTimeRange } from "../datetime";

/*
 * Shared parts of the Workforce screens (ACA-937, R1-113): names for the user and venue ids the
 * workforce service answers with, minutes shown as hours, the kind words, and whether the person
 * may manage. The server decides every answer (venue reach, whose task a line is); `canManage`
 * only hides the buttons a person could not use, the server still refuses them.
 */

/** user id → display name, from the academy's staff list (the ids workforce answers with). */
export function useStaffNames(): ReadonlyMap<string, string> {
  const staff = useAdminStaff();
  return useMemo(
    () => new Map((staff.data ?? []).map((r) => [r.staff.userId as string, r.staff.displayName])),
    [staff.data],
  );
}

/** The academy's staff as picker options (user id, name). */
export function useStaffOptions(): {
  options: { id: string; label: string }[];
  isLoading: boolean;
} {
  const staff = useAdminStaff();
  const options = useMemo(
    () =>
      (staff.data ?? [])
        .map((r) => ({ id: r.staff.userId as string, label: r.staff.displayName }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [staff.data],
  );
  return { options, isLoading: staff.isPending };
}

/** venue id → name, and the venues as picker options. */
export function useVenueNames(): {
  names: ReadonlyMap<string, string>;
  options: { id: string; label: string }[];
  isLoading: boolean;
} {
  const venues = useVenues();
  return useMemo(() => {
    const list = venues.data?.venues ?? [];
    return {
      names: new Map(list.map((v) => [v.venueId as string, v.name])),
      options: list.map((v) => ({ id: v.venueId as string, label: v.name })),
      isLoading: venues.isPending,
    };
  }, [venues.data, venues.isPending]);
}

/** Whether the person holds `workforce.manage` at the active scope (buttons only; the server decides). */
export function useCanManageWorkforce(): boolean {
  return useHolds()("workforce.manage");
}

/** Minutes as hours with at most one decimal ("7.5 h"). */
export function useHoursText(): (minutes: number) => string {
  const t = useT();
  return (minutes: number) =>
    t("console.workforce.unit.hours", {
      value: formatNumber(minutes / 60, { maximumFractionDigits: 1 }),
    });
}

/** Today in the academy's zone (YYYY-MM-DD). */
export const today = (): string => academyToday();

/** A local date moved by whole days (YYYY-MM-DD in, YYYY-MM-DD out). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** A YYYY-MM-DD string, or null. */
export const isIsoDate = (v: string | null): v is string =>
  v !== null && /^\d{4}-\d{2}-\d{2}$/.test(v);

export const KIND_LABEL: Record<WorkforceTaskTemplateKind, AcademorixMessageKey> = {
  tasks: "console.workforce.kind.tasks",
  opening: "console.workforce.kind.opening",
  closing: "console.workforce.kind.closing",
};

/** The template kind as a tag (a kind, so a 4 px tag, never a state pill). */
export function KindTag({ kind }: { kind: WorkforceTaskTemplateKind }) {
  const t = useT();
  return (
    <Chip className="rounded-control" size="sm" variant="tertiary">
      <Chip.Label>{t(KIND_LABEL[kind])}</Chip.Label>
    </Chip>
  );
}

/** "Coach · 09:00–11:00 · Main pitch": a shift in one line. */
export function shiftLine(
  shift: Pick<WorkforceShift, "role" | "startsAt" | "endsAt" | "venueId">,
  venues: ReadonlyMap<string, string>,
): string {
  const where = venues.get(shift.venueId);
  return [shift.role, formatTimeRange(shift.startsAt, shift.endsAt), where]
    .filter(Boolean)
    .join(" · ");
}
