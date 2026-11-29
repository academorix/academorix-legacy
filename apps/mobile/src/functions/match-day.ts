import type { ScheduledEvent } from "@academorix/domain";

/**
 * Match-day card (spec 057 A6): shown on the home screen for a match that hasn't ended and
 * starts on the viewer's local today. Cancelled matches never qualify.
 */
export function isMatchDay(
  e: Pick<ScheduledEvent, "kind" | "status" | "startsAt" | "endsAt">,
  now: Date = new Date(),
): boolean {
  if (e.kind !== "match" || e.status === "cancelled") return false;
  const start = new Date(e.startsAt);
  return (
    new Date(e.endsAt).getTime() > now.getTime() &&
    start.getFullYear() === now.getFullYear() &&
    start.getMonth() === now.getMonth() &&
    start.getDate() === now.getDate()
  );
}
