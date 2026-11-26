import type { ScheduledEvent } from "@academorix/domain";

/** RSVPs are open while the event is scheduled and hasn't started (the server re-checks). */
export function rsvpOpen(event: Pick<ScheduledEvent, "status" | "startsAt">): boolean {
  return event.status === "scheduled" && new Date(event.startsAt).getTime() > Date.now();
}
