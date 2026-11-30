/**
 * The stocktake sheet's rules (ACA-776), kept out of the view so they are tested on their own:
 * what a typed count means, which lines changed since the last save, how a save is split to fit
 * the server's limit, and the sheet's totals. The server decides everything that moves stock;
 * these only shape what the screen sends and shows.
 */
import type {
  ShopStocktake,
  ShopStocktakeCount,
  ShopStocktakeLine,
  ShopStocktakeStatus,
} from "@academorix/api";

/** The most items one count may record (the server's `MAX_STOCK_STEP`). */
export const MAX_COUNT = 100_000;
/** The most counts one save carries (the server's `MAX_COUNTS_PER_SAVE`). */
export const COUNTS_PER_SAVE = 500;

/** A line's identity on the sheet: product plus size ("" for a product without sizes). */
export function lineKey(l: Pick<ShopStocktakeLine, "productId" | "variant">): string {
  return `${l.productId}|${l.variant ?? ""}`;
}

/** What a typed count means: blank clears it, a whole number from 0 is a count, anything else is wrong. */
export type ParsedCount =
  | { kind: "empty" }
  | { kind: "count"; value: number }
  | { kind: "invalid" };

/** Read a typed count: blank, a whole number up to MAX_COUNT, or invalid. */
export function parseCount(text: string): ParsedCount {
  const s = text.trim();
  if (s === "") return { kind: "empty" };
  if (!/^\d+$/.test(s)) return { kind: "invalid" };
  const value = Number(s);
  return value <= MAX_COUNT ? { kind: "count", value } : { kind: "invalid" };
}

/** The text a line's input starts with: its saved count, or blank. */
export const savedText = (l: Pick<ShopStocktakeLine, "counted">): string =>
  l.counted === null ? "" : String(l.counted);

/** Typed counts by line key; a line not in the map shows its saved count. */
export type Drafts = Readonly<Record<string, string>>;

/** What a save would send, and the lines that block it. */
export interface PendingCounts {
  /** Counts that differ from what is saved, ready to send. */
  counts: ShopStocktakeCount[];
  /** Keys of lines whose typed text is not a count. */
  invalid: string[];
}

/** The lines whose typed count differs from the saved one. */
export function pendingCounts(lines: readonly ShopStocktakeLine[], drafts: Drafts): PendingCounts {
  const counts: ShopStocktakeCount[] = [];
  const invalid: string[] = [];
  for (const l of lines) {
    const key = lineKey(l);
    const text = drafts[key];
    if (text === undefined) continue;
    const parsed = parseCount(text);
    if (parsed.kind === "invalid") {
      invalid.push(key);
      continue;
    }
    const next = parsed.kind === "empty" ? null : parsed.value;
    if (next === l.counted) continue;
    counts.push({ productId: l.productId, variant: l.variant, counted: next });
  }
  return { counts, invalid };
}

/** Split counts into saves the server accepts. */
export function saveBatches<T>(counts: readonly T[], size = COUNTS_PER_SAVE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < counts.length; i += size) out.push(counts.slice(i, i + size));
  return out;
}

/** The count a line shows now: the typed one when it reads as a count, else the saved one. */
export function shownCount(l: ShopStocktakeLine, drafts: Drafts): number | null {
  const text = drafts[lineKey(l)];
  if (text === undefined) return l.counted;
  const parsed = parseCount(text);
  return parsed.kind === "count" ? parsed.value : parsed.kind === "empty" ? null : l.counted;
}

/** counted − expected for what the line shows now; null while uncounted. */
export function shownVariance(l: ShopStocktakeLine, drafts: Drafts): number | null {
  const c = shownCount(l, drafts);
  return c === null ? null : c - l.expected;
}

/** The sheet's totals as shown now (typed counts included). */
export interface SheetSummary {
  lines: number;
  counted: number;
  uncounted: number;
  /** Items missing from the shelf (counted below expected), summed. */
  short: number;
  /** Items found beyond the shelf (counted above expected), summed. */
  over: number;
}

/** Lines counted, still to count, and the items short and over against the shelf. */
export function sheetSummary(
  lines: readonly ShopStocktakeLine[],
  drafts: Drafts = {},
): SheetSummary {
  let counted = 0;
  let short = 0;
  let over = 0;
  for (const l of lines) {
    const v = shownVariance(l, drafts);
    if (v === null) continue;
    counted += 1;
    if (v < 0) short -= v;
    else over += v;
  }
  return { lines: lines.length, counted, uncounted: lines.length - counted, short, over };
}

/** Lines by product name, then size, so a sheet reads the same each time. */
export function sortLines(lines: readonly ShopStocktakeLine[]): ShopStocktakeLine[] {
  return [...lines].sort(
    (a, b) =>
      a.productName.localeCompare(b.productName) ||
      (a.variant ?? "").localeCompare(b.variant ?? "", undefined, { numeric: true }),
  );
}

/** Lines whose product name or size holds the query (case-insensitive). */
export function filterLines(
  lines: readonly ShopStocktakeLine[],
  query: string,
): ShopStocktakeLine[] {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return [...lines];
  return lines.filter(
    (l) =>
      l.productName.toLocaleLowerCase().includes(q) ||
      (l.variant ?? "").toLocaleLowerCase().includes(q),
  );
}

/** The status chip's lifecycle: counting is in progress, posted is done, cancelled is inactive. */
export function stocktakeLifecycle(
  status: ShopStocktakeStatus,
): "processing" | "active" | "inactive" {
  return status === "open" ? "processing" : status === "posted" ? "active" : "inactive";
}

/** The open stocktake at a branch, if any (one at a time per branch). */
export function openAt(
  stocktakes: readonly ShopStocktake[],
  scopeId: string | null,
): ShopStocktake | null {
  if (!scopeId) return null;
  return stocktakes.find((s) => s.status === "open" && s.scopeId === scopeId) ?? null;
}
