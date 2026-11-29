/**
 * The Family demo's fake data (ACA-2386): one invented child's week as his guardian's phone shows
 * it. No real person or academy. The names and the academy's own session titles are data, so each
 * comes in the two languages the demo answers in; every date, time and amount is formatted by the
 * demo (Latin digits in both, `formatMoney` for money in integer minor units).
 */

/** The two languages the phone answers in, whatever the page's language. */
export type FamilyLang = "en" | "ar";
export const FAMILY_LANGS: readonly FamilyLang[] = ["en", "ar"];

type Words = Readonly<Record<FamilyLang, string>>;

export type FamilySessionStatus = "attended" | "today" | "booked";

export interface FamilySession {
  id: string;
  /** ISO date (the demo's week is Mon 23 to Sun 29 Nov 2026; "today" is Wed 25). */
  date: string;
  /** 24-hour clock, as the app shows it. */
  time: string;
  title: Words;
  status: FamilySessionStatus;
}

export interface FamilyFixture {
  child: Words;
  guardian: Words;
  sessions: readonly FamilySession[];
  goal: { reachedOn: string; title: Words };
  goalsReached: number;
  invoice: { label: Words; amountMinor: number; currency: string; due: string };
}

export const FAMILY_FIXTURE: FamilyFixture = {
  child: { en: "Zayd", ar: "زيد" },
  guardian: { en: "Mariam", ar: "مريم" },
  sessions: [
    {
      id: "mon",
      date: "2026-11-23",
      time: "17:00",
      title: { en: "U10 Technical", ar: "تدريب المهارات" },
      status: "attended",
    },
    {
      id: "wed",
      date: "2026-11-25",
      time: "18:00",
      title: { en: "U10 Match play", ar: "مباراة تدريبية" },
      status: "today",
    },
    {
      id: "sat",
      date: "2026-11-28",
      time: "09:30",
      title: { en: "Friendly match", ar: "مباراة ودية" },
      status: "booked",
    },
  ],
  goal: { reachedOn: "2026-11-23", title: { en: "20 juggles in a row", ar: "20 تنطيطة متتالية" } },
  goalsReached: 1,
  // AED 650.00 in fils
  invoice: {
    label: { en: "December fees", ar: "رسوم ديسمبر" },
    amountMinor: 65000,
    currency: "AED",
    due: "2026-11-26",
  },
};
