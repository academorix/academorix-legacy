/*
 * The cells of a one-time or pickup code field, without UI (sweep item FS-1). The console's OTP
 * field, Oversight's code field and the phone's code field each wrote their own copy of this; the
 * three keep their own markup and take their cells from here.
 *
 * - A code is written with separators (`NYSA-DEMO-7Q4K-41K`); the field holds only its cells.
 * - Digits typed or pasted in Arabic-Indic (٠١٢٣٤٥٦٧٨٩) or Persian (۰۱۲۳۴۵۶۷۸۹) become Latin digits
 *   before anything else, so a person on an Arabic keyboard can type or paste a code (a field that
 *   strips what is not 0-9 would silently drop them).
 * - Zero-width and bidi marks that editors and password managers add are dropped.
 * - A code reads left to right in every language; the UI isolates the row, this module only gives
 *   the cells.
 */

const ARABIC_INDIC = "\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669";
const PERSIAN = "\u06F0\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7\u06F8\u06F9";
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\u061C\uFEFF\u00AD]/g;

/** Arabic-Indic and Persian digits as Latin digits; every other character stays as it is. */
export function latinDigits(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/g, (d) => String(ARABIC_INDIC.indexOf(d)))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(PERSIAN.indexOf(d)));
}

/** What a pasted or typed string means as code input: Latin digits, no invisible marks, trimmed. */
export function cleanCodeInput(text: string): string {
  return latinDigits(text.normalize("NFKC")).replace(INVISIBLE, "").trim();
}

/** The groups of cells a format is made of: `["NYSA", "DEMO", "••••", "41K"]`. */
export function codeGroups(format: string): string[] {
  return format.split(/[^A-Za-z0-9•]+/).filter(Boolean);
}

/** The cells of a code written with its separators, upper-cased, as the field holds them. */
export function codeCells(code: string): string {
  return cleanCodeInput(code)
    .replace(/[^A-Za-z0-9•]/g, "")
    .toUpperCase();
}

/** The cells put back with the separators the format is written with. */
export function withSeparators(format: string, cells: string): string {
  let at = 0;
  return format.replace(/[A-Za-z0-9•]/g, () => cells[at++] ?? "").replace(/[\s\-–]+$/, "");
}

/**
 * A numeric code (a TOTP, a PIN) as typed or pasted: Latin digits only, at most `length` of them.
 * "١٢٣ ٤٥٦" and "123-456" both give "123456".
 */
export function digitCells(raw: string, length: number): string {
  return cleanCodeInput(raw).replace(/\D/g, "").slice(0, Math.max(0, length));
}

/**
 * The next cells of a free-format code after an edit: the cleaned, upper-cased cells, cut to `size`;
 * null when the edit holds a character a cell cannot hold (the field then keeps what it had).
 */
export function nextCells(raw: string, size: number): string | null {
  const cleaned = cleanCodeInput(raw).toUpperCase().slice(0, Math.max(0, size));
  return /^[A-Za-z0-9•]*$/.test(cleaned) ? cleaned : null;
}

/** Whether every cell of the format is filled. */
export function isComplete(format: string, cells: string): boolean {
  return cells.length === codeGroups(format).reduce((n, g) => n + g.length, 0);
}
