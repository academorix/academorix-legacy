/**
 * Count-up of the numbers a visitor sees (owner review 16 Nov, W1: "KPI numbers count up"). The
 * pure part of the enter runtime (./enter-client): which text is a countable number, what it reads
 * at a point of the count, and which numbers are KPIs worth counting. No DOM here, so the node
 * tests can run it on the real frames' text (scripts/__tests__/enter-format.test.mjs).
 *
 * Rules, all of them about never being wrong:
 * - Only a number that is the whole text: an optional sign or currency code in front, Latin digits
 *   with an optional thousands comma and up to two decimals, an optional `%`, `k`, `M` or `x`
 *   behind. A date, a time, a range, an id, a phone number, a version or a year is not one.
 * - The format is kept at every step (the same prefix and suffix, two decimals stay two decimals,
 *   the comma appears once the value reaches a thousand) and the last step is the original text,
 *   character for character: `countAt(c, 1) === c.raw`.
 * - A number is a KPI only when it is big type (or has a KPI-like class); table cells, labels and
 *   small print never count.
 */

export interface Countable {
  /** The text as it was, whitespace included (what the count ends on). */
  raw: string;
  /** Whitespace around the number, kept. */
  lead: string;
  trail: string;
  /** The sign and currency code in front, e.g. "AED\u00a0" or "+". */
  prefix: string;
  /** What follows the digits: "%", "k", " %"… */
  suffix: string;
  target: number;
  decimals: number;
  /** The source groups thousands with a comma. */
  group: boolean;
}

const NUMBER =
  /^(?<sign>[+\-−])?(?<cur>(?:[A-Z]{3}[ \u00a0]?|[$€£¥][ \u00a0]?))?(?<int>\d{1,3}(?:,\d{3})+|\d+)(?:\.(?<dec>\d{1,2}))?(?<suf>[ \u00a0]?(?:%|[kKM]|×|x))?$/;

/** Parses a text as a countable number, or null when it is anything else. */
export function parseCountable(raw: string): Countable | null {
  const text = raw.trim();
  if (!text || text.length > 16) return null;
  const m = NUMBER.exec(text);
  if (!m?.groups) return null;
  const { sign = "", cur = "", int = "", dec, suf = "" } = m.groups;
  const group = int.includes(",");
  const digits = int.replaceAll(",", "");
  if (digits.length > 9) return null;
  // an id or a code with leading zeros ("050", "007"), not a quantity
  if (digits.length > 1 && digits.startsWith("0")) return null;
  // a bare year
  if (!group && dec === undefined && !sign && !cur && !suf && /^(19|20)\d{2}$/.test(digits)) {
    return null;
  }
  const target = Number(`${digits}${dec === undefined ? "" : `.${dec}`}`);
  if (!Number.isFinite(target) || target === 0) return null;
  const at = raw.indexOf(text);
  return {
    raw,
    lead: raw.slice(0, at),
    trail: raw.slice(at + text.length),
    prefix: `${sign}${cur}`,
    suffix: suf,
    target,
    decimals: dec === undefined ? 0 : dec.length,
    group,
  };
}

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** The number at `value` in the source's own format. */
export function formatCount(c: Countable, value: number): string {
  const fixed = Math.max(0, value).toFixed(c.decimals);
  const [whole = "0", dec] = fixed.split(".");
  const body = `${c.group ? groupThousands(whole) : whole}${dec === undefined ? "" : `.${dec}`}`;
  return `${c.lead}${c.prefix}${body}${c.suffix}${c.trail}`;
}

/** The text at `progress` (0 to 1, already eased); at 1 it is the original text itself. */
export function countAt(c: Countable, progress: number): string {
  if (progress >= 1) return c.raw;
  const value = c.target * Math.max(0, progress);
  return formatCount(c, c.decimals ? value : Math.round(value));
}

/** Ease-out cubic: fast first, settling at the end. */
export function easeOutCubic(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return 1 - (1 - t) ** 3;
}

/** A class that says "this is the figure of a tile" (kpi, stat, big, value, total, count…). */
const KPI_CLASS = /(?:^|[\s_-])(?:kpi|stat|big|metric|figure|value|total|count|score)(?:$|[\s_-])/i;
/** Cells, dates, code and chart labels never count. */
const NEVER_TAG = new Set(["td", "th", "option", "text", "tspan", "time", "code", "kbd", "samp"]);

export interface KpiProbe {
  /** The text node's text. */
  text: string;
  /** The computed font size of its element, in CSS px (unscaled, as the board draws it). */
  fontPx: number;
  className?: string;
  tag?: string;
  /** Inside a captured product screen (a frame), or on the page itself. */
  inFrame: boolean;
}

/**
 * Is this text a KPI figure worth counting up? A countable number that is big type: 18 px and up
 * in a frame (a screen is drawn at board size), 28 px and up on the page, or a KPI-like class at
 * 13 px and up. On the page a price (a currency code in front) never counts: it must be readable
 * at once.
 */
export function isKpiLike(probe: KpiProbe): boolean {
  const c = parseCountable(probe.text);
  if (!c) return false;
  if (probe.tag && NEVER_TAG.has(probe.tag.toLowerCase())) return false;
  if (!probe.inFrame && /[A-Z$€£¥]/.test(c.prefix)) return false;
  const big = probe.inFrame ? 18 : 28;
  if (probe.fontPx >= big) return true;
  return probe.inFrame && probe.fontPx >= 13 && KPI_CLASS.test(probe.className ?? "");
}
