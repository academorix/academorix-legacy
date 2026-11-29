import type {
  CatalogueCheck,
  CatalogueKeyChange,
  CatalogueVersion,
  WebsiteChange,
  WebsiteCurrency,
} from "@academorix/api";

/*
 * Ops > Website > Prices, the plain logic (no React, no strings, so a test can load it): the
 * catalogue version as the screen reads it, the dotted keys a cell edit sends, money in whole minor
 * units shown and typed with two decimals, the dates the picker offers, and which actions a
 * version's state allows. The words are in `prices-strings.ts`; every price, plan, add-on and its
 * status comes from the endpoints, never from here.
 */

export const CURRENCIES: readonly WebsiteCurrency[] = ["AED", "SAR", "USD"];

/* ------------------------------------------------------------------------------------------ */
/* The catalogue as stored (`CatalogueVersionDetail.content`)                                  */
/* ------------------------------------------------------------------------------------------ */

export type Amounts = Partial<Record<WebsiteCurrency, number>>;

export interface BookPlan {
  planId: string;
  monthly: Amounts;
  priceFrom?: boolean;
  capacity: { athletes?: number; branches?: number | null };
}

export interface BookAddOnOnPlan {
  /** included · price · contract · not_sold */
  kind: string;
  amount?: Amounts;
  setup?: Amounts;
  perUnit?: Amounts;
  quantity?: number;
  includedUnits?: number;
}

export interface BookAddOn {
  id: string;
  name: string;
  billing?: string;
  minimumPlan?: string | null;
  /** live = on sale now; soon / after_launch / unlisted = not on sale yet. */
  launchState?: string;
  perPlan: Record<string, BookAddOnOnPlan>;
}

export interface BookPack {
  id: string;
  meter: string;
  units: number;
  billing?: string;
  prices: Amounts;
}

export interface BookMeter {
  key: string;
  unit?: string;
  per: number;
  overage: Amounts | null;
}

export interface BookFoundingPrice {
  book?: string;
  currency: string;
  monthlyPriceMinor: number;
}

/**
 * The founding offer in a catalogue version. ACA-2135: its terms are Ops-global settings and a
 * version holds their defaults (`monthlyPriceMinor`, `noticeDays`); a version from before then holds
 * a price list (`prices`) and a closing date instead.
 */
export interface BookFounding {
  plan: string;
  monthlyPriceMinor?: number;
  prices?: BookFoundingPrice[];
  lockMonths: number;
  maxGrants: number;
  noticeDays?: number;
}

export interface PriceBook {
  plans: Record<string, BookPlan>;
  addOns: Record<string, BookAddOn>;
  packs: Record<string, BookPack>;
  meters: Record<string, BookMeter>;
  trial: {
    days?: number;
    plan?: string;
    cardNeeded?: boolean;
    messagesHeld?: boolean;
    athletesHardStop?: number | null;
  };
  foundingOffers: Record<string, BookFounding>;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

/** The stored catalogue as a typed book, or null when it is not the shape the screen reads. */
export function readBook(content: unknown): PriceBook | null {
  if (!isObj(content)) return null;
  const { plans, addOns, packs, meters, trial, foundingOffers } = content;
  if (!isObj(plans) || !isObj(addOns) || !isObj(packs) || !isObj(meters)) return null;
  return {
    plans: plans as Record<string, BookPlan>,
    addOns: addOns as Record<string, BookAddOn>,
    packs: packs as Record<string, BookPack>,
    meters: meters as Record<string, BookMeter>,
    trial: isObj(trial) ? (trial as PriceBook["trial"]) : {},
    foundingOffers: isObj(foundingOffers) ? (foundingOffers as Record<string, BookFounding>) : {},
  };
}

/**
 * Keys in a stable order: the ones the product names first, in its order, then any other sorted.
 * (The stored catalogue is JSON, which does not keep an object's key order.)
 */
export function orderKeys(keys: readonly string[], known: readonly string[]): string[] {
  const have = new Set(keys);
  const named = known.filter((k) => have.has(k));
  const rest = keys.filter((k) => !known.includes(k)).sort();
  return [...named, ...rest];
}

/** Whole minor units: what a price must be. */
export const isMinor = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0;

/** The founding price of one currency (the first entry that names it). */
export const foundingPriceMinor = (
  offer: BookFounding,
  currency: WebsiteCurrency,
): number | undefined =>
  typeof offer.monthlyPriceMinor === "number"
    ? offer.monthlyPriceMinor
    : offer.prices?.find((p) => p.currency === currency)?.monthlyPriceMinor;

/* ------------------------------------------------------------------------------------------ */
/* Which version the screen shows, and what its state allows                                  */
/* ------------------------------------------------------------------------------------------ */

type VersionLike = Pick<CatalogueVersion, "version" | "state" | "shownState">;

/**
 * The version being worked on: the newest one that is not yet in force or already replaced (a
 * draft, one waiting for approval, a rejected one, an approved one or one scheduled for later).
 */
export function workingVersion(versions: readonly VersionLike[]): number | null {
  let best: number | null = null;
  for (const v of versions)
    if (
      v.shownState !== "current" &&
      v.shownState !== "superseded" &&
      (best === null || v.version > best)
    )
      best = v.version;
  return best;
}

/** What the screen opens on: the working version, else the one in force, else the newest. */
export function defaultVersion(
  versions: readonly VersionLike[],
  currentVersion: number | null,
): number | null {
  return (
    workingVersion(versions) ??
    currentVersion ??
    versions.reduce<number | null>((m, v) => (m === null || v.version > m ? v.version : m), null)
  );
}

/** Where a version stands, for what the screen offers (edit, send, approve, schedule, withdraw). */
export type VersionPhase = "editable" | "waiting" | "approved" | "scheduled" | "live" | "closed";

export function versionPhase(v: VersionLike): VersionPhase {
  if (v.shownState === "current") return "live";
  if (v.shownState === "superseded") return "closed";
  if (v.shownState === "scheduled" || v.state === "scheduled") return "scheduled";
  if (v.state === "submitted") return "waiting";
  if (v.state === "approved") return "approved";
  return "editable";
}

/** Cells can be edited only while the version is a draft (or a rejected one, which becomes a draft). */
export const phaseAllowsEdit = (p: VersionPhase): boolean => p === "editable";

/** The date is still the operator's to choose until the version is scheduled. */
export const phaseAllowsDate = (p: VersionPhase): boolean =>
  p === "editable" || p === "waiting" || p === "approved";

/** The next version number (a new draft is the newest number plus one). */
export const nextVersionNumber = (versions: readonly Pick<CatalogueVersion, "version">[]): number =>
  versions.reduce((m, v) => Math.max(m, v.version), 0) + 1;

/** Any version still open (draft, waiting or rejected): the server allows only one at a time. */
export const hasOpenDraft = (versions: readonly Pick<CatalogueVersion, "state">[]): boolean =>
  versions.some((v) => v.state === "draft" || v.state === "submitted" || v.state === "rejected");

/* ------------------------------------------------------------------------------------------ */
/* The effective date: the 1st of a month, 00:00 Dubai time                                   */
/* ------------------------------------------------------------------------------------------ */

const DUBAI_OFFSET_MS = 4 * 3_600_000;

/** Whether an instant is the 1st of a month at 00:00 Dubai time. */
export function isDubaiMonthStart(iso: string): boolean {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return false;
  const d = new Date(t + DUBAI_OFFSET_MS);
  return (
    d.getUTCDate() === 1 &&
    d.getUTCHours() === 0 &&
    d.getUTCMinutes() === 0 &&
    d.getUTCSeconds() === 0 &&
    d.getUTCMilliseconds() === 0
  );
}

/**
 * The dates the picker offers: the server's earliest date (a 1st, 30 days or more away) and the
 * 1st of each month after it, as ISO instants. Nothing before the server's earliest is offered.
 */
export function effectiveDateOptions(earliestIso: string, count = 12): string[] {
  const t = Date.parse(earliestIso);
  if (Number.isNaN(t)) return [];
  const d = new Date(t + DUBAI_OFFSET_MS);
  const year = d.getUTCFullYear();
  let month = d.getUTCMonth();
  // The server sends a 1st; if it ever did not, start at the next one rather than offer a bad date.
  if (!isDubaiMonthStart(earliestIso)) month += 1;
  const out: string[] = [];
  for (let i = 0; i < count; i++)
    out.push(new Date(Date.UTC(year, month + i, 1) - DUBAI_OFFSET_MS).toISOString());
  return out;
}

/* ------------------------------------------------------------------------------------------ */
/* Money: whole minor units, two decimals                                                      */
/* ------------------------------------------------------------------------------------------ */

const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";
const EXT_ARABIC_INDIC = "۰۱۲۳۴۵۶۷۸۹";

/** Digits of any script as 0-9; an Arabic decimal separator as a point. */
function asciiDigits(text: string): string {
  const digits = text
    .replace(/[٠-٩]/g, (d) => String(ARABIC_INDIC.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(EXT_ARABIC_INDIC.indexOf(d)))
    .replace(/[\s٬ ']/g, "");
  // "1,299.00": a comma beside a point is a thousands mark; alone ("449,50") it is the decimal.
  const marks = /\./.test(digits) ? digits.replace(/,/g, "") : digits;
  return marks.replace(/[٫,]/g, ".");
}

/** 44900 → "449.00" (the field's text; an integer, never a float). */
export function minorToText(minor: number): string {
  const whole = Math.trunc(minor / 100);
  const cents = minor - whole * 100;
  return `${whole}.${String(cents).padStart(2, "0")}`;
}

/**
 * What an operator typed → whole minor units, or null when it is not a price: digits with at most
 * two decimals, up to nine whole digits. "449", "449.5" and "449,50" are fine; "4.499" is not.
 * Integer arithmetic only.
 */
export function textToMinor(text: string): number | null {
  const s = asciiDigits(text.trim());
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const whole = Number(m[1]);
  const cents = m[2] === undefined ? 0 : Number(m[2].padEnd(2, "0"));
  return whole * 100 + cents;
}

/* ------------------------------------------------------------------------------------------ */
/* The dotted keys a cell edit sends                                                           */
/* ------------------------------------------------------------------------------------------ */

/** A cell's address: the path into the catalogue. `set` sends it dotted. */
export type CellPath = readonly string[];

export const planMonthlyPath = (plan: string, currency: string): CellPath => [
  "plans",
  plan,
  "monthly",
  currency,
];
export const addOnPath = (
  id: string,
  plan: string,
  field: "amount" | "setup" | "perUnit",
  currency: string,
): CellPath => ["addOns", id, "perPlan", plan, field, currency];
export const packPath = (id: string, currency: string): CellPath => [
  "packs",
  id,
  "prices",
  currency,
];
export const meterOveragePath = (key: string, currency: string): CellPath => [
  "meters",
  key,
  "overage",
  currency,
];

export const pathKey = (path: CellPath): string => path.join(".");

/**
 * A usage meter's key holds dots ("sms.segments.ae"), which a dotted key cannot address, so a
 * meter edit sends the whole catalogue (`content`) instead of `set`.
 */
export const editsViaContent = (path: CellPath): boolean => path[0] === "meters";

/** A copy of the book with one value set at a path that already exists (null when it does not). */
export function withValue(book: unknown, path: CellPath, value: unknown): unknown {
  if (!isObj(book)) return null;
  const copy = JSON.parse(JSON.stringify(book)) as Record<string, unknown>;
  let cur: Record<string, unknown> = copy;
  for (let i = 0; i < path.length - 1; i++) {
    const next = cur[path[i]!];
    if (!isObj(next)) return null;
    cur = next;
  }
  const last = path[path.length - 1]!;
  if (!Object.hasOwn(cur, last)) return null;
  cur[last] = value;
  return copy;
}

/** What a changed key is about, for the diff lines (names are looked up in the book by the screen). */
export interface KeyParts {
  group: "plans" | "addOns" | "packs" | "meters" | "trial" | "foundingOffers" | "other";
  id?: string;
  plan?: string;
  /** amount · setup · perUnit · monthly · overage · prices · per · the field of the trial or offer. */
  field?: string;
  currency?: string;
}

const CURRENCY_CODE = /^[A-Z]{3}$/;

export function keyParts(key: string): KeyParts {
  const p = key.split(".");
  if (p[0] === "plans" && p.length >= 3)
    return {
      group: "plans",
      id: p[1],
      field: p[2],
      currency: CURRENCY_CODE.test(p[3] ?? "") ? p[3] : undefined,
    };
  if (p[0] === "addOns" && p[2] === "perPlan" && p.length >= 5)
    return {
      group: "addOns",
      id: p[1],
      plan: p[3],
      field: p[4],
      currency: CURRENCY_CODE.test(p[5] ?? "") ? p[5] : undefined,
    };
  if (p[0] === "packs" && p.length >= 3)
    return {
      group: "packs",
      id: p[1],
      field: p[2],
      currency: CURRENCY_CODE.test(p[3] ?? "") ? p[3] : undefined,
    };
  if (p[0] === "meters") {
    // The meter key itself holds dots: read the field from the end.
    const last = p[p.length - 1]!;
    const hasCurrency = CURRENCY_CODE.test(last);
    const field = hasCurrency ? p[p.length - 2] : last;
    const idEnd = p.length - (hasCurrency ? 2 : 1);
    return {
      group: "meters",
      id: p.slice(1, idEnd).join("."),
      field,
      currency: hasCurrency ? last : undefined,
    };
  }
  if (p[0] === "trial") return { group: "trial", field: p.slice(1).join(".") };
  if (p[0] === "foundingOffers" && p.length >= 2)
    return { group: "foundingOffers", id: p[1], field: p.slice(2).join(".") };
  return { group: "other" };
}

/** The changed keys of a diff by key (the screen draws a cell from its key). */
export function changesByKey(
  changes: readonly CatalogueKeyChange[] | undefined,
): Map<string, CatalogueKeyChange> {
  return new Map((changes ?? []).map((c) => [c.key, c]));
}

/** Whether any changed key starts with a prefix ("addOns.own_domain.": a row changed). */
export const touched = (changes: ReadonlyMap<string, unknown>, prefix: string): boolean => {
  for (const k of changes.keys()) if (k.startsWith(prefix)) return true;
  return false;
};

/* ------------------------------------------------------------------------------------------ */
/* The six checks                                                                              */
/* ------------------------------------------------------------------------------------------ */

export type CheckLook = "pass" | "waiting" | "failed";

export const checkLook = (c: Pick<CatalogueCheck, "ok" | "pending">): CheckLook =>
  c.ok ? "pass" : c.pending ? "waiting" : "failed";

/** Submitting and approving enforce checks 1 to 4 (complete, governance, charged, stripe). */
const BEFORE_APPROVAL: ReadonlySet<CatalogueCheck["key"]> = new Set([
  "complete",
  "governance",
  "charged",
  "stripe",
]);

export const passedCount = (checks: readonly CatalogueCheck[]): number =>
  checks.filter((c) => c.ok).length;

/** The checks that stop a version being sent for approval. */
export const sendBlockers = (checks: readonly CatalogueCheck[]): CatalogueCheck[] =>
  checks.filter((c) => BEFORE_APPROVAL.has(c.key) && !c.ok);

/** The checks that stop a version being scheduled (all six). */
export const scheduleBlockers = (checks: readonly CatalogueCheck[]): CatalogueCheck[] =>
  checks.filter((c) => !c.ok);

/* ------------------------------------------------------------------------------------------ */
/* The second operator's timeline                                                              */
/* ------------------------------------------------------------------------------------------ */

export type EventKind =
  | "imported"
  | "created"
  | "submitted"
  | "approved"
  | "rejected"
  | "scheduled"
  | "withdrawn";

export interface VersionEvent {
  kind: EventKind;
  /** The operator's user id (the screen turns it into a name when the roster says it). */
  by: string | null;
  at: string;
  /** The reason typed with the step; a sent version's note. */
  reason: string | null;
}

const HISTORY_KIND: Readonly<Record<string, EventKind>> = {
  imported: "imported",
  created: "created",
  submit: "submitted",
  approve: "approved",
  reject: "rejected",
  schedule: "scheduled",
  cancel: "withdrawn",
};

/**
 * What happened to one version, newest first: from the version's own stamps (who sent, approved,
 * scheduled it, and when) and the change history for the rest (the reason typed, a rejection, a
 * withdrawal).
 */
export function versionEvents(
  version: CatalogueVersion,
  history: readonly WebsiteChange[] | undefined,
): VersionEvent[] {
  const mine = (history ?? []).filter((h) => h.version === version.version);
  const latest = (kind: EventKind) =>
    mine.filter((h) => HISTORY_KIND[h.action] === kind).sort((a, b) => b.at.localeCompare(a.at))[0];
  const out: VersionEvent[] = [];
  const created = latest("imported") ?? latest("created");
  out.push({
    kind: created
      ? (HISTORY_KIND[created.action] ?? "created")
      : version.basedOn === null
        ? "imported"
        : "created",
    by: created?.actorUserId ?? version.createdBy,
    at: created?.at ?? version.createdAt,
    reason: null,
  });
  if (version.submittedAt)
    out.push({
      kind: "submitted",
      by: version.submittedBy,
      at: version.submittedAt,
      reason: version.note,
    });
  if (version.approvedAt)
    out.push({
      kind: "approved",
      by: version.approvedBy,
      at: version.approvedAt,
      reason: latest("approved")?.reason ?? null,
    });
  const rejected = latest("rejected");
  if (rejected)
    out.push({
      kind: "rejected",
      by: rejected.actorUserId,
      at: rejected.at,
      reason: version.rejectionReason ?? rejected.reason,
    });
  if (version.scheduledAt)
    out.push({
      kind: "scheduled",
      by: version.scheduledBy,
      at: version.scheduledAt,
      reason: latest("scheduled")?.reason ?? null,
    });
  const withdrawn = latest("withdrawn");
  if (withdrawn)
    out.push({
      kind: "withdrawn",
      by: withdrawn.actorUserId,
      at: withdrawn.at,
      reason: withdrawn.reason,
    });
  return out.sort((a, b) => b.at.localeCompare(a.at));
}
