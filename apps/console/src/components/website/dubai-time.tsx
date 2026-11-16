import { SITE_DUBAI_OFFSET_HOURS } from "@academorix/domain";
import { Button, DateField, Description, Label } from "@heroui/react";
import { parseDateTime, toZoned, type CalendarDateTime } from "@internationalized/date";
import { type ReactNode } from "react";

import { formatInZone } from "@/components/dashboard/format";
import { useT } from "@/lib/i18n";

/*
 * Dates the academy types in Dubai time (UTC+4, no summer time): the announcement bar's "Show
 * from" and "Show until" (canvas EditorAnnouncementBar), an offer's days. The document keeps
 * instants in UTC (`2026-11-16T05:00:00.000Z` = Mon 16 Nov, 09:00 Dubai); the field shows and
 * takes the Dubai wall clock, whatever zone the person's device is in.
 */

export const DUBAI_ZONE = "Asia/Dubai";

/** An instant as the Dubai wall clock (the field's value), or null when it is not a date. */
export function dubaiWall(iso: string | null | undefined): CalendarDateTime | null {
  if (!iso || Number.isNaN(Date.parse(iso))) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: DUBAI_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const v = (k: string) => parts.find((p) => p.type === k)?.value ?? "00";
  try {
    return parseDateTime(`${v("year")}-${v("month")}-${v("day")}T${v("hour")}:${v("minute")}`);
  } catch {
    return null;
  }
}

/** The instant a Dubai wall-clock value stands for, as an ISO string in UTC. */
export const dubaiInstant = (wall: CalendarDateTime): string =>
  toZoned(wall, DUBAI_ZONE).toDate().toISOString();

/** "Mon 16 Nov, 09:00" in Dubai time, in the console's language. */
export const dubaiLabel = (iso: string): string =>
  formatInZone(iso, DUBAI_ZONE, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

/** "30 Nov, 23:59" in Dubai time (no weekday). */
export const dubaiShort = (iso: string): string =>
  formatInZone(iso, DUBAI_ZONE, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

/** Whole days from `now` to `iso` (rounded up; 0 when it is already past). */
export const daysUntil = (iso: string, now: number): number =>
  Math.max(0, Math.ceil((Date.parse(iso) - now) / 86_400_000));

export const DUBAI_OFFSET = `UTC+${SITE_DUBAI_OFFSET_HOURS}`;

/** A date and a time in Dubai time, with a Clear button once there is one. */
export function DubaiDateTimeField({
  label,
  value,
  onChange,
  invalid,
  help,
}: {
  label: string;
  /** An ISO instant, or null for none. */
  value: string | null | undefined;
  onChange: (iso: string | null) => void;
  invalid?: boolean;
  help?: ReactNode;
}) {
  const t = useT();
  const wall = dubaiWall(value);
  return (
    <DateField
      granularity="minute"
      hourCycle={24}
      isInvalid={invalid}
      value={wall}
      onChange={(d) => onChange(d ? dubaiInstant(d as CalendarDateTime) : null)}
    >
      <div className="flex items-baseline justify-between gap-2">
        <Label className="type-small font-medium!">{label}</Label>
        {wall ? (
          <Button
            className="-me-2 h-6 min-h-0 px-2"
            size="sm"
            variant="ghost"
            onPress={() => onChange(null)}
          >
            {t("console.website.dubai.clear")}
          </Button>
        ) : null}
      </div>
      <DateField.Group fullWidth>
        <DateField.Input>{(segment) => <DateField.Segment segment={segment} />}</DateField.Input>
      </DateField.Group>
      {help ? <Description>{help}</Description> : null}
    </DateField>
  );
}
