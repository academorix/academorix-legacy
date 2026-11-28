/**
 * The Family demo's fake data (ACA-2386): one invented child's week as his guardian's phone shows
 * it. No real person or academy. The names, the academy's own session titles and the dates are
 * English keys of the website dictionaries (`FAMILY_WORDS`), read by `copy.ts` in each language the
 * phone answers in (a date is one text on the server and in the browser, never `Intl` output that can
 * differ between them); times are the app's 24-hour clock and the amount is integer minor units,
 * printed through `formatMoney` (Latin digits).
 */

export type FamilySessionStatus = "attended" | "today" | "booked";

export interface FamilySession {
  id: string;
  /** The day as the week list writes it (the demo's week is Mon 23 to Sun 29 Nov 2026). */
  day: string;
  /** The weekday alone, for the sessions still to come ("Wed 18:00"). */
  weekday: string;
  /** 24-hour clock, as the app shows it. */
  time: string;
  title: string;
  status: FamilySessionStatus;
}

export interface FamilyFixture {
  child: string;
  guardian: string;
  sessions: readonly FamilySession[];
  goal: { reachedOn: string; title: string };
  goalsReached: number;
  invoice: {
    label: string;
    amountMinor: number;
    currency: string;
    /** The due day, long ("Thursday 26 Nov") and short ("Thu 26 Nov"). */
    dueLong: string;
    dueShort: string;
  };
}

export const FAMILY_FIXTURE: FamilyFixture = {
  child: "Zayd",
  guardian: "Mariam",
  sessions: [
    {
      id: "mon",
      day: "Mon 23 Nov",
      weekday: "Mon",
      time: "17:00",
      title: "U10 Technical",
      status: "attended",
    },
    {
      id: "wed",
      day: "Wed 25 Nov",
      weekday: "Wed",
      time: "18:00",
      title: "U10 Match play",
      status: "today",
    },
    {
      id: "sat",
      day: "Sat 28 Nov",
      weekday: "Sat",
      time: "09:30",
      title: "Friendly match",
      status: "booked",
    },
  ],
  goal: { reachedOn: "Monday", title: "20 juggles in a row" },
  goalsReached: 1,
  // AED 650.00 in fils
  invoice: {
    label: "December fees",
    amountMinor: 65000,
    currency: "AED",
    dueLong: "Thursday 26 Nov",
    dueShort: "Thu 26 Nov",
  },
};

/** Every word of this fixture the phone shows, read through each language's dictionary (`copy.ts`). */
export const FAMILY_WORDS: readonly string[] = [
  FAMILY_FIXTURE.child,
  FAMILY_FIXTURE.guardian,
  ...FAMILY_FIXTURE.sessions.flatMap((s) => [s.day, s.weekday, s.title]),
  FAMILY_FIXTURE.goal.reachedOn,
  FAMILY_FIXTURE.goal.title,
  FAMILY_FIXTURE.invoice.label,
  FAMILY_FIXTURE.invoice.dueLong,
  FAMILY_FIXTURE.invoice.dueShort,
];
