/*
 * Trade mark symbols (ACA-2114). ONE helper decides whether a mark is shown with ™ or ®, from the
 * Ops-global setting `platform.trademarks` (the filings) and a code seed (the marks we claim).
 * No symbol is written into a screen, an email or a language catalogue.
 *
 * The rules are Legal's (docs: MARK-USAGE.md, Rania · Legal, 23 Nov 2026; for counsel to confirm):
 *   - ™ needs no registration: we claim ACADEMORIX, FIGENTRA and the f_ monogram now.
 *   - ® only when the certificate is in hand, for THAT mark (a word and a logo are separate), in
 *     THAT country, and for the classes it covers. A filed, accepted or published application is
 *     not registered. A person checks the certificate first; nothing flips from an application
 *     status. Mixed states are normal (word ®, logo ™).
 *   - A mark we do not claim (a sub-brand not filed) gets no symbol at all.
 * The safe direction wins everywhere: anything unclear reads ™ (or nothing), never ®.
 */

import { isIsoDate } from "../people/athletes";

export type TrademarkType = "word" | "logo";

/** One filing: one mark, of one type, in one country, in one Nice class. */
export interface TrademarkRecord {
  /** The mark as written (`ACADEMORIX`, `FIGENTRA`, `f_`). */
  mark: string;
  type: TrademarkType;
  /** ISO 3166-1 alpha-2, upper case: a certificate covers its own country only. */
  country: string;
  /** Nice class, 1 to 45 (42 software services and 9 software are the product's). */
  class: number;
  applicationNumber: string | null;
  certificateNumber: string | null;
  /** ISO date (YYYY-MM-DD) the certificate was issued; empty = still ™. */
  certificateDate: string | null;
}

export interface Trademarks {
  records: TrademarkRecord[];
}

/** The marks we claim with ™ from day one (the seed; a record adds the filing, never the claim). */
export const CLAIMED_MARKS: readonly { mark: string; type: TrademarkType }[] = [
  { mark: "ACADEMORIX", type: "word" },
  { mark: "ACADEMORIX", type: "logo" },
  { mark: "FIGENTRA", type: "word" },
  { mark: "FIGENTRA", type: "logo" },
  { mark: "f_", type: "logo" },
];

/** No filings yet: every claimed mark reads ™. */
export const DEFAULT_TRADEMARKS: Trademarks = { records: [] };

/** The country whose certificates count when a screen does not say where its audience is. */
export const TRADEMARK_HOME_COUNTRY = "AE";

const MAX_RECORDS = 200;
const COUNTRY = /^[A-Z]{2}$/;

type Parsed = { ok: true; value: Trademarks } | { ok: false; error: string };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** `null` stays `null`; a string is trimmed and must be 1 to 40 characters. */
function optionalText(v: unknown): string | null | undefined {
  if (v === null || v === undefined) return null;
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t.length >= 1 && t.length <= 40 ? t : t === "" ? null : undefined;
}

/**
 * Check a stored value. `today` (YYYY-MM-DD) is the clock: a certificate cannot be dated in the
 * future. The error names the row and the field.
 */
export function parseTrademarks(raw: unknown, today: string): Parsed {
  if (!isRecord(raw) || !Array.isArray(raw.records))
    return { ok: false, error: "trademarks must be an object with a list of records" };
  if (raw.records.length > MAX_RECORDS)
    return { ok: false, error: `at most ${MAX_RECORDS} records` };
  const out: TrademarkRecord[] = [];
  for (const [i, r] of raw.records.entries()) {
    const at = `record ${i + 1}`;
    if (!isRecord(r)) return { ok: false, error: `${at}: must be an object` };
    const mark = typeof r.mark === "string" ? r.mark.trim() : "";
    if (mark.length < 1 || mark.length > 40)
      return { ok: false, error: `${at}: the mark is 1 to 40 characters` };
    if (r.type !== "word" && r.type !== "logo")
      return { ok: false, error: `${at}: type is "word" or "logo"` };
    if (typeof r.country !== "string" || !COUNTRY.test(r.country))
      return { ok: false, error: `${at}: country is an upper-case ISO code such as AE` };
    if (typeof r.class !== "number" || !Number.isInteger(r.class) || r.class < 1 || r.class > 45)
      return { ok: false, error: `${at}: class is a whole number from 1 to 45` };
    const applicationNumber = optionalText(r.applicationNumber);
    if (applicationNumber === undefined)
      return { ok: false, error: `${at}: the application number is 1 to 40 characters` };
    const certificateNumber = optionalText(r.certificateNumber);
    if (certificateNumber === undefined)
      return { ok: false, error: `${at}: the certificate number is 1 to 40 characters` };
    const certificateDate =
      r.certificateDate === null || r.certificateDate === undefined || r.certificateDate === ""
        ? null
        : r.certificateDate;
    if (certificateDate !== null) {
      if (typeof certificateDate !== "string" || !isIsoDate(certificateDate))
        return { ok: false, error: `${at}: the certificate date is a real date, YYYY-MM-DD` };
      if (certificateDate > today)
        return { ok: false, error: `${at}: the certificate date cannot be in the future` };
      if (certificateNumber === null)
        return {
          ok: false,
          error: `${at}: enter the certificate number with the date (a person checks the certificate first)`,
        };
    }
    if (
      out.some(
        (x) =>
          x.mark === mark && x.type === r.type && x.country === r.country && x.class === r.class,
      )
    )
      return {
        ok: false,
        error: `${at}: ${mark} ${r.type} ${r.country} class ${r.class} is listed twice`,
      };
    out.push({
      mark,
      type: r.type,
      country: r.country,
      class: r.class,
      applicationNumber,
      certificateNumber,
      certificateDate,
    });
  }
  return { ok: true, value: { records: out } };
}

/** The `validate` of the setting: `null` when the value is valid, else the reason. */
export const validateTrademarks = (raw: unknown, today = new Date().toISOString().slice(0, 10)) => {
  const r = parseTrademarks(raw, today);
  return r.ok ? null : r.error;
};

/** The record in force: a valid stored value, else no filings (every claimed mark ™). Never throws. */
export function resolveTrademarks(raw: unknown, today = new Date().toISOString().slice(0, 10)) {
  const r = parseTrademarks(raw, today);
  return r.ok ? r.value : DEFAULT_TRADEMARKS;
}

export interface MarkQuery {
  mark: string;
  type: TrademarkType;
  /** Where the audience is; default `TRADEMARK_HOME_COUNTRY`. */
  country?: string;
  /** The Nice classes the screen offers; when given, EVERY one must be covered by a certificate. */
  classes?: readonly number[];
}

/**
 * The symbol for a mark: "®" only when a record for that mark, type and country has a certificate
 * date (and number) not in the future and covers every class asked; "™" for a claimed mark
 * otherwise; "" for a mark we do not claim. `today` is YYYY-MM-DD.
 */
export function markSymbol(
  t: Trademarks,
  q: MarkQuery,
  today = new Date().toISOString().slice(0, 10),
): "™" | "®" | "" {
  const country = (q.country ?? TRADEMARK_HOME_COUNTRY).toUpperCase();
  const registered = t.records.filter(
    (r) =>
      r.mark === q.mark &&
      r.type === q.type &&
      r.country === country &&
      r.certificateDate !== null &&
      r.certificateNumber !== null &&
      r.certificateDate <= today,
  );
  if (registered.length > 0) {
    const covered = new Set(registered.map((r) => r.class));
    if (q.classes === undefined || q.classes.every((c) => covered.has(c))) return "®";
  }
  const claimed =
    CLAIMED_MARKS.some((c) => c.mark === q.mark && c.type === q.type) ||
    t.records.some((r) => r.mark === q.mark && r.type === q.type);
  return claimed ? "™" : "";
}

/** The mark with its symbol after it, as it is written once, at first use: `ACADEMORIX™`. */
export const withSymbol = (
  t: Trademarks,
  q: MarkQuery,
  today = new Date().toISOString().slice(0, 10),
): string => `${q.mark}${markSymbol(t, q, today)}`;
