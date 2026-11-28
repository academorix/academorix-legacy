/**
 * The words the home hero's working board speaks (`components/land/sections/home/hero-board-client.tsx`):
 * labels for assistive technology, the names of the fields in a row's detail, its actions and the
 * example note. English text the website dictionary translates, like the board's own data
 * (`hero-board-data.ts`): the server reads both in the page's language (`boardCopy` in
 * `components/land/sections/home/hero-board.tsx`), in all 15 languages. The words the working
 * frames already have (`siteSettings.land.frames`: the note, close, details, translated with the
 * site settings) win over these, so one edit in Sanity changes both.
 */
import type { FrameWords } from "./live-frame-words";

export interface HeroBoardWords {
  /** The board's region: what it is an example of. */
  region: string;
  /** The venue segment's name. */
  venues: string;
  /** "Details: <row>", the name of a row's detail. */
  details: string;
  close: string;
  /** What an action that does nothing here answers. */
  hint: string;
  /** What approving a pickup answers (it does change the example, and sends nothing). */
  approved: string;
  /** The names of the detail's fields. */
  place: string;
  coach: string;
  started: string;
  starts: string;
  present: string;
  missing: string;
  none: string;
  item: string;
  amount: string;
  status: string;
  collector: string;
  relation: string;
  time: string;
  /** The detail's actions. */
  openRegister: string;
  sendReminder: string;
  viewReceipt: string;
  approve: string;
  resendCode: string;
}

/** The board's words in English: the dictionary's keys (read in the board's `context`). */
export const HERO_BOARD_WORDS: HeroBoardWords = {
  region: "Example of the console: the owner's home at 17:00",
  venues: "Venue",
  details: "Details",
  close: "Close",
  hint: "Example screen: nothing here is saved or sent.",
  approved: "Approved in this example only: nothing is saved or sent.",
  place: "Where",
  coach: "Coach",
  started: "Started",
  starts: "Starts",
  present: "Present",
  missing: "Missing",
  none: "None",
  item: "For",
  amount: "Amount",
  status: "Status",
  collector: "Collected by",
  relation: "Relation",
  time: "Pickup time",
  openRegister: "Open the register",
  sendReminder: "Send a reminder",
  viewReceipt: "View the receipt",
  approve: "Approve for today",
  resendCode: "Send the code again",
};

/** The page's words, with the frames' words from the site settings winning where they overlap. */
export function heroBoardWords(
  words: HeroBoardWords,
  frames?: Partial<FrameWords> | null,
): HeroBoardWords {
  const out = { ...words };
  for (const key of ["hint", "close", "details"] as const) {
    const v = frames?.[key];
    if (typeof v === "string" && v.trim()) out[key] = v;
  }
  return out;
}
