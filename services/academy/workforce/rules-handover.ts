/*
 * The shift handover's rules (ACA-1507), pure so they are tested without a database. The endpoints
 * in `api-handover.ts` call these and nothing else decides them.
 *
 * Exported signatures (keep this block current):
 *
 *   HANDOVER_NOTE_MAX = 1000         characters, after cleaning
 *   HANDOVER_KEEP_DAYS = 90          a handover is deleted 90 days after it was written
 *   HANDOVER_OPENS_BEFORE_MIN = 30   a shift can be handed over from 30 minutes before it starts
 *   HANDOVER_CLOSES_AFTER_H = 12     ... until 12 hours after it ends
 *   NEXT_SHIFT_LOOKAHEAD_H = 12      the next person: a shift at the venue starting up to 12 h later
 *   interface HandoverChecks { keysReturned; pickupsDone; issueReported; equipmentBack }  booleans
 *   readChecks(v: unknown): HandoverChecks | null      all four booleans, else null
 *   healthTermsIn(text: string): string[]
 *       The words of a child's health found in `text` (English, Arabic, Russian), lower case and
 *       each once. A handover is about the venue and the shift; health is an incident report.
 *   cleanHandoverNote(v: unknown): { ok: true; note: string | null }
 *       | { ok: false; why: "invalid" | "too_long" | "health" }
 *       Trims every line, drops control characters and runs of blank lines; empty is null.
 *   handoverOpen(shift: { startsAt; endsAt }, now: Date): boolean
 *   pickHandoverShift(shifts: ShiftSpan[], now: Date, done: ReadonlySet<string>): ShiftSpan | null
 *       The caller's shift to hand over now: open (above), not already handed over, the one whose
 *       end is nearest to now (a tie goes to the one that started first).
 *   takesOver(endsAt: Date, startsAt: Date): boolean
 *       Whether a shift starting at `startsAt` takes over from one ending at `endsAt`: it starts from
 *       an hour before that end until 12 hours after (the same window as `nextPeople`).
 *   nextPeople(candidates: NextCandidate[], after: ShiftSpan, self: string, limit = 10): NextCandidate[]
 *       The people on a shift at the same venue starting from an hour before `after` ends until
 *       12 hours after, earliest first, each person once, never `self`.
 *   takeoverFloor(now: Date): Date
 *       The earliest start of a shift that can still take over a handover kept now (90 days, plus
 *       the 12 hours a shift stays open after its end, plus the hour before an end).
 *   takenOver(handovers: OpenHandover[], mine: TakingShift[], self: string): Set<string>
 *       The handovers to "the next shift" (no recipient) that `self` takes over: one of their live
 *       shifts is at the handover's venue, is not the handed-over shift, and `takesOver` it. Never
 *       one `self` wrote, one with a recipient, or one whose shift or venue is gone.
 *   handoverExpiry(createdAt: Date): Date
 *   splitNote(note: string | null): string[]                    the note's lines, for a reader
 */

export const HANDOVER_NOTE_MAX = 1000;
export const HANDOVER_KEEP_DAYS = 90;
export const HANDOVER_OPENS_BEFORE_MIN = 30;
export const HANDOVER_CLOSES_AFTER_H = 12;
export const NEXT_SHIFT_LOOKAHEAD_H = 12;

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export type HandoverCheck = "keysReturned" | "pickupsDone" | "issueReported" | "equipmentBack";
export const HANDOVER_CHECKS: readonly HandoverCheck[] = [
  "keysReturned",
  "pickupsDone",
  "issueReported",
  "equipmentBack",
];
export type HandoverChecks = Record<HandoverCheck, boolean>;

/** All four checks as booleans, or null when one is missing or not a boolean. */
export function readChecks(v: unknown): HandoverChecks | null {
  if (typeof v !== "object" || v === null) return null;
  const out: HandoverChecks = {
    keysReturned: false,
    pickupsDone: false,
    issueReported: false,
    equipmentBack: false,
  };
  for (const k of HANDOVER_CHECKS) {
    const value: unknown = Reflect.get(v, k);
    if (typeof value !== "boolean") return null;
    out[k] = value;
  }
  return out;
}

/*
 * Words that name a child's health (or an injury) in the three languages the staff app is written
 * in. Latin and Cyrillic stems match at the start of a word; Arabic words match anywhere (Arabic
 * joins prefixes such as "ال" and "و" to the word). The list is deliberately short: words of the
 * venue and the shift ("torn", "broken", "late", "pickup", a medicine ball, "مربوطة" for tied
 * nets, "نوبة" for a turn of duty, "приступили" for started) never trip it.
 */
const LATIN_STEMS = [
  "allerg",
  "anaphyla",
  "asthma",
  "inhaler",
  "epipen",
  "epi-pen",
  "seizure",
  "epilep",
  "diabet",
  "insulin",
  "concuss",
  "medication",
  "diagnos",
  "injur",
  "fever",
  "vomit",
  "nosebleed",
  "fractur",
];
const CYRILLIC_STEMS = [
  "аллерг",
  "астм",
  "ингалятор",
  "эпилеп",
  "диабет",
  "инсулин",
  "сотрясени",
  "лекарств",
  "диагноз",
  "травм",
  "рвот",
];
const ARABIC_WORDS = [
  "حساسية",
  "الربو",
  "بخاخ",
  "صرع",
  "سكري",
  "انسولين",
  "إنسولين",
  "ارتجاج",
  "دواء",
  "أدوية",
  "ادوية",
  "تشخيص",
  "إصابة",
  "اصابة",
  "حمى",
  "تقيؤ",
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const LATIN = new RegExp(`(?<![\\p{L}\\p{N}])(${LATIN_STEMS.map(escape).join("|")})`, "giu");
const CYRILLIC = new RegExp(`(?<![\\p{L}\\p{N}])(${CYRILLIC_STEMS.map(escape).join("|")})`, "giu");

/** Arabic diacritics and the tatweel, removed before matching (a vowelled word still matches). */
const ARABIC_MARKS = /[ً-ْٰـ]/g;

export function healthTermsIn(text: string): string[] {
  const t = text.normalize("NFKC").toLocaleLowerCase();
  const found = new Set<string>();
  for (const m of t.matchAll(LATIN)) if (m[1]) found.add(m[1]);
  for (const m of t.matchAll(CYRILLIC)) if (m[1]) found.add(m[1]);
  const bare = t.replace(ARABIC_MARKS, "");
  for (const w of ARABIC_WORDS) if (bare.includes(w)) found.add(w);
  return [...found];
}

/** A note without control characters other than a line break. */
const withoutControls = (s: string): string =>
  [...s]
    .filter((ch) => {
      const c = ch.charCodeAt(0);
      return c === 10 || (c >= 32 && c !== 127);
    })
    .join("");

export function cleanHandoverNote(
  v: unknown,
): { ok: true; note: string | null } | { ok: false; why: "invalid" | "too_long" | "health" } {
  if (v === undefined || v === null) return { ok: true, note: null };
  if (typeof v !== "string") return { ok: false, why: "invalid" };
  const lines = withoutControls(v.replace(/\r\n?/g, "\n"))
    .split("\n")
    .map((l) => l.trim());
  const kept: string[] = [];
  for (const l of lines)
    if (l !== "" || (kept.length > 0 && kept[kept.length - 1] !== "")) kept.push(l);
  while (kept.length > 0 && kept[kept.length - 1] === "") kept.pop();
  const note = kept.join("\n");
  if (note === "") return { ok: true, note: null };
  if (note.length > HANDOVER_NOTE_MAX) return { ok: false, why: "too_long" };
  if (healthTermsIn(note).length > 0) return { ok: false, why: "health" };
  return { ok: true, note };
}

export interface ShiftSpan {
  id: string;
  startsAt: Date;
  endsAt: Date;
}

/** Whether a shift can be handed over at `now`: from 30 minutes before it starts to 12 hours after it ends. */
export function handoverOpen(shift: { startsAt: Date; endsAt: Date }, now: Date): boolean {
  const t = now.getTime();
  return (
    t >= shift.startsAt.getTime() - HANDOVER_OPENS_BEFORE_MIN * MIN &&
    t <= shift.endsAt.getTime() + HANDOVER_CLOSES_AFTER_H * HOUR
  );
}

export function pickHandoverShift(
  shifts: readonly ShiftSpan[],
  now: Date,
  done: ReadonlySet<string>,
): ShiftSpan | null {
  const t = now.getTime();
  const open = shifts.filter((s) => !done.has(s.id) && handoverOpen(s, now));
  open.sort(
    (x, y) =>
      Math.abs(x.endsAt.getTime() - t) - Math.abs(y.endsAt.getTime() - t) ||
      x.startsAt.getTime() - y.startsAt.getTime() ||
      x.id.localeCompare(y.id),
  );
  return open[0] ?? null;
}

export interface NextCandidate {
  staffId: string;
  shiftId: string;
  startsAt: Date;
}

export function takesOver(endsAt: Date, startsAt: Date): boolean {
  const end = endsAt.getTime();
  const start = startsAt.getTime();
  return start >= end - HOUR && start <= end + NEXT_SHIFT_LOOKAHEAD_H * HOUR;
}

export function nextPeople(
  candidates: readonly NextCandidate[],
  after: ShiftSpan,
  self: string,
  limit = 10,
): NextCandidate[] {
  const seen = new Set<string>();
  const out: NextCandidate[] = [];
  const sorted = [...candidates]
    .filter((c) => c.shiftId !== after.id && c.staffId !== self)
    .filter((c) => takesOver(after.endsAt, c.startsAt))
    .sort(
      (x, y) => x.startsAt.getTime() - y.startsAt.getTime() || x.staffId.localeCompare(y.staffId),
    );
  for (const c of sorted) {
    if (seen.has(c.staffId)) continue;
    seen.add(c.staffId);
    out.push(c);
    if (out.length >= limit) break;
  }
  return out;
}

export function takeoverFloor(now: Date): Date {
  return new Date(now.getTime() - HANDOVER_KEEP_DAYS * DAY - HANDOVER_CLOSES_AFTER_H * HOUR - HOUR);
}

/** A handover still kept, as `takenOver` reads it (the handed-over shift's end looked up). */
export interface OpenHandover {
  id: string;
  venueId: string | null;
  shiftId: string | null;
  fromStaffId: string | null;
  toStaffId: string | null;
  /** The author sent it to the venue's next shift (not a recipient's link cleared by erasure). */
  toNextShift: boolean;
  shiftEndsAt: Date | null;
}

/** One of the caller's live shifts (assignment not released, shift not cancelled). */
export interface TakingShift {
  id: string;
  venueId: string;
  startsAt: Date;
}

export function takenOver(
  handovers: readonly OpenHandover[],
  mine: readonly TakingShift[],
  self: string,
): Set<string> {
  const out = new Set<string>();
  for (const h of handovers) {
    const { venueId, shiftId, shiftEndsAt } = h;
    if (!h.toNextShift || h.toStaffId !== null || h.fromStaffId === self) continue;
    if (venueId === null || shiftId === null || shiftEndsAt === null) continue;
    const takes = mine.some(
      (m) => m.venueId === venueId && m.id !== shiftId && takesOver(shiftEndsAt, m.startsAt),
    );
    if (takes) out.add(h.id);
  }
  return out;
}

export function handoverExpiry(createdAt: Date): Date {
  return new Date(createdAt.getTime() + HANDOVER_KEEP_DAYS * DAY);
}

export function splitNote(note: string | null): string[] {
  if (!note) return [];
  return note
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "");
}
