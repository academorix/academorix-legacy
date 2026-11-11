import type { EventSummary } from "@academorix/api";
import {
  fromDate,
  getLocalTimeZone,
  toCalendarDateTime,
  type CalendarDateTime,
} from "@internationalized/date";

/** The shape the HeroUI Pro `Agenda` reads (`AgendaEvent`), built here so it is testable. */
export interface CoachAgendaEvent {
  id: string;
  title: string;
  start: CalendarDateTime;
  end: CalendarDateTime;
  color?: string;
  isReadOnly: boolean;
  status: "confirmed" | "unconfirmed";
}

/** A device-local wall-clock `CalendarDateTime` for an ISO instant. */
export function toLocalDateTime(iso: string, timeZone = getLocalTimeZone()): CalendarDateTime {
  return toCalendarDateTime(fromDate(new Date(iso), timeZone));
}

/**
 * Coach sessions as agenda events. The agenda never edits a session (rescheduling is the
 * console's job), so every event is read-only; a cancelled session is drawn dashed
 * (`unconfirmed`) and in the danger colour, so it is not told apart by colour alone.
 * An end that is not after the start is lifted to one hour so the card stays visible.
 */
export function toAgendaEvents(
  summaries: readonly EventSummary[],
  colors: { normal: string; cancelled: string },
  timeZone = getLocalTimeZone(),
): CoachAgendaEvent[] {
  return summaries.map(({ event, team }) => {
    const start = toLocalDateTime(event.startsAt, timeZone);
    let end = toLocalDateTime(event.endsAt, timeZone);
    if (end.compare(start) <= 0) end = start.add({ hours: 1 });
    const cancelled = event.status === "cancelled";
    return {
      id: event.id,
      title: `${event.title} · ${team.name}`,
      start,
      end,
      color: cancelled ? colors.cancelled : colors.normal,
      isReadOnly: true,
      status: cancelled ? "unconfirmed" : "confirmed",
    };
  });
}
