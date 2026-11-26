import { describe, expect, it } from "vitest";

import { dueReminder, reminderDaysFor } from "./trial-reminder-rule";

const DAY = 86_400_000;
const START = new Date("2026-12-01T09:00:00Z").getTime();
const at = (dayIndex: number) => new Date(START + dayIndex * DAY + 3_600_000); // an hour into trial day dayIndex + 1

describe("trial reminders follow the length the trial was made with", () => {
  it("a 15-day trial is reminded on days 10 and 14, as before", () => {
    expect(reminderDaysFor(15)).toEqual([10, 14]);
    const end = new Date(START + 15 * DAY);
    expect(dueReminder(end, null, at(8), 15)).toBeNull();
    expect(dueReminder(end, null, at(9), 15)).toBe(10);
    expect(dueReminder(end, 10, at(12), 15)).toBeNull();
    expect(dueReminder(end, 10, at(13), 15)).toBe(14);
    expect(dueReminder(end, null, at(13), 15)).toBe(14); // a skipped day 10 is superseded, not sent late
  });

  it("an operator moving the catalogue's length mid-trial does not shift a running trial", () => {
    // Made with 15 days; the catalogue now says 30. The row's own length (15) is what is used.
    const end = new Date(START + 15 * DAY);
    const realDay2 = at(1);
    expect(dueReminder(end, null, realDay2, 15)).toBeNull();
    // The reminder days are worked out from the stored length: asking with the catalogue's 30 would put
    // real day 2 on day 17 of a 30-day trial and reminders at 25 and 29 would be wrong for this trial.
    expect(reminderDaysFor(30)).not.toEqual(reminderDaysFor(15));
    // And real day 10 still sends the day-10 reminder with the stored length.
    expect(dueReminder(end, null, at(9), 15)).toBe(10);
  });

  it("a trial made with another length is reminded relative to its own end", () => {
    expect(reminderDaysFor(30)).toEqual([25, 29]);
    const end = new Date(START + 30 * DAY);
    expect(dueReminder(end, null, at(23), 30)).toBeNull();
    expect(dueReminder(end, null, at(24), 30)).toBe(25);
    expect(dueReminder(end, 25, at(28), 30)).toBe(29);
  });

  it("a short trial skips a reminder day that would fall before day 1", () => {
    expect(reminderDaysFor(3)).toEqual([2]);
    expect(reminderDaysFor(5)).toEqual([4]);
    expect(reminderDaysFor(1)).toEqual([]);
  });

  it("nothing is due once the trial has ended", () => {
    const end = new Date(START + 15 * DAY);
    expect(dueReminder(end, null, new Date(end.getTime() + 1), 15)).toBeNull();
  });
});
