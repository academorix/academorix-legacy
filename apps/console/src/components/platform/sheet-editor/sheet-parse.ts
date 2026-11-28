import type { ProblemCode, SheetColumn, SheetValue } from "./sheet-types";

/*
 * Cell text ↔ value, per kind. Money is integer minor units from the text, by string arithmetic
 * (no floats); a date is a real calendar day in ISO form; a picker takes an option id or label.
 * A switch shows and copies the column's translated yes / no words (`switchWords`) and reads those
 * as well as the English ones. The grid's date cell edits through DayField, not a raw input; typed
 * ISO text here is the paste path only.
 */

export type Parsed = { ok: true; value: SheetValue } | { ok: false; code: ProblemCode };

const ok = (value: SheetValue): Parsed => ({ ok: true, value });
const bad = (code: ProblemCode): Parsed => ({ ok: false, code });

/**
 * Text as minor units: "12.50" → 1250 with two decimals. A lone "," or "." followed by one to
 * `decimals` digits is the decimal point; followed by exactly three digits (more than `decimals`)
 * it groups thousands; a mark repeated groups thousands; with both marks the last is the decimal
 * point. Anything else is refused (`null`).
 */
export function parseMoney(text: string, decimals = 2): number | null {
  const m = /^(-?)([\d.,]*\d[\d.,]*)$/.exec(text.replace(/\s/g, ""));
  if (!m) return null;
  const body = m[2]!;
  const dots = body.split(".").length - 1;
  const commas = body.split(",").length - 1;
  let decimalMark: string | null = null;
  let groupMark: string | null = null;
  if (dots && commas) {
    decimalMark = body.lastIndexOf(".") > body.lastIndexOf(",") ? "." : ",";
    groupMark = decimalMark === "." ? "," : ".";
  } else if (dots || commas) {
    const mark = dots ? "." : ",";
    if (dots + commas === 1) {
      const tail = body.slice(body.indexOf(mark) + 1);
      if (tail.length >= 1 && tail.length <= decimals) decimalMark = mark;
      else if (tail.length === 3) groupMark = mark;
      else return null;
    } else groupMark = mark;
  }
  let intPart = body;
  let fraction = "";
  if (decimalMark) {
    const parts = body.split(decimalMark);
    if (parts.length !== 2 || parts[1]!.length < 1 || parts[1]!.length > decimals) return null;
    [intPart, fraction] = [parts[0]!, parts[1]!];
  }
  let whole: string = intPart;
  if (groupMark && intPart.includes(groupMark)) {
    const groups = intPart.split(groupMark);
    const first = groups[0]!;
    if (first.length < 1 || first.length > 3 || !groups.slice(1).every((g) => /^\d{3}$/.test(g)))
      return null;
    whole = groups.join("");
  }
  if (!/^\d*$/.test(whole) || !/^\d*$/.test(fraction)) return null;
  const minor = Number((whole || "0") + fraction.padEnd(decimals, "0"));
  if (!Number.isSafeInteger(minor)) return null;
  return m[1] && minor !== 0 ? -minor : minor;
}

/** Minor units as plain editable text: 1250 → "12.50" (two decimals), no currency, no grouping. */
export function minorToText(minor: number, decimals = 2): string {
  const sign = minor < 0 ? "-" : "";
  const digits = String(Math.abs(minor)).padStart(decimals + 1, "0");
  return decimals === 0
    ? `${sign}${digits}`
    : `${sign}${digits.slice(0, -decimals)}.${digits.slice(-decimals)}`;
}

/** An ISO `YYYY-MM-DD` that is a real calendar day. */
export function isIsoDay(text: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

const YES = ["true", "yes", "1", "on"];
const NO = ["false", "no", "0", "off"];

/** The text the person typed or pasted, read as the column's kind. Empty text is `null` for every kind. */
export function parseCellText(col: SheetColumn, raw: string): Parsed {
  const text = raw.trim();
  if (text === "") return ok(null);
  switch (col.kind) {
    case "text":
      return ok(text);
    case "number": {
      const n = /^-?\d+([.,]\d+)?$/.test(text) ? Number(text.replace(",", ".")) : Number.NaN;
      if (Number.isNaN(n)) return bad("number");
      if (col.integer && !Number.isInteger(n)) return bad("integer");
      if (col.min !== undefined && n < col.min) return bad("min");
      if (col.max !== undefined && n > col.max) return bad("max");
      return ok(n);
    }
    case "money": {
      const minor = parseMoney(text, col.decimals ?? 2);
      if (minor === null) return bad("money");
      if (col.min !== undefined && minor < col.min) return bad("min");
      if (col.max !== undefined && minor > col.max) return bad("max");
      return ok(minor);
    }
    case "date":
      return isIsoDay(text) ? ok(text) : bad("date");
    case "picker": {
      const lower = text.toLowerCase();
      const hit = col.options?.find(
        (o) => o.id === text || o.label.toLowerCase() === lower || o.id.toLowerCase() === lower,
      );
      return hit ? ok(hit.id) : bad("option");
    }
    case "switch": {
      const lower = text.toLowerCase();
      const words = col.switchWords;
      if (YES.includes(lower) || (words && lower === words.yes.trim().toLowerCase()))
        return ok(true);
      if (NO.includes(lower) || (words && lower === words.no.trim().toLowerCase()))
        return ok(false);
      return bad("switch");
    }
    case "readonly":
    case "masked":
      return ok(text);
  }
}

/** A value as the text the cell shows, edits and copies. */
export function formatCellText(col: SheetColumn, value: SheetValue | undefined): string {
  if (value === null || value === undefined || value === "") return "";
  switch (col.kind) {
    case "money":
      return typeof value === "number" ? minorToText(value, col.decimals ?? 2) : String(value);
    case "picker":
      return col.options?.find((o) => o.id === value)?.label ?? String(value);
    case "switch":
      // The language's own words when the column has them; the plain English words only without.
      return value === true
        ? (col.switchWords?.yes ?? "true")
        : value === false
          ? (col.switchWords?.no ?? "false")
          : String(value);
    default:
      return String(value);
  }
}

/** Two values are the same when both are empty or equal. */
export const sameValue = (a: SheetValue | undefined, b: SheetValue | undefined) =>
  (a ?? null) === (b ?? null) || ((a ?? "") === "" && (b ?? "") === "");
