/**
 * ICAO 9303 machine-readable zone: TD3 (passport, 2×44), MRV-A (visa, 2×44) and TD1 (ID card, 3×30).
 * shortcut: TD1 document numbers longer than 9 characters (overflow into the optional field) are not
 * joined; add it when a country that uses it shows up in review.
 */

export type MrzFormat = "td3" | "mrva" | "td1";

export interface ParsedMrz {
  format: MrzFormat;
  documentCode: string;
  issuingState: string;
  documentNumber: string;
  nationality: string;
  /** ISO date or null when the digits are not a real date. */
  birthDate: string | null;
  expiryDate: string | null;
  sex: "M" | "F" | "X";
  surname: string;
  givenNames: string;
  /** Every check digit present in the format passed. */
  valid: boolean;
}

function charValue(c: string): number {
  if (c >= "0" && c <= "9") return c.charCodeAt(0) - 48;
  if (c >= "A" && c <= "Z") return c.charCodeAt(0) - 55;
  return 0; // "<" filler
}

export function mrzCheckDigit(s: string): number {
  const w = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < s.length; i++) sum += charValue(s[i]!) * w[i % 3]!;
  return sum % 10;
}

function checks(field: string, digit: string): boolean {
  // An all-filler optional field may carry "<" as its check digit.
  if (digit === "<") return /^<*$/.test(field);
  return mrzCheckDigit(field) === Number(digit);
}

function mrzDate(yymmdd: string, kind: "birth" | "expiry", now: Date): string | null {
  if (!/^\d{6}$/.test(yymmdd)) return null;
  const yy = Number(yymmdd.slice(0, 2));
  const nowYy = now.getUTCFullYear() % 100;
  const year = kind === "birth" ? (yy > nowYy ? 1900 + yy : 2000 + yy) : 2000 + yy;
  const iso = `${year}-${yymmdd.slice(2, 4)}-${yymmdd.slice(4, 6)}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso;
}

const clean = (s: string) => s.replace(/<+$/, "");

function names(field: string): { surname: string; givenNames: string } {
  const [surname = "", given = ""] = field.split("<<");
  return {
    surname: surname.replace(/</g, " ").trim(),
    givenNames: given.replace(/<+/g, " ").trim(),
  };
}

function sexOf(c: string): "M" | "F" | "X" {
  return c === "M" || c === "F" ? c : "X";
}

/** Parses OCR'd MRZ lines (spaces removed, upper-cased). Returns null when the shape is not an MRZ. */
export function parseMrz(lines: readonly string[], now: Date = new Date()): ParsedMrz | null {
  const ls = lines.map((l) => l.replace(/\s/g, "").toUpperCase()).filter(Boolean);
  if (ls.some((l) => !/^[A-Z0-9<]+$/.test(l))) return null;

  if (ls.length === 2 && ls[0]!.length === 44 && ls[1]!.length === 44) {
    const [l1, l2] = ls as [string, string];
    const format: MrzFormat = l1.startsWith("V") ? "mrva" : "td3";
    let valid =
      checks(l2.slice(0, 9), l2[9]!) &&
      checks(l2.slice(13, 19), l2[19]!) &&
      checks(l2.slice(21, 27), l2[27]!);
    if (format === "td3") {
      valid &&= checks(l2.slice(28, 42), l2[42]!);
      valid &&= checks(l2.slice(0, 10) + l2.slice(13, 20) + l2.slice(21, 43), l2[43]!);
    }
    return {
      format,
      documentCode: clean(l1.slice(0, 2)),
      issuingState: clean(l1.slice(2, 5)),
      documentNumber: clean(l2.slice(0, 9)),
      nationality: clean(l2.slice(10, 13)),
      birthDate: mrzDate(l2.slice(13, 19), "birth", now),
      expiryDate: mrzDate(l2.slice(21, 27), "expiry", now),
      sex: sexOf(l2[20]!),
      ...names(l1.slice(5)),
      valid,
    };
  }

  if (ls.length === 3 && ls.every((l) => l.length === 30)) {
    const [l1, l2, l3] = ls as [string, string, string];
    const valid =
      checks(l1.slice(5, 14), l1[14]!) &&
      checks(l2.slice(0, 6), l2[6]!) &&
      checks(l2.slice(8, 14), l2[14]!) &&
      checks(l1.slice(5, 30) + l2.slice(0, 7) + l2.slice(8, 15) + l2.slice(18, 29), l2[29]!);
    return {
      format: "td1",
      documentCode: clean(l1.slice(0, 2)),
      issuingState: clean(l1.slice(2, 5)),
      documentNumber: clean(l1.slice(5, 14)),
      nationality: clean(l2.slice(15, 18)),
      birthDate: mrzDate(l2.slice(0, 6), "birth", now),
      expiryDate: mrzDate(l2.slice(8, 14), "expiry", now),
      sex: sexOf(l2[7]!),
      ...names(l3),
      valid,
    };
  }

  return null;
}
