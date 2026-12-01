import type {
  CatalogueKeyChange,
  CatalogueVersion,
  PromotionCopyLocale,
  WebsiteLocale,
  WebsitePromotion,
} from "@academorix/api";

import { humanId } from "./names.function.ts";
import { WORDING_LOCALES } from "./values.function.ts";

/*
 * Ops > Website > Approvals, the plain logic (no React, so a test can load it): which requests
 * wait for this operator, which this operator asked, which are decided; what a promotion change
 * looks like before and after; the checks shown to the approver; a catalogue diff as rows.
 *
 * Permissions are the server's answer, never worked out here (AGENTS.md rule 5): `canApprove`
 * on a promotion or a price version says "you may decide it now". A submitted request the
 * viewer cannot approve, while the viewer may write at all (`canEdit`), is one they asked
 * themselves (the server refuses only the submitter, the only other reason being no capability).
 */

export type QueueTab = "waiting" | "asked" | "decided";

interface ItemBase {
  /** Unique in the queue: `promotion:<id>` or `price:<version>`. */
  id: string;
  /** When it was asked (decided: when it was decided). */
  at: string;
  /** The user id of the asker (a name is looked up by the screen). */
  by: string | null;
  /** The server says this viewer may approve it now. */
  canDecide: boolean;
  /** The viewer asked for it themselves. */
  mine: boolean;
}

export interface PromotionItem extends ItemBase {
  kind: "promotion";
  promotion: WebsitePromotion;
  /** The live revision this one replaces; null for a new promotion. */
  previous: WebsitePromotion | null;
}

export interface PriceItem extends ItemBase {
  kind: "price";
  version: CatalogueVersion;
}

export type QueueItem = PromotionItem | PriceItem;

export interface Queue {
  waiting: QueueItem[];
  asked: QueueItem[];
  decided: QueueItem[];
}

const byTime = (a: QueueItem, b: QueueItem) => Date.parse(a.at) - Date.parse(b.at);

export function buildQueue(input: {
  promotions: readonly WebsitePromotion[];
  versions: readonly CatalogueVersion[];
  /** `canEdit` of the promotions list: the viewer holds `website`. */
  canEditPromotions: boolean;
  /** `canEdit` of the catalogue overview. */
  canEditCatalogue: boolean;
}): Queue {
  const items: { item: QueueItem; state: string }[] = [];
  for (const p of input.promotions) {
    if (p.state === "draft") continue;
    const submitted = p.state === "submitted";
    items.push({
      state: p.state,
      item: {
        kind: "promotion",
        id: `promotion:${p.id}`,
        promotion: p,
        previous: p.revisionOf
          ? (input.promotions.find((o) => o.id === p.revisionOf) ?? null)
          : null,
        at: submitted ? (p.submittedAt ?? p.updatedAt) : (p.approvedAt ?? p.updatedAt),
        by: p.submittedBy,
        canDecide: submitted && p.canApprove,
        mine: submitted && input.canEditPromotions && !p.canApprove,
      },
    });
  }
  for (const v of input.versions) {
    if (v.state === "draft") continue;
    const submitted = v.state === "submitted";
    items.push({
      state: v.state,
      item: {
        kind: "price",
        id: `price:${v.version}`,
        version: v,
        at: submitted ? (v.submittedAt ?? v.updatedAt) : (v.approvedAt ?? v.updatedAt),
        by: v.submittedBy,
        canDecide: submitted && v.canApprove,
        mine: submitted && input.canEditCatalogue && !v.canApprove,
      },
    });
  }
  const waiting = items.filter((i) => i.state === "submitted" && i.item.canDecide);
  const asked = items.filter((i) => i.state === "submitted" && !i.item.canDecide);
  const decided = items.filter((i) => i.state !== "submitted");
  return {
    // Oldest first: the one that has waited longest is on top.
    waiting: waiting.map((i) => i.item).sort(byTime),
    asked: asked.map((i) => i.item).sort((a, b) => byTime(b, a)),
    decided: decided
      .map((i) => i.item)
      .sort((a, b) => byTime(b, a))
      .slice(0, 30),
  };
}

/* ------------------------------------------------------------------------------------------ */
/* How long ago                                                                               */
/* ------------------------------------------------------------------------------------------ */

/**
 * How long ago, as the board's queue rows show it: a number and a short unit, no "ago"
 * ("5 min", "17 hr", "2 days" in English; the Ops language's own short units otherwise), and
 * "now" under a minute.
 */
export function relativeAge(iso: string, nowMs: number, locale: string): string {
  const seconds = Math.max(0, Math.round((nowMs - Date.parse(iso)) / 1000));
  if (seconds < 60)
    return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(0, "second");
  const unit = (value: number, name: "minute" | "hour" | "day") =>
    new Intl.NumberFormat(locale, { style: "unit", unit: name, unitDisplay: "short" }).format(
      value,
    );
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return unit(minutes, "minute");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return unit(hours, "hour");
  return unit(Math.floor(hours / 24), "day");
}

/* ------------------------------------------------------------------------------------------ */
/* A promotion, before and after                                                              */
/* ------------------------------------------------------------------------------------------ */

export type PromotionField =
  | "name"
  | "kind"
  | "linkHref"
  | "targets"
  | "startsAt"
  | "endsAt"
  | "priority"
  | "liveSource"
  | "tag"
  | "text"
  | "linkLabel"
  | "dismissLabel";

const COPY_FIELDS = ["tag", "text", "linkLabel", "dismissLabel"] as const;

export interface PromotionFieldChange {
  id: string;
  field: PromotionField;
  /** Set for the words of one language. */
  locale?: WebsiteLocale;
  before: unknown;
  after: unknown;
}

const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const empty = (v: unknown): boolean =>
  v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);

function scalarFields(
  p: WebsitePromotion,
): Record<Exclude<PromotionField, (typeof COPY_FIELDS)[number]>, unknown> {
  return {
    name: p.name,
    kind: p.kind,
    linkHref: p.linkHref,
    targets: p.targets,
    startsAt: p.startsAt,
    endsAt: p.endsAt,
    priority: p.priority,
    liveSource: p.liveSource === "none" ? null : p.liveSource,
  };
}

/**
 * What changes between the live revision (`before`, null for a new promotion) and the one
 * waiting for a decision. `unchanged` names the fields that stay as they are (and are set).
 */
export function promotionDiff(
  before: WebsitePromotion | null,
  after: WebsitePromotion,
): { changes: PromotionFieldChange[]; unchanged: PromotionField[] } {
  const changes: PromotionFieldChange[] = [];
  const unchanged = new Set<PromotionField>();
  const note = (
    id: string,
    field: PromotionField,
    b: unknown,
    a: unknown,
    locale?: WebsiteLocale,
  ) => {
    if (before === null ? !empty(a) : !same(b, a))
      changes.push({
        id,
        field,
        locale,
        before: before === null ? null : (b ?? null),
        after: a ?? null,
      });
    else if (!empty(a)) unchanged.add(field);
  };
  const b = before ? scalarFields(before) : null;
  const a = scalarFields(after);
  for (const f of Object.keys(a) as (keyof typeof a)[]) note(f, f, b?.[f], a[f]);
  for (const l of WORDING_LOCALES) {
    for (const f of COPY_FIELDS) {
      const bv = before?.copy[l]?.[f as keyof PromotionCopyLocale];
      const av = after.copy[l]?.[f as keyof PromotionCopyLocale];
      note(`${l}.${f}`, f, bv, av, l);
    }
  }
  // A field that changed in any language is not "unchanged" (the board lists "tag" there, not
  // "text", when only one language's text moved).
  for (const c of changes) unchanged.delete(c.field);
  // Words first (per language, as the board), then the rest.
  const order = (c: PromotionFieldChange) => (c.locale ? 0 : 1);
  changes.sort((x, y) => order(x) - order(y));
  return { changes, unchanged: [...unchanged] };
}

/* ------------------------------------------------------------------------------------------ */
/* Checked for the approver                                                                   */
/* ------------------------------------------------------------------------------------------ */

export type PromotionCheckId = "words" | "clash" | "price";

// A price typed into the words (a currency next to a number): the numbers must come from {price}.
const TYPED_PRICE =
  /(?:AED|SAR|USD|\$|€|£|₽|د\.إ|درهم|ريال)\s?\d|\d[\d.,]*\s?(?:AED|SAR|USD|\$|€|£|₽|د\.إ|درهم|ريال)/i;

export const hasTypedPrice = (text: string): boolean => TYPED_PRICE.test(text);

/** The three checks the board lists: all words there, no clash on the page, no price typed in. */
export function promotionChecks(p: WebsitePromotion): { id: PromotionCheckId; ok: boolean }[] {
  const typed = WORDING_LOCALES.some((l) => {
    const c = p.copy[l];
    return [c?.tag, c?.text, c?.linkLabel].some((s) => (s ? hasTypedPrice(s) : false));
  });
  return [
    { id: "words", ok: p.missingLocales.length === 0 },
    { id: "clash", ok: !p.clash || p.clash.clashesWith.length === 0 },
    { id: "price", ok: !typed },
  ];
}

/* ------------------------------------------------------------------------------------------ */
/* A catalogue version, before and after                                                      */
/* ------------------------------------------------------------------------------------------ */

const CURRENCIES = ["AED", "SAR", "USD"] as const;

export interface PriceRow {
  id: string;
  /** The readable path: "add ons · own domain · monthly". */
  label: string;
  currency: (typeof CURRENCIES)[number] | null;
  before: unknown;
  after: unknown;
}

/** The words a catalogue key is read with (the screen builds them from its strings and the book). */
export interface KeyWords {
  /** A segment's word ("monthly" → "Monthly"), or undefined when there is none. */
  word(segment: string): string | undefined;
  /** A plan's display name. */
  plan(id: string): string;
  /** An add-on's display name. */
  addOn(id: string): string;
}

/**
 * `addOns.own_domain.perPlan.pro.amount.AED` → "Own domain · Pro · Price" and "AED". Without
 * `words` the segments are only split into lower-case words (the plain reading); with them a plan
 * or add-on shows its name and every other segment its word (en / ar), never a raw id.
 */
export function priceKeyLabel(
  key: string,
  words?: KeyWords,
): { label: string; currency: PriceRow["currency"] } {
  const parts = key.split(".");
  const last = parts[parts.length - 1] ?? "";
  const currency = (CURRENCIES as readonly string[]).includes(last)
    ? (last as (typeof CURRENCIES)[number])
    : null;
  const segments = currency ? parts.slice(0, -1) : parts;
  const plain = (s: string) =>
    s
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/_/g, " ")
      .toLowerCase();
  if (!words) return { label: segments.map(plain).join(" · "), currency };
  const read = (s: string) => words.word(s) ?? humanId(s);
  // The trial's two fields read as one phrase ("Trial days").
  if (segments[0] === "trial" && segments.length === 2) {
    const phrase = segments[1] === "days" ? "trialDays" : segments[1] === "plan" ? "trialPlan" : "";
    const word = phrase ? words.word(phrase) : undefined;
    if (word) return { label: word, currency };
  }
  const out: string[] = [];
  segments.forEach((s, i) => {
    const before = segments[i - 1];
    if (s === "perPlan") return; // it only says the next segment is a plan
    if (i === 0 && (s === "plans" || s === "addOns")) return; // the next segment names it
    if (before === "plans" || before === "perPlan") out.push(words.plan(s));
    else if (before === "addOns") out.push(words.addOn(s));
    else out.push(read(s));
  });
  return { label: out.join(" · "), currency };
}

export function priceRows(changes: readonly CatalogueKeyChange[], words?: KeyWords): PriceRow[] {
  return changes.map((c) => ({
    id: c.key,
    ...priceKeyLabel(c.key, words),
    before: c.before,
    after: c.after,
  }));
}

/**
 * A changed value as text: a number under a currency key is money in integer minor units (shown
 * by `money`, never as a float), anything else as written. Null = nothing there.
 */
export function priceValueText(
  row: Pick<PriceRow, "currency">,
  value: unknown,
  money: (amountMinor: number, currency: "AED" | "SAR" | "USD") => string,
): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number" && row.currency && Number.isInteger(value))
    return money(value, row.currency);
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean")
    return String(value);
  return JSON.stringify(value);
}

/** "5 of 6 pass" and which checks are not passing. */
export function checksSummary<T extends { ok: boolean }>(
  checks: readonly T[],
): {
  passing: number;
  total: number;
  failing: T[];
} {
  const failing = checks.filter((c) => !c.ok);
  return { passing: checks.length - failing.length, total: checks.length, failing };
}
