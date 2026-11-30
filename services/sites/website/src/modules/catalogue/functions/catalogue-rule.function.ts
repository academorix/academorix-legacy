import {
  ACADEMY_PLAN_IDS,
  ADD_ON_IDS,
  CATALOGUE_CURRENCIES,
  CODE_CATALOGUE_BOOK,
  METER_KEYS,
  PACK_IDS,
  PRICING_CATALOGUE_VERSION,
  catalogueProblems,
  priceBookVersionAt,
  quotedMonthlyMinor,
  stripeCatalogueObjects,
  type CatalogueBook,
  type StripeCatalogueObject,
} from "@academorix/domain";

import { canonical, sameJson } from "../../site_control/functions/canonical.function";

/*
 * The versioned price catalogue, pure. A stored version holds a whole `CatalogueBook` as JSON.
 * `validateBook` runs (1) a structural check of the stored JSON against the code book's own shape
 * and (2) the code's governance checks (`catalogueProblems`, reused, not copied) on the parsed book.
 * `diffBooks` lists changed keys; `stripeDryRun` reports what `stripeCatalogueObjects` would create
 * for a version (a report only: nothing here talks to Stripe).
 */

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

const ADDON_KINDS = ["included", "price", "contract", "not_sold"];

/** Deep clone through JSON: what the database stores and returns. */
export const cloneBook = (b: CatalogueBook): CatalogueBook => JSON.parse(JSON.stringify(b));

/** The code price book, as the plain JSON an imported version 1 holds. */
export const codeBookJson = (): CatalogueBook => cloneBook(CODE_CATALOGUE_BOOK);

/** The version number the code book is (its lookup keys carry it). */
export const CODE_BOOK_VERSION = PRICING_CATALOGUE_VERSION;

function sameKeys(
  path: string,
  got: unknown,
  want: readonly string[],
  out: string[],
): got is Record<string, unknown> {
  if (!isObj(got)) {
    out.push(`${path} is missing`);
    return false;
  }
  const have = Object.keys(got);
  for (const k of want) if (!have.includes(k)) out.push(`${path}.${k} is missing`);
  for (const k of have)
    if (!want.includes(k)) out.push(`${path}.${k} is not part of the catalogue`);
  return true;
}

function amounts(path: string, v: unknown, out: string[], partial = false): void {
  if (!isObj(v)) return void out.push(`${path} must hold amounts per currency`);
  for (const c of CATALOGUE_CURRENCIES) {
    const n = v[c];
    if (n === undefined && partial) continue;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0)
      out.push(`${path}.${c} must be a whole number of minor units, zero or more`);
  }
  for (const k of Object.keys(v))
    if (!(CATALOGUE_CURRENCIES as readonly string[]).includes(k))
      out.push(`${path}.${k} is not a catalogue currency`);
}

/**
 * Every number anywhere in the book must be finite and not negative (money is checked separately, as
 * whole minor units; support hours are estimates and may be fractions).
 */
function numbers(path: string, v: unknown, out: string[]): void {
  if (typeof v === "number") {
    if (!Number.isFinite(v) || v < 0) out.push(`${path} must be a number, zero or more`);
  } else if (Array.isArray(v)) v.forEach((x, i) => numbers(`${path}[${i}]`, x, out));
  else if (isObj(v)) for (const [k, x] of Object.entries(v)) numbers(`${path}.${k}`, x, out);
}

/** Structural problems of an unknown value that should be a `CatalogueBook` (empty = parses). */
export function structureProblems(raw: unknown): string[] {
  const out: string[] = [];
  if (
    !sameKeys(
      "catalogue",
      raw,
      ["plans", "addOns", "packs", "meters", "trial", "foundingOffers"],
      out,
    )
  )
    return out;
  const b = raw as Record<string, unknown>;
  numbers("catalogue", b, out);
  if (sameKeys("plans", b.plans, ACADEMY_PLAN_IDS, out))
    for (const id of ACADEMY_PLAN_IDS) {
      const p = (b.plans as Record<string, unknown>)[id];
      if (!isObj(p)) continue;
      if (p.planId !== id) out.push(`plans.${id}.planId must be ${id}`);
      amounts(`plans.${id}.monthly`, p.monthly, out);
      amounts(`plans.${id}.athleteOverage`, p.athleteOverage, out);
      for (const k of ["capacity", "allowances", "support"])
        if (!isObj(p[k])) out.push(`plans.${id}.${k} is missing`);
      if (!Array.isArray(p.includedAddOns)) out.push(`plans.${id}.includedAddOns is missing`);
      if (typeof p.payFeeBps !== "number") out.push(`plans.${id}.payFeeBps is missing`);
    }
  if (sameKeys("addOns", b.addOns, ADD_ON_IDS, out))
    for (const id of ADD_ON_IDS) {
      const a = (b.addOns as Record<string, unknown>)[id];
      if (!isObj(a)) continue;
      if (a.id !== id) out.push(`addOns.${id}.id must be ${id}`);
      if (!isObj(a.perPlan)) {
        out.push(`addOns.${id}.perPlan is missing`);
        continue;
      }
      for (const pl of ACADEMY_PLAN_IDS) {
        const on = a.perPlan[pl];
        if (!isObj(on) || !ADDON_KINDS.includes(on.kind as string)) {
          out.push(`addOns.${id}.perPlan.${pl}.kind must be one of ${ADDON_KINDS.join(", ")}`);
          continue;
        }
        if (on.kind === "price") amounts(`addOns.${id}.perPlan.${pl}.amount`, on.amount, out);
        if (on.setup !== undefined) amounts(`addOns.${id}.perPlan.${pl}.setup`, on.setup, out);
        if (on.perUnit !== undefined)
          amounts(`addOns.${id}.perPlan.${pl}.perUnit`, on.perUnit, out);
      }
    }
  if (sameKeys("packs", b.packs, PACK_IDS, out))
    for (const id of PACK_IDS) {
      const k = (b.packs as Record<string, unknown>)[id];
      if (!isObj(k)) continue;
      if (k.id !== id) out.push(`packs.${id}.id must be ${id}`);
      amounts(`packs.${id}.prices`, k.prices, out, true);
      if (typeof k.units !== "number" || k.units <= 0)
        out.push(`packs.${id}.units must be above zero`);
    }
  if (sameKeys("meters", b.meters, METER_KEYS, out))
    for (const id of METER_KEYS) {
      const m = (b.meters as Record<string, unknown>)[id];
      if (!isObj(m)) continue;
      if (m.key !== id) out.push(`meters.${id}.key must be ${id}`);
      if (m.overage !== null) amounts(`meters.${id}.overage`, m.overage, out);
      if (typeof m.per !== "number" || m.per <= 0) out.push(`meters.${id}.per must be above zero`);
    }
  sameKeys("trial", b.trial, Object.keys(CODE_CATALOGUE_BOOK.trial), out);
  if (isObj(b.foundingOffers))
    for (const [k, o] of Object.entries(b.foundingOffers)) {
      // ACA-2135: the terms are Ops-global settings; a version names the offer and its months and
      // places (a version from before then may still carry its old price list: it parses).
      if (
        !isObj(o) ||
        typeof o.plan !== "string" ||
        typeof o.maxGrants !== "number" ||
        typeof o.lockMonths !== "number"
      )
        out.push(`foundingOffers.${k} needs plan, lockMonths and maxGrants`);
    }
  else out.push("foundingOffers is missing");
  return out;
}

/**
 * Whether billing (tenancy) reads plan prices and the trial from the stored catalogue: TRUE since
 * ACA-1543 (move 1). Tenancy takes them from `billingCatalogueFrom` (@academorix/domain), made of
 * the approved versions this service hands over (`billing-catalogue.ts`), with the code's price
 * books and trial as the seed and the fallback. The founding offer is charged from its Ops-global
 * settings (ACA-2135), never from a version: a version only names it, and the public catalogue shows
 * the live terms over it. With it true, `chargedFromCodeProblems` no longer pins a version's plan
 * prices and trial length to the code, because billing charges what the version says (the rest of
 * the trial is still enforced from the code). It stays a parameter so the guard (and its tests) can
 * still be run in the old mode.
 */
export const BILLING_READS_RESOLVER = true;

/**
 * Parts of a version that billing still takes from the code, so a version may not change them yet
 * (empty = equal to what is charged). Plan monthly prices must equal the price book in force
 * (AED, SAR, USD); the founding offers and the trial must equal the code's.
 */
export function chargedFromCodeProblems(
  book: CatalogueBook,
  at: Date = new Date(),
  readsResolver: boolean = BILLING_READS_RESOLVER,
): string[] {
  const out: string[] = [];
  if (readsResolver) {
    // Billing reads the trial's length only; the rest of the trial (plan, card, hold, hard stop,
    // allowances) is still enforced from the code by other readers.
    const { days, ...rest } = book.trial;
    if (!Number.isInteger(days) || days < 1 || days > 90)
      out.push("charged: the trial's length must be a whole number of days from 1 to 90");
    const { days: _codeDays, ...codeRest } = CODE_CATALOGUE_BOOK.trial;
    if (!sameJson(rest, codeRest))
      out.push(
        "charged: only the trial's length may differ from the code; the rest is enforced from the code",
      );
    return out;
  }
  const v = priceBookVersionAt(at).version;
  for (const plan of ACADEMY_PLAN_IDS)
    for (const currency of CATALOGUE_CURRENCIES) {
      const charged = quotedMonthlyMinor({ book: "high", version: v, currency }, plan);
      const here = book.plans[plan].monthly[currency];
      if (charged !== null && here !== charged)
        out.push(
          `charged: ${plan} ${currency} is billed from the price book (version ${v}) and cannot differ from it yet (billing does not read the record)`,
        );
    }
  if (!sameJson(book.foundingOffers, CODE_CATALOGUE_BOOK.foundingOffers))
    out.push(
      "charged: the founding offer is enforced from its Ops settings (free months, price, places, notice) and a version cannot differ from their defaults yet",
    );
  if (!sameJson(book.trial, CODE_CATALOGUE_BOOK.trial))
    out.push("charged: the trial is enforced from the code and cannot differ from it yet");
  return out;
}

/**
 * All blocking problems: the structure first; only a parseable book is run through the code's own
 * checks (`catalogueProblems`, the same function the code's tests run) and the charged-from-code
 * guard above.
 */
export function validateBook(raw: unknown, at: Date = new Date()): string[] {
  const s = structureProblems(raw);
  if (s.length) return s;
  const book = raw as CatalogueBook;
  return [
    ...catalogueProblems(book),
    ...chargedFromCodeProblems(book, at),
    ...stripeDryRunProblems(book, 1),
  ];
}

// --- editing -------------------------------------------------------------------------------------

/**
 * Set one existing value of a book by its dotted key (`addOns.ads_connector.perPlan.pro.amount.AED`).
 * The key must already exist (a version never grows keys by accident); the structure and the code's
 * checks judge the result. Returns the problem or null.
 */
export function setLeaf(book: CatalogueBook, key: string, value: unknown): string | null {
  const parts = key.split(".");
  let cur: unknown = book;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!isObj(cur) || !Object.hasOwn(cur, parts[i]!))
      return `${key} is not a key of the catalogue`;
    cur = cur[parts[i]!];
  }
  const last = parts[parts.length - 1]!;
  if (!isObj(cur) || !Object.hasOwn(cur, last)) return `${key} is not a key of the catalogue`;
  if (isObj(cur[last]) && !isObj(value)) return `${key} holds a group; set one of its values`;
  cur[last] = value;
  return null;
}

// --- diff ----------------------------------------------------------------------------------------

export interface KeyChange {
  key: string;
  before: unknown;
  after: unknown;
}

function flatten(v: unknown, path: string, out: Map<string, unknown>): void {
  if (isObj(v)) for (const [k, x] of Object.entries(v)) flatten(x, path ? `${path}.${k}` : k, out);
  else out.set(path, v);
}

/** Changed leaf keys between two books (arrays compare whole), sorted by key. */
export function diffBooks(a: unknown, b: unknown): KeyChange[] {
  const x = new Map<string, unknown>();
  const y = new Map<string, unknown>();
  flatten(a, "", x);
  flatten(b, "", y);
  const out: KeyChange[] = [];
  for (const k of new Set([...x.keys(), ...y.keys()])) {
    const before = x.get(k);
    const after = y.get(k);
    if (canonical(before) !== canonical(after))
      out.push({ key: k, before: before ?? null, after: after ?? null });
  }
  return out.sort((p, q) => p.key.localeCompare(q.key));
}

/** The top-level groups a change list touches, for the audit line (never values). */
export const changedKeyNames = (changes: readonly KeyChange[]): string[] =>
  changes.map((c) => c.key);

// --- Stripe dry run ------------------------------------------------------------------------------

export interface StripeDryRun {
  dryRun: true;
  version: number;
  comparedWith: number | null;
  /** "record" (a stored version), "code" (the price book in code) or null (nothing to compare with). */
  comparedWithSource: "record" | "code" | null;
  total: number;
  /** Objects whose product / currency / interval / amount match the previous version: reuse its price. */
  unchanged: number;
  /** New or changed amounts: a new Stripe price would be created under this version's lookup key. */
  create: number;
  meters: number;
  items: {
    lookupKey: string;
    object: string;
    currency: string | null;
    interval: string | null;
    unitAmountMinor: number | null;
    action: "create" | "reuse";
    previousAmountMinor: number | null;
  }[];
}

/** What a Stripe object IS apart from its version: the lookup key with the version taken out (it carries kind, id, plan, interval and currency). */
const identity = (o: StripeCatalogueObject) =>
  `${o.object}|${o.lookupKey.replace(/_v\d+_/, "_v_")}|${o.per ?? ""}|${o.meterEventName ?? ""}`;

export function stripeDryRun(
  book: CatalogueBook,
  version: number,
  previous: { book: CatalogueBook; version: number; source: "record" | "code" } | null,
): StripeDryRun {
  const now = stripeCatalogueObjects(book, version);
  const before = new Map(
    (previous ? stripeCatalogueObjects(previous.book, previous.version) : []).map((o) => [
      identity(o),
      o,
    ]),
  );
  const items = now.map((o) => {
    const prev = before.get(identity(o));
    const same = !!prev && prev.unitAmountMinor === o.unitAmountMinor;
    return {
      lookupKey: o.lookupKey,
      object: o.object,
      currency: o.currency,
      interval: o.interval,
      unitAmountMinor: o.unitAmountMinor,
      action: (o.object === "meter" ? (prev ? "reuse" : "create") : same ? "reuse" : "create") as
        | "create"
        | "reuse",
      previousAmountMinor: prev?.unitAmountMinor ?? null,
    };
  });
  return {
    dryRun: true,
    version,
    comparedWith: previous?.version ?? null,
    comparedWithSource: previous?.source ?? null,
    total: items.length,
    unchanged: items.filter((i) => i.action === "reuse").length,
    create: items.filter((i) => i.action === "create").length,
    meters: now.filter((o) => o.object === "meter").length,
    items,
  };
}

// --- the version in force ------------------------------------------------------------------------

export interface VersionTiming {
  version: number;
  state: string;
  effectiveAt: Date | null;
}

/** Pure: the version in force at `at` among stored versions (scheduled with a date not after `at`). */
export function versionInForce<T extends VersionTiming>(rows: readonly T[], at: Date): T | null {
  const due = rows.filter((r) => r.state === "scheduled" && r.effectiveAt && r.effectiveAt <= at);
  due.sort((a, b) => b.effectiveAt!.getTime() - a.effectiveAt!.getTime() || b.version - a.version);
  return due[0] ?? null;
}

/** Shown state of a stored version: scheduled / current / superseded are derived from time. */
export function versionShownState(
  r: VersionTiming,
  rows: readonly VersionTiming[],
  at: Date,
): string {
  if (r.state !== "scheduled") return r.state;
  if (!r.effectiveAt || r.effectiveAt > at) return "scheduled";
  return versionInForce(rows, at)?.version === r.version ? "current" : "superseded";
}

// --- the effective date --------------------------------------------------------------------------

/** Prices change at midnight Dubai time (UTC+4, no daylight saving). */
export const PRICE_TIME_ZONE = "Asia/Dubai";
const DUBAI_OFFSET_MS = 4 * 3_600_000;
export const MIN_NOTICE_DAYS = 30;

/** The first of a month, 00:00 in Dubai, as the UTC instant stored. */
export const dubaiMonthStart = (year: number, month0: number): Date =>
  new Date(Date.UTC(year, month0, 1) - DUBAI_OFFSET_MS);

/**
 * Why `at` cannot be the effective date, or null: it must be the 1st of a month at 00:00 Dubai time
 * and at least 30 days from `now`.
 */
export function effectiveDateProblem(at: Date, now: Date = new Date()): string | null {
  const d = new Date(at.getTime() + DUBAI_OFFSET_MS);
  const first =
    d.getUTCDate() === 1 &&
    d.getUTCHours() === 0 &&
    d.getUTCMinutes() === 0 &&
    d.getUTCSeconds() === 0 &&
    d.getUTCMilliseconds() === 0;
  if (!first)
    return "The effective date must be the 1st of a month at 00:00 Dubai time (for example 2027-01-01T00:00:00+04:00).";
  if (at.getTime() < now.getTime() + MIN_NOTICE_DAYS * 86_400_000)
    return `The effective date must be at least ${MIN_NOTICE_DAYS} days from now, so customers have notice.`;
  return null;
}

/** The first 1st-of-month (Dubai) at least 30 days after `now`: what the editor offers by default. */
export function earliestEffectiveDate(now: Date = new Date()): Date {
  const d = new Date(now.getTime() + DUBAI_OFFSET_MS);
  let year = d.getUTCFullYear();
  let month = d.getUTCMonth();
  for (let i = 0; i < 3; i++) {
    const at = dubaiMonthStart(year, month);
    if (!effectiveDateProblem(at, now)) return at;
    month += 1;
    if (month > 11) {
      month = 0;
      year += 1;
    }
  }
  return dubaiMonthStart(year, month);
}

// --- the Stripe dry run as a check ---------------------------------------------------------------

/** Why the Stripe dry run of a book fails (empty = it would build cleanly): the report cannot be built or is unsound. */
export function stripeDryRunProblems(book: CatalogueBook, version: number): string[] {
  let objects: StripeCatalogueObject[];
  try {
    objects = stripeCatalogueObjects(book, version);
  } catch (e) {
    return [
      `the Stripe objects cannot be built: ${e instanceof Error ? e.message : "unknown error"}`,
    ];
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const o of objects) {
    if (seen.has(o.lookupKey)) out.push(`two Stripe objects share the lookup key ${o.lookupKey}`);
    seen.add(o.lookupKey);
    if (o.object === "price") {
      if (
        o.unitAmountMinor === null ||
        !Number.isInteger(o.unitAmountMinor) ||
        o.unitAmountMinor <= 0
      )
        out.push(`${o.lookupKey}: a price needs a whole, positive amount in minor units`);
      if (!o.currency || !o.interval)
        out.push(`${o.lookupKey}: a price needs a currency and an interval`);
      if (o.meterEventName && (!o.per || o.per <= 0))
        out.push(`${o.lookupKey}: a metered price needs the units it covers`);
    }
  }
  if (objects.length === 0) out.push("the catalogue builds no Stripe objects");
  return out;
}

// --- the six publish checks ----------------------------------------------------------------------

export interface PublishCheck {
  key: "complete" | "governance" | "charged" | "stripe" | "effective_date" | "second_operator";
  label: string;
  ok: boolean;
  /** Not yet decidable (no effective date chosen, not yet submitted): shown as waiting, blocks publish. */
  pending: boolean;
  problems: string[];
}

export interface CheckInput {
  book: unknown;
  version: number;
  effectiveAt: Date | null;
  submittedBy: string | null;
  approvedBy: string | null;
  state: string;
  now?: Date;
}

/**
 * The six checks that stand between a draft and a published (scheduled) version. The Ops board shows
 * all six; the endpoints enforce the first four at submit and approve, all six at schedule.
 *   1 complete         every plan, add-on, pack, meter, trial and founding offer is there, in whole minor units
 *   2 governance       the code's own rules (catalogueProblems: G2 / G3 / G4, plan prices and add-on seats)
 *   3 charged          plan prices, founding terms and trial equal what billing charges (until billing reads the record)
 *   4 stripe           the Stripe dry run builds cleanly: unique lookup keys, whole positive amounts
 *   5 effective_date   the 1st of a month at 00:00 Dubai, at least 30 days away
 *   6 second_operator  approved by a different operator than the submitter
 */
export function publishChecks(i: CheckInput): PublishCheck[] {
  const now = i.now ?? new Date();
  const structure = structureProblems(i.book);
  const parses = structure.length === 0;
  const book = i.book as CatalogueBook;
  const governance = parses ? catalogueProblems(book) : [];
  const charged = parses ? chargedFromCodeProblems(book, now) : [];
  const stripe = parses ? stripeDryRunProblems(book, i.version) : [];
  const dateProblem = i.effectiveAt ? effectiveDateProblem(i.effectiveAt, now) : null;
  const approved = !!i.approvedBy && !!i.submittedBy && i.approvedBy !== i.submittedBy;
  const row = (
    key: PublishCheck["key"],
    label: string,
    problems: string[],
    pending = false,
  ): PublishCheck => ({ key, label, ok: !pending && problems.length === 0, pending, problems });
  return [
    row("complete", "The catalogue is complete", structure),
    row("governance", "The pricing rules hold", governance, !parses),
    row("charged", "Plan prices, founding terms and trial match what is charged", charged, !parses),
    row("stripe", "The Stripe dry run is clean", stripe, !parses),
    row(
      "effective_date",
      "The effective date is the 1st of a month, 30 days or more away",
      dateProblem ? [dateProblem] : [],
      !i.effectiveAt,
    ),
    row("second_operator", "A second operator approved it", [], !approved),
  ];
}

/** What current subscribers keep when a version takes effect (shown beside the checks). */
export const SUBSCRIBERS_KEEP: readonly string[] = [
  "A running subscription keeps the price it was quoted: its pinned price book version stays in force until it changes plan or country.",
  "A founding academy keeps its founding price for the whole lock (12 months from the day the offer was granted).",
  "A new version creates new Stripe prices (their lookup keys carry the version and the amount); it never edits one that a subscription already uses.",
  "Only new subscriptions, plan changes and add-ons bought after the effective date are priced on the new version.",
];
