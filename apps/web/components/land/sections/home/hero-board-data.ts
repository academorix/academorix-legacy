/**
 * The made-up data of the home hero's working board (`hero-board-client.tsx`): the owner's home at
 * 17:00 for Elite Sports Academy, per venue. "All venues" is the board as designed (LandHomeHeroC:
 * 41 of 44 in, AED 3,375.00 overdue on 11 invoices, 12 pickups by 18:30); the two venues add up to
 * it. Every name is the fictional cast; money is integer minor units (AGENTS.md rule 3), printed by
 * the landing's one money function. Nothing here is fetched, saved or sent.
 *
 * Every word here is English text the website dictionary translates (ui.md 5e Frames, "Product
 * pictures speak the visitor's language"): the server reads the board in the page's language with
 * `translate` (`boardCopy` in ./hero-board), names in the script the dictionary writes them in. The
 * board's `context` gives its short words their console sense ("Live (console)" is the live status,
 * not "available"). `scripts/mockup-words.test.mjs` holds every word to every dictionary.
 */
import { HERO_BOARD_WORDS, type HeroBoardWords } from "@/lib/marketing/hero-board-words";

export type VenueId = "all" | "downtown" | "marina";

/** The sport family colour of a session's bar and meter (`.axl .p-*`, live-shots.css). */
export type SessionTone = "aquatic" | "team" | "combat" | "youth";

export interface SessionRow {
  kind: "session";
  id: string;
  name: string;
  /** Where in the venue ("Court 1"). */
  place: string;
  /** The venue's short name ("Downtown"). */
  site: string;
  tone: SessionTone;
  coach: string;
  /** "16:30": when it started, or when it starts (`next`). */
  time: string;
  present: number;
  expected: number;
  /** Not started yet: no meter, the start time instead. */
  next?: boolean;
}

export interface InvoiceRow {
  kind: "invoice";
  id: string;
  /** The household's surname; the row reads "<surname> family" and its initials are drawn from it. */
  surname: string;
  /** What the invoice is for. */
  item: string;
  /** The line under the name: "12 days overdue · reminder sent". */
  sub: string;
  amountMinor: number;
  paid?: boolean;
}

export interface PickupRow {
  kind: "pickup";
  id: string;
  child: string;
  /** The child's cast character (`/cast/char-<name>.webp`), a picture, never words. */
  src: string;
  collector: string;
  relation: string;
  /** "Guardian · code sent" or "Grandmother · first time". */
  note: string;
  time: string;
  /** Waiting for the guardian's approval (the board's highlighted row). */
  waiting?: boolean;
}

export type BoardRow = SessionRow | InvoiceRow | PickupRow;

export interface Venue {
  id: VenueId;
  label: string;
  running: string;
  inCount: number;
  expected: number;
  overdueMinor: number;
  invoices: number;
  pickups: number;
  sessions: readonly SessionRow[];
  money: readonly InvoiceRow[];
  collecting: readonly PickupRow[];
}

export const CURRENCY = "AED";

/** The words of the console screen itself (the captured board's words). */
export interface BoardScreen {
  crumbHome: string;
  crumbToday: string;
  live: string;
  qIn: string;
  qOwe: string;
  qCollect: string;
  inLine: string;
  overdue: string;
  invoices: string;
  pickups: string;
  ofN: string;
  presentOf: string;
  paid: string;
  waiting: string;
  approved: string;
  waitingLong: string;
  pickupName: string;
  startsAt: string;
  approvedToday: string;
  family: string;
}

export const SCREEN: BoardScreen = {
  crumbHome: "Home",
  crumbToday: "Today",
  live: "Live",
  qIn: "Who's in",
  qOwe: "Who owes what",
  qCollect: "Who's collecting whom",
  inLine: "athletes in, of {n} expected",
  overdue: "overdue",
  invoices: "{n} invoices",
  pickups: "pickups due by 18:30",
  ofN: "of {n}",
  presentOf: "{present} of {expected}",
  paid: "Paid",
  waiting: "Waiting",
  approved: "Approved",
  waitingLong: "Waiting for the guardian",
  pickupName: "{child}, with {collector}",
  startsAt: "{place} · starts {time}",
  approvedToday: "{relation} · approved for today",
  family: "{name} family",
};
export const ACADEMY = "Elite Sports Academy";
export const BOARD_TIME = "Thursday, 17:00";

/* ---------------------------------------------------------------------------------- the rows */

const swim: SessionRow = {
  kind: "session",
  id: "s-swim",
  name: "Squad swim",
  place: "Pool lanes 3 to 4",
  site: "Marina",
  tone: "aquatic",
  coach: "Yousef Karam",
  time: "16:30",
  present: 13,
  expected: 14,
};
const volleyball: SessionRow = {
  kind: "session",
  id: "s-volley",
  name: "U12 Girls volleyball",
  place: "Court 1",
  site: "Downtown",
  tone: "team",
  coach: "Omar Haddad",
  time: "17:00",
  present: 11,
  expected: 12,
};
const belts: SessionRow = {
  kind: "session",
  id: "s-belts",
  name: "Orange belts",
  place: "Dojo",
  site: "Downtown",
  tone: "combat",
  coach: "Rania Aziz",
  time: "16:30",
  present: 9,
  expected: 10,
};
const gym: SessionRow = {
  kind: "session",
  id: "s-gym",
  name: "Level 4 gymnastics",
  place: "Sports hall",
  site: "Downtown",
  tone: "youth",
  coach: "Dana Farouk",
  time: "16:00",
  present: 8,
  expected: 8,
};
const football: SessionRow = {
  kind: "session",
  id: "s-football",
  name: "U10 football",
  place: "Pitch 2",
  site: "Downtown",
  tone: "team",
  coach: "Sami Rashed",
  time: "17:30",
  present: 0,
  expected: 16,
  next: true,
};
const learnSwim: SessionRow = {
  kind: "session",
  id: "s-learn",
  name: "Learn to swim, stage 3",
  place: "Teaching pool",
  site: "Marina",
  tone: "aquatic",
  coach: "Nadia Hamdan",
  time: "17:30",
  present: 0,
  expected: 10,
  next: true,
};

const rahman: InvoiceRow = {
  kind: "invoice",
  id: "i-rahman",
  surname: "Rahman",
  item: "Term 1 fees",
  sub: "Term 1 fees · paid 16:52",
  amountMinor: 123_400,
  paid: true,
};
const alZaabi: InvoiceRow = {
  kind: "invoice",
  id: "i-zaabi",
  surname: "Al Zaabi",
  item: "Term 1 fees",
  sub: "12 days overdue · reminder sent",
  amountMinor: 86_000,
};
const saleh: InvoiceRow = {
  kind: "invoice",
  id: "i-saleh",
  surname: "Saleh",
  item: "Swim term, payment 1 of 3",
  sub: "Due today · plan of 3 payments",
  amountMinor: 42_000,
};
const darwish: InvoiceRow = {
  kind: "invoice",
  id: "i-darwish",
  surname: "Darwish",
  item: "Karate grading and kit",
  sub: "5 days overdue",
  amountMinor: 31_500,
};
const nasser: InvoiceRow = {
  kind: "invoice",
  id: "i-nasser",
  surname: "Nasser",
  item: "Football term fees",
  sub: "20 days overdue · 2 reminders sent",
  amountMinor: 96_500,
};
const alHashimi: InvoiceRow = {
  kind: "invoice",
  id: "i-hashimi",
  surname: "Al Hashimi",
  item: "Swim term fees",
  sub: "Swim term fees · paid 16:40",
  amountMinor: 98_000,
  paid: true,
};
const mansour: InvoiceRow = {
  kind: "invoice",
  id: "i-mansour",
  surname: "Mansour",
  item: "Squad swim term fees",
  sub: "9 days overdue · reminder sent",
  amountMinor: 51_500,
};
const ibrahim: InvoiceRow = {
  kind: "invoice",
  id: "i-ibrahim",
  surname: "Ibrahim",
  item: "Learn to swim, stage 3",
  sub: "3 days overdue",
  amountMinor: 30_000,
};

const hana: PickupRow = {
  kind: "pickup",
  id: "p-hana",
  child: "Hana",
  src: "/cast/char-hana.webp",
  collector: "Mariam Khoury",
  relation: "Grandmother",
  note: "Grandmother · first time",
  time: "18:00",
  waiting: true,
};
const lina: PickupRow = {
  kind: "pickup",
  id: "p-lina",
  child: "Lina",
  src: "/cast/char-lina.webp",
  collector: "Fatima Rahman",
  relation: "Guardian",
  note: "Guardian · code sent",
  time: "18:00",
};
const zayd: PickupRow = {
  kind: "pickup",
  id: "p-zayd",
  child: "Zayd",
  src: "/cast/char-zayd.webp",
  collector: "Ahmed Al Zaabi",
  relation: "Guardian",
  note: "Guardian · code sent",
  time: "18:00",
};
const idris: PickupRow = {
  kind: "pickup",
  id: "p-idris",
  child: "Idris",
  src: "/cast/char-idris.webp",
  collector: "Fatima Rahman",
  relation: "Guardian",
  note: "Guardian · code sent",
  time: "18:30",
};
const maya: PickupRow = {
  kind: "pickup",
  id: "p-maya",
  child: "Maya",
  src: "/cast/char-maya.webp",
  collector: "Khalid Saleh",
  relation: "Guardian",
  note: "Guardian · code sent",
  time: "18:15",
};
const musa: PickupRow = {
  kind: "pickup",
  id: "p-musa",
  child: "Musa",
  src: "/cast/char-musa.webp",
  collector: "Layla Mansour",
  relation: "Guardian",
  note: "Guardian · code sent",
  time: "18:15",
};
const noura: PickupRow = {
  kind: "pickup",
  id: "p-noura",
  child: "Noura",
  src: "/cast/char-noura.webp",
  collector: "Sara Ibrahim",
  relation: "Guardian",
  note: "Guardian · code sent",
  time: "18:30",
};

/* -------------------------------------------------------------------------------- the venues */

/** The venues, "All venues" first (never empty). */
export type Venues = readonly [Venue, ...Venue[]];

export const VENUES: Venues = [
  {
    id: "all",
    label: "All venues",
    running: "4 sessions running",
    inCount: 41,
    expected: 44,
    overdueMinor: 337_500,
    invoices: 11,
    pickups: 12,
    sessions: [swim, volleyball, belts, gym],
    money: [rahman, alZaabi, saleh, darwish],
    collecting: [hana, lina, zayd, idris],
  },
  {
    id: "downtown",
    label: "Downtown Sports Park",
    running: "3 sessions running",
    inCount: 28,
    expected: 30,
    overdueMinor: 214_000,
    invoices: 7,
    pickups: 9,
    sessions: [volleyball, belts, gym, football],
    money: [rahman, nasser, alZaabi, darwish],
    collecting: [hana, lina, zayd, idris],
  },
  {
    id: "marina",
    label: "Marina Aquatics Centre",
    running: "1 session running",
    inCount: 13,
    expected: 14,
    overdueMinor: 123_500,
    invoices: 4,
    pickups: 3,
    sessions: [swim, learnSwim],
    money: [alHashimi, mansour, saleh, ibrahim],
    collecting: [maya, musa, noura],
  },
];

export const DEFAULT_VENUE: VenueId = "all";

/** The venue with `id`; the first ("All venues") when there is none. */
export function venueOf(venues: Venues, id: VenueId): Venue {
  return venues.find((v) => v.id === id) ?? venues[0];
}

/** The meter's empty part: "7%" for 13 of 14 (the board's own rounding). */
export const meterGap = (row: SessionRow): string | undefined =>
  row.present >= row.expected
    ? undefined
    : `${Math.round((1 - row.present / row.expected) * 100)}%`;

/** The Arabic definite article, which a household's initial skips ("الزعابي" → "ز"). */
const ARTICLE = /^ال(?=\p{L}{2})/u;

/**
 * A household's initials from its surname in the page's script (a household is drawn with initials,
 * ui.md "Real people"): the first letter of up to two words, the Arabic article skipped.
 * "Al Zaabi" → "AZ", "Rahman" → "R", "الزعابي" → "ز", "Аль Заби" → "АЗ".
 */
export function initialsOf(surname: string, locale: string): string {
  const letters = surname
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => [...w.replace(ARTICLE, "")][0] ?? "");
  return letters.join("").toLocaleUpperCase(locale);
}

/* ---------------------------------------------------------------------------- the whole copy */

/** Everything the board shows in words, read in the page's language as one value (`translate`). */
export interface BoardCopy {
  /** The sense of the board's short words: "<word> (console)" is read first (`translate.ts`). */
  context: "console";
  screen: BoardScreen;
  words: HeroBoardWords;
  academy: string;
  time: string;
  venues: Venues;
}

/** The board in English: every string is a key of the website dictionary. */
export const BOARD_COPY: BoardCopy = {
  context: "console",
  screen: SCREEN,
  words: HERO_BOARD_WORDS,
  academy: ACADEMY,
  time: BOARD_TIME,
  venues: VENUES,
};
