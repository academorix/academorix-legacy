import type { Id } from "@academorix/domain";
import { useEvent } from "@academorix/api/react";
import { parseAbsoluteToLocal, toCalendarDate } from "@internationalized/date";
import { Navigate, useParams } from "react-router";

import { ErrorState } from "@/components/platform";

import { RowsSkeleton } from "../ui";

/*
 * /schedule/events/:eventId — the console target of the schedule notification deep links
 * (`DEEP_LINKS` in @academorix/domain). An event is shown in the calendar's day view with its
 * session drawer open, so this resolves the event's day and hands over to the calendar.
 */
export function EventLinkRoute() {
  const { eventId = "" } = useParams();
  const event = useEvent(eventId as Id<"event">);
  if (event.error) return <ErrorState error={event.error} onRetry={() => void event.refetch()} />;
  if (!event.data) return <RowsSkeleton />;
  const day = toCalendarDate(parseAbsoluteToLocal(event.data.event.startsAt)).toString();
  const query = new URLSearchParams({ view: "day", date: day, event: eventId });
  return <Navigate replace to={`/schedule/calendar?${query}`} />;
}
