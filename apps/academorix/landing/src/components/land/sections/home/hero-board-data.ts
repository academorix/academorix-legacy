/**
 * The made-up data of the home hero's working board (`hero-board-client.tsx`): the owner's home at
 * 17:00 for Elite Sports Academy, per venue. "All venues" is the board as designed (LandHomeHeroC:
 * 41 of 44 in, AED 3,375.00 overdue on 11 invoices, 12 pickups by 18:30); the two venues add up to
 * it. Every name is the fictional cast; money is integer minor units (AGENTS.md rule 3), printed by
 * the landing's one money function. Nothing here is fetched, saved or sent.
 *
 * The screen speaks the page's language (owner, 29 Nov, ACA-2794: "an Arabic page is Arabic
 * throughout"): `boardCopy(locale)` gives the English board or the Arabic one, which is the same
 * board (same ids, figures and amounts) with its words, names and places in Arabic, drawn right to
 * left. Its amounts stay the code and Latin digits of the one money function (ui.md 5g.9), its
 * times Latin digits. Russian and the twelve asset languages show the English board, as before.
 * Dependency-free, so `scripts/__tests__/ar-mockups.test.mjs` reads it as it is.
 */

export type VenueId = "all" | "downtown" | "marina";

/** The sport family colour of a session's bar and meter (`.axl .p-*`, live-shots.css). */
export type SessionTone = "aquatic" | "team" | "combat" | "youth";

export interface SessionRow {
  kind: "session";
  id: string;
  name: string;
  place: string;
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
  family: string;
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
  /** The child's cast character (`/cast/char-<name>.webp`). */
  head: string;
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

/**
 * The words of the screen itself: the English console the board shows on every page, like the
 * captured screens (the words around it, labels and the detail, follow the page:
 * src/functions/marketing/hero-board-words.function.ts).
 */
export const SCREEN = {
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
  ofN: " of {n}",
  presentOf: "{present} of {expected}",
  paid: "Paid",
  waiting: "Waiting",
  approved: "Approved",
  waitingLong: "Waiting for the guardian",
  pickupName: "{child}, with {collector}",
  startsAt: "{place} · starts {time}",
  approvedToday: "{relation} · approved for today",
  noteAt: "{note} · {time}",
  running: "{academy} · {running}",
} as const;
export const ACADEMY = "Elite Sports Academy";
export const BOARD_TIME = "Thursday, 17:00";

/* ---------------------------------------------------------------------------------- the rows */

const swim: SessionRow = {
  kind: "session",
  id: "s-swim",
  name: "Squad swim",
  place: "Pool lanes 3 to 4 · Marina",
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
  place: "Court 1 · Downtown",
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
  place: "Dojo · Downtown",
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
  place: "Sports hall · Downtown",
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
  place: "Pitch 2 · Downtown",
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
  place: "Teaching pool · Marina",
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
  family: "Rahman family",
  item: "Term 1 fees",
  sub: "Term 1 fees · paid 16:52",
  amountMinor: 123_400,
  paid: true,
};
const alZaabi: InvoiceRow = {
  kind: "invoice",
  id: "i-zaabi",
  family: "Al Zaabi family",
  item: "Term 1 fees",
  sub: "12 days overdue · reminder sent",
  amountMinor: 86_000,
};
const saleh: InvoiceRow = {
  kind: "invoice",
  id: "i-saleh",
  family: "Saleh family",
  item: "Swim term, payment 1 of 3",
  sub: "Due today · plan of 3 payments",
  amountMinor: 42_000,
};
const darwish: InvoiceRow = {
  kind: "invoice",
  id: "i-darwish",
  family: "Darwish family",
  item: "Karate grading and kit",
  sub: "5 days overdue",
  amountMinor: 31_500,
};
const nasser: InvoiceRow = {
  kind: "invoice",
  id: "i-nasser",
  family: "Nasser family",
  item: "Football term fees",
  sub: "20 days overdue · 2 reminders sent",
  amountMinor: 96_500,
};
const alHashimi: InvoiceRow = {
  kind: "invoice",
  id: "i-hashimi",
  family: "Al Hashimi family",
  item: "Swim term fees",
  sub: "Swim term fees · paid 16:40",
  amountMinor: 98_000,
  paid: true,
};
const mansour: InvoiceRow = {
  kind: "invoice",
  id: "i-mansour",
  family: "Mansour family",
  item: "Squad swim term fees",
  sub: "9 days overdue · reminder sent",
  amountMinor: 51_500,
};
const ibrahim: InvoiceRow = {
  kind: "invoice",
  id: "i-ibrahim",
  family: "Ibrahim family",
  item: "Learn to swim, stage 3",
  sub: "3 days overdue",
  amountMinor: 30_000,
};

const hana: PickupRow = {
  kind: "pickup",
  id: "p-hana",
  child: "Hana",
  head: "char-hana",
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
  head: "char-lina",
  collector: "Fatima Rahman",
  relation: "Guardian",
  note: "Guardian · code sent",
  time: "18:00",
};
const zayd: PickupRow = {
  kind: "pickup",
  id: "p-zayd",
  child: "Zayd",
  head: "char-zayd",
  collector: "Ahmed Al Zaabi",
  relation: "Guardian",
  note: "Guardian · code sent",
  time: "18:00",
};
const idris: PickupRow = {
  kind: "pickup",
  id: "p-idris",
  child: "Idris",
  head: "char-idris",
  collector: "Fatima Rahman",
  relation: "Guardian",
  note: "Guardian · code sent",
  time: "18:30",
};
const maya: PickupRow = {
  kind: "pickup",
  id: "p-maya",
  child: "Maya",
  head: "char-maya",
  collector: "Khalid Saleh",
  relation: "Guardian",
  note: "Guardian · code sent",
  time: "18:15",
};
const musa: PickupRow = {
  kind: "pickup",
  id: "p-musa",
  child: "Musa",
  head: "char-musa",
  collector: "Layla Mansour",
  relation: "Guardian",
  note: "Guardian · code sent",
  time: "18:15",
};
const noura: PickupRow = {
  kind: "pickup",
  id: "p-noura",
  child: "Noura",
  head: "char-noura",
  collector: "Sara Ibrahim",
  relation: "Guardian",
  note: "Guardian · code sent",
  time: "18:30",
};

/* -------------------------------------------------------------------------------- the venues */

export const VENUES: readonly Venue[] = [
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

export const venueOf = (id: VenueId): Venue => VENUES.find((v) => v.id === id) ?? VENUES[0]!;

/* ------------------------------------------------------------------------ the board per language */

/** The words of the screen, keyed as `SCREEN`. */
export type ScreenWords = { readonly [K in keyof typeof SCREEN]: string };

/** One language's board: its words, the academy, the time line, the venues and their direction. */
export interface BoardCopy {
  screen: ScreenWords;
  academy: string;
  time: string;
  venues: readonly Venue[];
  dir: "ltr" | "rtl";
  lang: string;
  /** The locale the venue segment's arrow keys follow (React Aria). */
  keys: string;
}

/** A row's words in another language; its id, figures, times, tone and amount stay the board's. */
type SessionWords = Pick<SessionRow, "name" | "place" | "coach">;
type InvoiceWords = Pick<InvoiceRow, "family" | "item" | "sub">;
type PickupWords = Pick<PickupRow, "child" | "collector" | "relation" | "note">;
type VenueWords = Pick<Venue, "label" | "running">;
interface RowWords {
  sessions: Readonly<Record<string, SessionWords>>;
  invoices: Readonly<Record<string, InvoiceWords>>;
  pickups: Readonly<Record<string, PickupWords>>;
  venues: Readonly<Record<VenueId, VenueWords>>;
}

/**
 * The Arabic screen (Modern Standard Arabic, written first-hand, not machine translated). The counts
 * beside the big figures are worded so they read right whatever the figure ("عدد الفواتير: 7"), and
 * where a counted noun follows a figure every figure on the board is 11 to 99 (singular accusative).
 */
const AR_SCREEN: ScreenWords = {
  crumbHome: "الرئيسية",
  crumbToday: "اليوم",
  live: "مباشر",
  qIn: "من حضر",
  qOwe: "من عليه ماذا",
  qCollect: "من سيستلم مَن",
  inLine: "رياضيًا حاضرًا من أصل {n} متوقَّعًا",
  overdue: "متأخرة السداد",
  invoices: "عدد الفواتير: {n}",
  pickups: "للاستلام حتى 18:30",
  ofN: " من {n}",
  presentOf: "{present} من {expected}",
  paid: "مدفوعة",
  waiting: "بانتظار الموافقة",
  approved: "تمت الموافقة",
  waitingLong: "بانتظار موافقة ولي الأمر",
  pickupName: "{child} مع {collector}",
  startsAt: "{place} · تبدأ {time}",
  approvedToday: "{relation} · تمت الموافقة لليوم",
  noteAt: "{note} · {time}",
  running: "{academy} · {running}",
};

const AR_ROWS: RowWords = {
  sessions: {
    "s-swim": {
      name: "سباحة الفريق",
      place: "المسبح، الحارتان 3 و4 · مارينا",
      coach: "يوسف كرم",
    },
    "s-volley": {
      name: "الكرة الطائرة للفتيات تحت 12",
      place: "الملعب 1 · داون تاون",
      coach: "عمر حداد",
    },
    "s-belts": {
      name: "الأحزمة البرتقالية",
      place: "قاعة الكاراتيه · داون تاون",
      coach: "رانيا عزيز",
    },
    "s-gym": {
      name: "الجمباز، المستوى 4",
      place: "الصالة الرياضية · داون تاون",
      coach: "دانة فاروق",
    },
    "s-football": {
      name: "كرة القدم تحت 10",
      place: "الملعب العشبي 2 · داون تاون",
      coach: "سامي راشد",
    },
    "s-learn": {
      name: "تعلّم السباحة، المرحلة 3",
      place: "مسبح التعليم · مارينا",
      coach: "نادية حمدان",
    },
  },
  invoices: {
    "i-rahman": {
      family: "عائلة الرحمن",
      item: "رسوم الفصل الأول",
      sub: "رسوم الفصل الأول · دُفعت 16:52",
    },
    "i-zaabi": {
      family: "عائلة الزعابي",
      item: "رسوم الفصل الأول",
      sub: "متأخرة 12 يومًا · أُرسل تذكير",
    },
    "i-saleh": {
      family: "عائلة صالح",
      item: "فصل السباحة، الدفعة 1 من 3",
      sub: "مستحقة اليوم · خطة من 3 دفعات",
    },
    "i-darwish": {
      family: "عائلة درويش",
      item: "اختبار الحزام وزي الكاراتيه",
      sub: "متأخرة 5 أيام",
    },
    "i-nasser": {
      family: "عائلة ناصر",
      item: "رسوم فصل كرة القدم",
      sub: "متأخرة 20 يومًا · أُرسل تذكيران",
    },
    "i-hashimi": {
      family: "عائلة الهاشمي",
      item: "رسوم فصل السباحة",
      sub: "رسوم فصل السباحة · دُفعت 16:40",
    },
    "i-mansour": {
      family: "عائلة منصور",
      item: "رسوم فصل سباحة الفريق",
      sub: "متأخرة 9 أيام · أُرسل تذكير",
    },
    "i-ibrahim": { family: "عائلة إبراهيم", item: "تعلّم السباحة، المرحلة 3", sub: "متأخرة 3 أيام" },
  },
  pickups: {
    "p-hana": {
      child: "هناء",
      collector: "مريم خوري",
      relation: "الجدة",
      note: "الجدة · أول مرة",
    },
    "p-lina": {
      child: "لينا",
      collector: "فاطمة رحمن",
      relation: "ولي الأمر",
      note: "ولي الأمر · أُرسل الرمز",
    },
    "p-zayd": {
      child: "زيد",
      collector: "أحمد الزعابي",
      relation: "ولي الأمر",
      note: "ولي الأمر · أُرسل الرمز",
    },
    "p-idris": {
      child: "إدريس",
      collector: "فاطمة رحمن",
      relation: "ولي الأمر",
      note: "ولي الأمر · أُرسل الرمز",
    },
    "p-maya": {
      child: "مايا",
      collector: "خالد صالح",
      relation: "ولي الأمر",
      note: "ولي الأمر · أُرسل الرمز",
    },
    "p-musa": {
      child: "موسى",
      collector: "ليلى منصور",
      relation: "ولي الأمر",
      note: "ولي الأمر · أُرسل الرمز",
    },
    "p-noura": {
      child: "نورة",
      collector: "سارة إبراهيم",
      relation: "ولي الأمر",
      note: "ولي الأمر · أُرسل الرمز",
    },
  },
  venues: {
    all: { label: "كل المواقع", running: "4 حصص جارية" },
    downtown: { label: "مجمع داون تاون الرياضي", running: "3 حصص جارية" },
    marina: { label: "مركز مارينا للرياضات المائية", running: "حصة واحدة جارية" },
  },
};

/** The board's venues with every row's words from `words`; a row it does not name keeps English. */
function venuesIn(words: RowWords): readonly Venue[] {
  const session = (r: SessionRow): SessionRow => ({ ...r, ...words.sessions[r.id] });
  const invoice = (r: InvoiceRow): InvoiceRow => ({ ...r, ...words.invoices[r.id] });
  const pickup = (r: PickupRow): PickupRow => ({ ...r, ...words.pickups[r.id] });
  return VENUES.map((v) => ({
    ...v,
    ...words.venues[v.id],
    sessions: v.sessions.map(session),
    money: v.money.map(invoice),
    collecting: v.collecting.map(pickup),
  }));
}

const EN_BOARD: BoardCopy = {
  screen: SCREEN,
  academy: ACADEMY,
  time: BOARD_TIME,
  venues: VENUES,
  dir: "ltr",
  lang: "en",
  keys: "en-US",
};

const AR_BOARD: BoardCopy = {
  screen: AR_SCREEN,
  academy: "أكاديمية إيليت للرياضة",
  time: "الخميس، 17:00",
  venues: venuesIn(AR_ROWS),
  dir: "rtl",
  lang: "ar",
  keys: "ar-AE",
};

/** The board in the page's language ("ar" draws the Arabic board; every other locale English). */
export function boardCopy(locale: string | undefined): BoardCopy {
  return locale === "ar" ? AR_BOARD : EN_BOARD;
}

/** The meter's empty part: "7%" for 13 of 14 (the board's own rounding). */
export const meterGap = (row: SessionRow): string | undefined =>
  row.present >= row.expected
    ? undefined
    : `${Math.round((1 - row.present / row.expected) * 100)}%`;
