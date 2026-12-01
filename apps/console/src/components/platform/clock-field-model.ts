/*
 * The "HH:MM" clock strings the API stores (quiet hours, digest time, opening hours) to and from
 * the hour and minute a time field edits. Pure, so it is tested without a DOM.
 */

export interface Clock {
  hour: number;
  minute: number;
}

/** "07:30" / "7:30" → { hour: 7, minute: 30 }; anything else (empty, "25:00", "ab") → null. */
export function parseClockValue(value: string | null | undefined): Clock | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((value ?? "").trim());
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour > 23 || minute > 59) return null;
  return { hour, minute };
}

/** { hour: 7, minute: 5 } → "07:05" (24-hour, zero-padded, the stored form). */
export function formatClockValue(clock: Clock): string {
  return `${String(clock.hour).padStart(2, "0")}:${String(clock.minute).padStart(2, "0")}`;
}

/**
 * The hour cycle a time field shows (ACA-2627): 12 only when the person chose the 12-hour clock in
 * Preferences; otherwise 24 ("22:00"), English included, as every time the console displays.
 */
export function clockHourCycle(timeFormat: "locale" | "h12" | "h24"): 12 | 24 {
  return timeFormat === "h12" ? 12 : 24;
}
