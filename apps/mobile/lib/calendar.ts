import * as Calendar from "expo-calendar";
import { Platform } from "react-native";

/*
 * "Add to calendar" for one event, over expo-calendar (the SDK 57 object API). iOS asks for
 * write-only access (iOS 17+): we can add events but never read the person's calendar. The
 * event goes into the default calendar; Android picks the primary writable one. The ICS feed
 * (`calendar-subscribe`) stays the way to keep a whole season in sync.
 */

export interface CalendarEventInput {
  title: string;
  startsAt: string;
  endsAt: string;
  location?: string;
  notes?: string;
  /** IANA zone of the academy, so the event lands at the right local time when travelling. */
  timeZone?: string;
}

export type AddToCalendarResult =
  | { ok: true; eventId: string }
  | { ok: false; reason: "denied" | "no_calendar" | "failed" };

async function writableCalendar(): Promise<Calendar.ExpoCalendar | null> {
  if (Platform.OS === "ios") return Calendar.getDefaultCalendarSync();
  const calendars = await Calendar.getCalendars();
  const writable = calendars.filter((c) => c.allowsModifications);
  return writable.find((c) => c.isPrimary) ?? writable[0] ?? null;
}

export async function addEventToCalendar(input: CalendarEventInput): Promise<AddToCalendarResult> {
  try {
    const permission = await Calendar.requestCalendarPermissions(true);
    if (!permission.granted) return { ok: false, reason: "denied" };
    const calendar = await writableCalendar();
    if (!calendar) return { ok: false, reason: "no_calendar" };
    const event = await calendar.createEvent({
      title: input.title,
      startDate: new Date(input.startsAt),
      endDate: new Date(input.endsAt),
      location: input.location,
      notes: input.notes,
      timeZone: input.timeZone,
      alarms: [{ relativeOffset: -60 }],
    });
    return { ok: true, eventId: event.id };
  } catch (e) {
    if (__DEV__) console.warn("[calendar] add failed", e);
    return { ok: false, reason: "failed" };
  }
}
