import {
  parseIsoDateTime,
  QUOTE_KINDS,
  QUOTE_NEXT,
  type QuoteKind,
  type QuoteStatus,
  type QuoteTotals,
  type SchedulingResource,
} from "@academorix/domain";
import { config } from "~encore/clients";

import { can, requirePermission } from "../../lib/authz";
import type { AuthData } from "../../lib/auth-data";
import { coded } from "../../lib/errors";
import { idempotencyActor } from "../../lib/idempotency";
import type { HireQuoteLineRecord, HireQuoteRecord } from "./entities";
import { resourcesOf, type Resource } from "./venues";

/*
 * Venue income, slice 2 (wave 6): what the terms and extras endpoints share. Every one of them starts with
 * `requireHireOn`: the flag `facilities.hireIncome` is off everywhere, and off means `not_found` before any read,
 * write or permission-dependent answer (so a caller learns nothing, not even that the feature exists).
 */

export const HIRE_FLAG = "facilities.hireIncome";

/**
 * The kinds of space an academy can hire out. A venue is a container (its halls, courts, pitches and pools are the
 * spaces), and a coach is a person's calendar, never a place.
 */
export const HIREABLE_KINDS: readonly SchedulingResource["kind"][] = [
  "hall",
  "court",
  "pitch",
  "pool",
  "lane",
];

export const isHireable = (r: Pick<SchedulingResource, "kind">): boolean =>
  HIREABLE_KINDS.includes(r.kind);

/** `not_found` while the flag is off for the caller's academy. A flag that cannot be read counts as off (fails closed). */
export async function requireHireOn(a: AuthData): Promise<void> {
  const on = await config.capabilityFlag({ key: HIRE_FLAG }, { authData: a }).then(
    (r) => r.on,
    () => false,
  );
  if (!on) throw coded.notFound("facilities_hire_not_available", "hiring out is not available");
}

/** A space the caller may see, or not_found (the same answer for another academy's id and for an id that never was). */
export function spaceOr404(
  all: Resource[],
  a: Parameters<typeof can>[0],
  spaceId: string,
): Resource {
  const r = all.find((x) => x.id === spaceId && x.kind !== "coach");
  if (!r || !can(a, "facilities.view", r.scopePath))
    throw coded.notFound("facilities_facility_not_found", "space not found");
  return r;
}

/** The op key every hire write uses in its idempotency scope. */
export const hireIdempotency = (a: AuthData & { tenantID: string }, op: string, key: string) => ({
  tenant: a.tenantID,
  actor: idempotencyActor(a),
  op,
  key,
});

// --- quotes (slice 3) ----------------------------------------------------------------------------------------------

/** The VAT rate of a quote, whole basis points: 0 to 25 percent (the academy's rate is the manager's to enter). */
export const VAT_RATE_MAX_BPS = 2500;
/** A quote stays open at most this long from the day it is made or replaced. */
export const QUOTE_VALID_MAX_DAYS = 90;
export const QUOTE_LINES_MAX = 50;
export const QUOTE_EXTRAS_MAX = 20;
export const LINE_NAME_MAX = 80;
export const QUOTE_STATUSES = Object.keys(QUOTE_NEXT) as QuoteStatus[];
/**
 * The most one line's unit price or amount, a quote's total and a deposit can be, integer minor units (AED 10,000,000.00):
 * every number a quote holds stays inside the columns' range, so an over-limit value is a coded refusal, never a database
 * error. The migration's CHECKs repeat the deposit and line-count limits.
 */
export const UNIT_MINOR_MAX = 1_000_000_000;
export const LINE_MINOR_MAX = 1_000_000_000;
export const QUOTE_TOTAL_MAX = 2_000_000_000;
export const DEPOSIT_MINOR_MAX = 1_000_000_000;
/** A hire window is at most this long (a tournament weekend, not a season). */
export const HIRE_WINDOW_MAX_HOURS = 24 * 14;

const DAY_MS = 86_400_000;

export interface HireQuoteExtraInput {
  extraId: string;
  /** How many (default 1): an hourly extra is priced hours x count. */
  count?: number;
}

export interface HireQuoteFreeLineInput {
  /** 1 to 80 characters, shown on the quote. Never put a person's details here. */
  name: string;
  /** More than 0, at most two decimals. */
  quantity: number;
  /** Integer minor units per unit. */
  unitMinor: number;
}

/** What a manager enters to make (or replace with) a quote. */
export interface HireQuoteInput {
  /** hire | sponsorship | group_deal | other */
  kind: string;
  /** A hire: the space (required). Other kinds: the space it concerns, if any. */
  spaceId?: string;
  /** A hire: the window (ISO date-times). */
  start?: string;
  end?: string;
  /** A hire: the extras chosen (active, offered on the space). */
  extras?: HireQuoteExtraInput[];
  /** Other kinds: the lines (the server computes each amount). */
  lines?: HireQuoteFreeLineInput[];
  /**
   * The academy's VAT rate in basis points (0 to 2500): taken from the request because facilities does not read the
   * academy's invoicing country (commerce's tax regime lives behind tenancy); the screen sends the regime's rate.
   */
  vatRateBps: number;
  /** Other kinds only (0 to 10000, default 5000); a hire is always paid in full (10000). */
  payToConfirmBps?: number;
  /** ISO date-time: open until then (in the future, at most 90 days ahead). */
  validUntil: string;
  hirerName: string;
  hirerOrganisation?: string;
  hirerEmail: string;
  hirerPhone?: string;
  /** "Will anyone under 18 take part?" Yes: the request goes to the academy for approval and no deposit is taken. */
  minorsTakePart: boolean;
}

export interface QuoteLineWire {
  /** "space.peak", "space.off_peak", "extra:<id>", or "line:<n>" with a name on the line. */
  key: string;
  quantity: number;
  unitMinor: number;
  amountMinor: number;
  /** Other kinds only. */
  name?: string;
}

export interface QuoteTotalsWire {
  subtotalMinor: number;
  netMinor: number;
  vatMinor: number;
  totalMinor: number;
  depositMinor: number;
  payToConfirmMinor: number;
  dueNowMinor: number;
}

export interface HireQuoteWire {
  id: string;
  /** QT-2026-0047 */
  number: string;
  kind: string;
  /** draft | sent | viewed | accepted | declined | expired | replaced */
  status: string;
  spaceId: string | null;
  start: string | null;
  end: string | null;
  lines: QuoteLineWire[];
  /** included (a hire) | added (a sponsorship, a group deal, other) */
  vatMode: string;
  vatRateBps: number;
  depositMinor: number;
  payToConfirmBps: number;
  totals: QuoteTotalsWire;
  currency: string;
  validUntil: string;
  hirerName: string;
  hirerOrganisation: string | null;
  hirerEmail: string;
  hirerPhone: string | null;
  minorsTakePart: boolean;
  /** True when the request goes to the academy for approval (anyone under 18 takes part): nothing is charged. */
  needsApproval: boolean;
  /** The quote that replaced this one, when it was. */
  replacedBy: string | null;
  /** Set when a quote is made or replaced: where the request goes (`hireRoute`: book_pay | quote | contact | approval). */
  route?: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export function quoteWire(row: HireQuoteRecord, route?: string): HireQuoteWire {
  const t: QuoteTotals = row.totals;
  return {
    id: row.id,
    number: row.number,
    kind: row.kind,
    status: row.status,
    spaceId: row.spaceId ?? null,
    start: row.startsAt?.toISOString() ?? null,
    end: row.endsAt?.toISOString() ?? null,
    lines: row.lines.map((l) => ({
      key: l.key,
      quantity: l.quantity,
      unitMinor: l.unitMinor,
      amountMinor: l.amountMinor,
      ...(l.name !== undefined ? { name: l.name } : {}),
    })),
    vatMode: row.vatMode,
    vatRateBps: row.vatRateBps,
    depositMinor: row.depositMinor,
    payToConfirmBps: row.payToConfirmBps,
    totals: {
      subtotalMinor: t.subtotalMinor,
      netMinor: t.netMinor,
      vatMinor: t.vatMinor,
      totalMinor: t.totalMinor,
      depositMinor: t.depositMinor,
      payToConfirmMinor: t.payToConfirmMinor,
      dueNowMinor: t.dueNowMinor,
    },
    currency: row.currency,
    validUntil: row.validUntil.toISOString(),
    hirerName: row.hirerName,
    hirerOrganisation: row.hirerOrganisation ?? null,
    hirerEmail: row.hirerEmail,
    hirerPhone: row.hirerPhone ?? null,
    minorsTakePart: row.minorsTakePart,
    needsApproval: row.minorsTakePart,
    replacedBy: row.replacedBy ?? null,
    ...(route ? { route } : {}),
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Quotes are for `facilities.manage` staff only. A caller who manages nowhere (front desk, coach, family) is refused
 * before anything is read; the exact check at a space's (or the academy's) scope follows where the quote is known.
 * Answers the academy's spaces, which the callers need next.
 */
export async function requireQuoteManager(a: AuthData): Promise<Resource[]> {
  const all = await resourcesOf();
  if (
    !can(a, "facilities.manage", null) &&
    !all.some((r) => r.kind !== "coach" && can(a, "facilities.manage", r.scopePath))
  )
    requirePermission(a, "facilities.manage", null);
  return all;
}

/** A quote of a space is managed at that space's scope; one without a space (a sponsorship) at the academy level. */
export const quoteManageable = (a: AuthData, row: Pick<HireQuoteRecord, "spaceId" | "scopePath">) =>
  can(a, "facilities.manage", row.spaceId ? row.scopePath : null);

export const quoteNotFound = () =>
  coded.notFound("facilities_hire_quote_not_found", "quote not found");

export const quoteStale = () =>
  coded.aborted(
    "facilities_hire_quote_changed_while_you_were",
    "this quote changed while you were editing: reload and try again",
  );

const invalid = (message: string) =>
  coded.invalidArgument("facilities_hire_quote_invalid", message);

/** The hirer's details, trimmed and checked. Personal data: never logged, audited or put in an error message. */
function cleanHirer(input: HireQuoteInput) {
  const name = typeof input.hirerName === "string" ? input.hirerName.trim() : "";
  if (!name || name.length > 120)
    throw coded.invalidArgument(
      "facilities_hire_quote_hirer_invalid",
      "give the hirer's name, 1 to 120 characters",
    );
  const email = typeof input.hirerEmail === "string" ? input.hirerEmail.trim() : "";
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw coded.invalidArgument(
      "facilities_hire_quote_hirer_invalid",
      "give the hirer's email address, like name@example.com",
    );
  const org = input.hirerOrganisation == null ? "" : String(input.hirerOrganisation).trim();
  if (org.length > 120)
    throw coded.invalidArgument(
      "facilities_hire_quote_hirer_invalid",
      "keep the organisation name under 120 characters",
    );
  const phone = input.hirerPhone == null ? "" : String(input.hirerPhone).trim();
  if (phone && !/^\+?[0-9 ()\-.]{5,30}$/.test(phone))
    throw coded.invalidArgument(
      "facilities_hire_quote_hirer_invalid",
      "give the hirer's phone number with digits only (5 to 30 characters), or leave it out",
    );
  return {
    hirerName: name,
    hirerOrganisation: org || null,
    hirerEmail: email,
    hirerPhone: phone || null,
  };
}

/** The lines of a sponsorship, group deal or other quote: the server computes each amount (rounded once per line). */
function cleanFreeLines(raw: unknown): HireQuoteLineRecord[] {
  const lines = Array.isArray(raw) ? (raw as HireQuoteFreeLineInput[]) : [];
  if (lines.length < 1 || lines.length > QUOTE_LINES_MAX)
    throw coded.invalidArgument(
      "facilities_hire_quote_lines_invalid",
      `a quote needs 1 to ${QUOTE_LINES_MAX} lines`,
    );
  return lines.map((l, i) => {
    const name = typeof l?.name === "string" ? l.name.trim() : "";
    if (!name || name.length > LINE_NAME_MAX)
      throw coded.invalidArgument(
        "facilities_hire_quote_lines_invalid",
        `line ${i + 1} needs a name of 1 to ${LINE_NAME_MAX} characters`,
      );
    const q = l.quantity;
    if (
      typeof q !== "number" ||
      !Number.isFinite(q) ||
      q <= 0 ||
      q > 100_000 ||
      Math.round(q * 100) / 100 !== q
    )
      throw coded.invalidArgument(
        "facilities_hire_quote_lines_invalid",
        `line ${i + 1} needs a quantity above 0 with at most two decimals`,
      );
    const u = l.unitMinor;
    if (!Number.isSafeInteger(u) || u < 0 || u > UNIT_MINOR_MAX)
      throw coded.invalidArgument(
        "facilities_hire_quote_lines_invalid",
        `line ${i + 1} needs a unit price as a whole amount of at least 0`,
      );
    const amountMinor = Math.round(q * u);
    if (amountMinor > LINE_MINOR_MAX)
      throw coded.invalidArgument(
        "facilities_hire_quote_lines_invalid",
        `line ${i + 1} is too large: split it into smaller lines`,
      );
    return { key: `line:${i + 1}`, name, quantity: q, unitMinor: u, amountMinor };
  });
}

/** Every amount a quote holds is inside the limits (hire lines come from prices and extras, so they are checked too). */
export function checkQuoteAmounts(
  lines: readonly { amountMinor: number }[],
  totals: { totalMinor: number; dueNowMinor: number },
): void {
  if (
    lines.some((l) => l.amountMinor > LINE_MINOR_MAX) ||
    totals.totalMinor > QUOTE_TOTAL_MAX ||
    totals.dueNowMinor > QUOTE_TOTAL_MAX
  )
    throw coded.invalidArgument(
      "facilities_hire_quote_lines_invalid",
      "this quote is too large: keep each line under 10,000,000.00 and the total under 20,000,000.00",
    );
}

export interface CheckedQuoteInput {
  kind: QuoteKind;
  vatRateBps: number;
  payToConfirmBps: number;
  validUntil: Date;
  minorsTakePart: boolean;
  hirer: ReturnType<typeof cleanHirer>;
  /** Other kinds only. */
  freeLines: HireQuoteLineRecord[] | null;
}

/**
 * Everything about a quote that needs no read: the kind, the VAT rate, the share paid to confirm, the validity, the
 * hirer and (other kinds) the lines. The hire's own parts (space, window, extras) are checked against the stored terms by
 * the caller. A hire is always paid in full; sending `payToConfirmBps` other than 10000 on a hire is refused, not ignored.
 */
export function checkQuoteInput(input: HireQuoteInput, now: Date): CheckedQuoteInput {
  const kind = input.kind as QuoteKind;
  if (!QUOTE_KINDS.includes(kind))
    throw invalid("a quote is a hire, a sponsorship, a group deal or other");
  if (
    !Number.isInteger(input.vatRateBps) ||
    input.vatRateBps < 0 ||
    input.vatRateBps > VAT_RATE_MAX_BPS
  )
    throw coded.invalidArgument(
      "facilities_hire_quote_vat_rate_invalid",
      "the VAT rate is a whole number of basis points from 0 to 2500 (0% to 25%)",
    );
  let payToConfirmBps = kind === "hire" ? 10_000 : 5_000;
  if (input.payToConfirmBps !== undefined && input.payToConfirmBps !== null) {
    const v = input.payToConfirmBps;
    if (!Number.isInteger(v) || v < 0 || v > 10_000 || (kind === "hire" && v !== 10_000))
      throw coded.invalidArgument(
        "facilities_hire_quote_invalid",
        kind === "hire"
          ? "a hire is paid in full to confirm: leave the share out or send 10000"
          : "the share paid to confirm is a whole number of basis points from 0 to 10000",
      );
    payToConfirmBps = v;
  }
  if (typeof input.minorsTakePart !== "boolean")
    throw invalid("say whether anyone under 18 will take part");
  let validUntil: Date;
  try {
    validUntil = new Date(parseIsoDateTime(input.validUntil, "validUntil"));
  } catch {
    throw coded.invalidArgument(
      "facilities_hire_quote_validity_invalid",
      "validUntil must be an ISO date-time like 2026-12-01T18:00:00Z",
    );
  }
  if (validUntil.getTime() <= now.getTime())
    throw coded.invalidArgument(
      "facilities_hire_quote_validity_invalid",
      "a quote must stay open until a time in the future",
    );
  if (validUntil.getTime() > now.getTime() + QUOTE_VALID_MAX_DAYS * DAY_MS)
    throw coded.invalidArgument(
      "facilities_hire_quote_validity_invalid",
      `a quote can stay open for ${QUOTE_VALID_MAX_DAYS} days at most`,
    );
  const hirer = cleanHirer(input);
  if (kind === "hire") {
    if (input.lines !== undefined && input.lines !== null && input.lines.length > 0)
      throw invalid(
        "a hire's lines come from the space's prices and the extras: send extras, not lines",
      );
    return {
      kind,
      vatRateBps: input.vatRateBps,
      payToConfirmBps,
      validUntil,
      minorsTakePart: input.minorsTakePart,
      hirer,
      freeLines: null,
    };
  }
  if (input.start != null || input.end != null || (input.extras != null && input.extras.length > 0))
    throw invalid("a window and extras belong to a hire: this kind of quote has lines");
  return {
    kind,
    vatRateBps: input.vatRateBps,
    payToConfirmBps,
    validUntil,
    minorsTakePart: input.minorsTakePart,
    hirer,
    freeLines: cleanFreeLines(input.lines),
  };
}
