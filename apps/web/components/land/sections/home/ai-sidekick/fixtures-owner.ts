/**
 * The owner demo's fake data (ACA-2386): an invented academy, invented families and invented
 * figures, so the scripted sidekick has a console to read. Nothing here is a real academy or person.
 * Money is integer minor units (AED, two decimals) and is printed only through `formatPrice` /
 * `formatAmount` (lib/marketing/prices/money.ts). Names carry an Arabic spelling for `/ar`.
 */

/** Every amount in this demo is in this currency. */
export const OWNER_CURRENCY = "AED";

/** A name written in both scripts the section is drawn in. */
export interface Named {
  en: string;
  ar: string;
}

/** The invented academy on the console's top bar, and the owner's initials. */
export const OWNER_ACADEMY: Named = { en: "Desert Falcons Academy", ar: "أكاديمية صقور الصحراء" };
export const OWNER_INITIALS = "MK";

/** The month's figures on the Money page (minor units). */
export const OWNER_KPIS = {
  collectedMinor: 12_845_000,
  dueThisWeekMinor: 910_000,
} as const;

export type InvoiceStatus = "paid" | "overdue";

export interface OwnerInvoice {
  family: Named;
  athlete: Named;
  /** The age group's number ("U12" in English). */
  age: number;
  amountMinor: number;
  status: InvoiceStatus;
}

/** The first rows of November's invoices on the console's Money page. */
export const OWNER_INVOICES: readonly OwnerInvoice[] = [
  {
    family: { en: "Al Zaabi", ar: "الزعابي" },
    athlete: { en: "Hamdan", ar: "حمدان" },
    age: 12,
    amountMinor: 85_000,
    status: "overdue",
  },
  {
    family: { en: "Barakat", ar: "بركات" },
    athlete: { en: "Lina", ar: "لينا" },
    age: 10,
    amountMinor: 65_000,
    status: "paid",
  },
  {
    family: { en: "Clarke", ar: "كلارك" },
    athlete: { en: "Noah", ar: "نوح" },
    age: 14,
    amountMinor: 70_000,
    status: "overdue",
  },
  {
    family: { en: "Daher", ar: "ضاهر" },
    athlete: { en: "Rami", ar: "رامي" },
    age: 10,
    amountMinor: 60_000,
    status: "paid",
  },
  {
    family: { en: "Haddad", ar: "حداد" },
    athlete: { en: "Sara", ar: "سارة" },
    age: 12,
    amountMinor: 60_000,
    status: "overdue",
  },
  {
    family: { en: "Hassan", ar: "حسن" },
    athlete: { en: "Ali", ar: "علي" },
    age: 12,
    amountMinor: 65_000,
    status: "overdue",
  },
  {
    family: { en: "Ibrahim", ar: "إبراهيم" },
    athlete: { en: "Yara", ar: "يارا" },
    age: 8,
    amountMinor: 55_000,
    status: "paid",
  },
  {
    family: { en: "Nasser", ar: "ناصر" },
    athlete: { en: "Omar", ar: "عمر" },
    age: 10,
    amountMinor: 50_000,
    status: "overdue",
  },
];

export interface OverdueFamily {
  family: Named;
  amountMinor: number;
  daysLate: number;
}

/** Every family that has not paid November (the answer's table); the total is their sum. */
export const OWNER_OVERDUE: readonly OverdueFamily[] = [
  { family: { en: "Al Zaabi", ar: "الزعابي" }, amountMinor: 85_000, daysLate: 18 },
  { family: { en: "Clarke", ar: "كلارك" }, amountMinor: 70_000, daysLate: 16 },
  { family: { en: "Hassan", ar: "حسن" }, amountMinor: 65_000, daysLate: 9 },
  { family: { en: "Haddad", ar: "حداد" }, amountMinor: 60_000, daysLate: 7 },
  { family: { en: "Rahman", ar: "رحمن" }, amountMinor: 55_000, daysLate: 6 },
  { family: { en: "Nasser", ar: "ناصر" }, amountMinor: 50_000, daysLate: 4 },
  { family: { en: "Saleh", ar: "صالح" }, amountMinor: 45_000, daysLate: 2 },
];

/** More days late than this reads as "late" (the row's days carry the warning colour and words). */
export const OWNER_LATE_AFTER_DAYS = 14;

export const overdueTotalMinor = (): number =>
  OWNER_OVERDUE.reduce((sum, row) => sum + row.amountMinor, 0);

export const lateCount = (): number =>
  OWNER_OVERDUE.filter((row) => row.daysLate > OWNER_LATE_AFTER_DAYS).length;

/** The invoices the sidekick read for November, and how many were matched to a payment. */
export const OWNER_INVOICE_COUNTS = { read: 212, paid: 205 } as const;

export type BranchNote = "waiting" | "healthy" | "under";

export interface OwnerBranch {
  name: Named;
  /** Share of next week's places booked, in whole percent. */
  booked: number;
  note: BranchNote;
  /** Families on the waiting list (for `waiting`). */
  waiting?: number;
}

/** Next week's bookings against capacity, per branch. */
export const OWNER_BRANCHES: readonly OwnerBranch[] = [
  { name: { en: "Mirdif", ar: "مردف" }, booked: 96, note: "waiting", waiting: 11 },
  { name: { en: "Jumeirah", ar: "جميرا" }, booked: 88, note: "healthy" },
  { name: { en: "Al Barsha", ar: "البرشاء" }, booked: 58, note: "under" },
];

/** Below this share a branch reads as under-booked. */
export const OWNER_UNDER_BOOKED = 70;

/** Next week across the academy: sessions read and the average share booked. */
export const OWNER_WEEK = { sessions: 46, academyBooked: 81 } as const;
