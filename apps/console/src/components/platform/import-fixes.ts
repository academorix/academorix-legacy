/*
 * One-click fixes for the common import mistakes (T8). Each fix is a pure function over the
 * parsed rows of the person's own file (row 0 is the header and is never changed), so the drawer
 * can apply it and run the check again. `keys[i]` is the importer field the file's column `i` is
 * mapped to, or "" when the column is not used.
 */

export type Rows = readonly (readonly string[])[];
export interface FixResult {
  rows: string[][];
  /** Cells changed, or rows removed for the duplicates fix. */
  changed: number;
}
export type FixId = "trim" | "dates" | "gender" | "phone" | "duplicates";

const isDateKey = (k: string) => /(^|_)(date|dob)(_|$)|_on$|^date/.test(k);
const isPhoneKey = (k: string) => k.includes("phone");
const isGenderKey = (k: string) => k === "gender";

function mapCells(
  rows: Rows,
  keys: readonly string[],
  only: (key: string) => boolean,
  fn: (v: string, key: string, col: number) => string,
): FixResult {
  let changed = 0;
  const out = rows.map((r, at) =>
    at === 0
      ? [...r]
      : r.map((v, col) => {
          const key = keys[col] ?? "";
          if (!only(key)) return v;
          const next = fn(v, key, col);
          if (next !== v) changed++;
          return next;
        }),
  );
  return { rows: out, changed };
}

/** Leading / trailing spaces off every used cell, doubled inner spaces to one. */
export function trimSpaces(rows: Rows, keys: readonly string[]): FixResult {
  return mapCells(
    rows,
    keys,
    (k) => k !== "",
    (v) => v.replace(/[\s ]+/g, " ").trim(),
  );
}

const pad = (n: string) => n.padStart(2, "0");
const validDate = (y: number, m: number, d: number) => {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};

type Parsed = { y: number; a: number; b: number; yearFirst: boolean };
const DATE = /^(\d{1,4})[./\- ](\d{1,2})[./\- ](\d{1,4})$/;
function splitDate(v: string): Parsed | null {
  const m = DATE.exec(v.trim());
  if (!m) return null;
  const [p, q, r] = [m[1]!, m[2]!, m[3]!];
  if (p.length === 4 && r.length <= 2)
    return { y: Number(p), a: Number(q), b: Number(r), yearFirst: true };
  if (r.length === 4 && p.length <= 2)
    return { y: Number(r), a: Number(p), b: Number(q), yearFirst: false };
  return null;
}

/**
 * Dates to YYYY-MM-DD. Year-first values and day/month values that can only be day-first are
 * always converted; a value with both parts up to 12 is read day-first (the importer's own
 * reading) unless the same column holds a value that can only be month-first, in which case the
 * column is left alone for that value.
 */
export function normaliseDates(rows: Rows, keys: readonly string[]): FixResult {
  const monthFirst = new Set<number>();
  rows.slice(1).forEach((r) =>
    r.forEach((v, col) => {
      const p = isDateKey(keys[col] ?? "") ? splitDate(v) : null;
      if (p && !p.yearFirst && p.b > 12 && p.a <= 12) monthFirst.add(col);
    }),
  );
  return mapCells(rows, keys, isDateKey, (v, _k, col) => {
    const p = splitDate(v);
    if (!p) return v;
    if (/^\d{4}-\d{2}-\d{2}$/.test(v.trim())) return v;
    let month: number;
    let day: number;
    if (p.yearFirst) [month, day] = [p.a, p.b];
    else if (p.a > 12) [day, month] = [p.a, p.b];
    else if (p.b > 12) [month, day] = [p.a, p.b];
    else if (monthFirst.has(col)) return v; // ambiguous in a column that mixes both orders
    else [day, month] = [p.a, p.b];
    return validDate(p.y, month, day) ? `${p.y}-${pad(String(month))}-${pad(String(day))}` : v;
  });
}

const MALE = new Set(["male", "m", "boy", "man", "ذكر", "ولد", "мужской", "м", "мальчик"]);
const FEMALE = new Set([
  "female",
  "f",
  "girl",
  "woman",
  "أنثى",
  "انثى",
  "بنت",
  "женский",
  "ж",
  "девочка",
]);

/** Gender words (M, Boy, ذكر …) to the importer's male / female. Unknown words stay as they are. */
export function normaliseGender(rows: Rows, keys: readonly string[]): FixResult {
  return mapCells(rows, keys, isGenderKey, (v) => {
    const w = v.trim().toLowerCase().replace(/\.$/, "");
    if (MALE.has(w)) return "male";
    if (FEMALE.has(w)) return "female";
    return v;
  });
}

/** Phone numbers to digits with an optional leading +; "00971…" becomes "+971…". */
export function normalisePhones(rows: Rows, keys: readonly string[]): FixResult {
  return mapCells(rows, keys, isPhoneKey, (v) => {
    if (!v.trim() || /[a-z]/i.test(v)) return v;
    let s = v.replace(/[^\d+]/g, "");
    if (s.startsWith("00")) s = `+${s.slice(2)}`;
    s = s.replace(/(?!^)\+/g, "");
    const digits = s.replace(/\D/g, "").length;
    return digits >= 7 && digits <= 15 ? s : v;
  });
}

/** Rows that repeat an earlier row exactly are removed; the first one stays. */
export function removeDuplicateRows(rows: Rows, keys: readonly string[]): FixResult {
  const seen = new Set<string>();
  const out: string[][] = [];
  let changed = 0;
  rows.forEach((r, at) => {
    if (at === 0) return void out.push([...r]);
    const used = r.filter((_, col) => (keys[col] ?? "") !== "").map((v) => v.trim().toLowerCase());
    if (used.every((v) => v === "")) return void out.push([...r]);
    const key = JSON.stringify(used);
    if (seen.has(key)) return void changed++;
    seen.add(key);
    out.push([...r]);
  });
  return { rows: out, changed };
}

interface FixDef {
  id: FixId;
  apply(rows: Rows, keys: readonly string[]): FixResult;
  /** The fix is only worth offering when the check reported an error on a column it touches. */
  relevant(errorFields: ReadonlySet<string>, hasErrors: boolean): boolean;
}

const touches = (test: (k: string) => boolean) => (f: ReadonlySet<string>) =>
  [...f].some((k) => test(k));

export const FIXES: readonly FixDef[] = [
  { id: "trim", apply: trimSpaces, relevant: (_f, any) => any },
  { id: "dates", apply: normaliseDates, relevant: touches(isDateKey) },
  { id: "gender", apply: normaliseGender, relevant: touches(isGenderKey) },
  { id: "phone", apply: normalisePhones, relevant: touches(isPhoneKey) },
  { id: "duplicates", apply: removeDuplicateRows, relevant: (_f, any) => any },
];

export interface OfferedFix {
  id: FixId;
  changed: number;
}

/** The fixes that would change something and relate to what the check found. */
export function offeredFixes(
  rows: Rows,
  keys: readonly string[],
  errorFields: ReadonlySet<string>,
  hasErrors: boolean,
): OfferedFix[] {
  if (!hasErrors) return [];
  return FIXES.filter((f) => f.relevant(errorFields, hasErrors))
    .map((f) => ({ id: f.id, changed: f.apply(rows, keys).changed }))
    .filter((f) => f.changed > 0);
}

export function applyFix(id: FixId, rows: Rows, keys: readonly string[]): FixResult {
  const fix = FIXES.find((f) => f.id === id)!;
  return fix.apply(rows, keys);
}
