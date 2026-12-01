import { newPublicId, withTenant } from "@academorix/db";
import {
  canMoveQuote,
  effectivePricing,
  formatQuoteNumber,
  hireQuoteLines,
  hireRoute,
  isHireEnding,
  packageDeposit,
  packageEnd,
  packageQuoteLines,
  providerAmountProblem,
  providerStepMinor,
  parseIsoDateTime,
  pathDepth,
  quoteExpired,
  quoteTotals,
  roundToStepMinor,
  windowProblem,
  type HireEnding,
  type HireExtra,
  type HireQuoteLine,
  type QuoteStatus,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Query } from "encore.dev/api";

import type { AuthData } from "#lib/auth-data";
import { can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent } from "#lib/idempotency";
import { recordAudit } from "../../facilities/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { loadCtx, lock } from "../../facilities/actions/endpoints.action";
import {
  HireExtraRow,
  HireQuoteRow,
  HireTermsRow,
  type HirePackageSaleRecord,
  type HireQuoteLineRecord,
  type HireQuoteRecord,
} from "../../../database/entities/entities";
import { gate, moneyGate } from "../../facilities/functions/gate.function";
import {
  extraOf,
  insertSale,
  packageForQuote,
  payLinkOpenRefusal,
  requirePackagesOn,
  saleLocksQuote,
  salesFor,
} from "../../venues/functions/hire-packages";
import {
  checkQuoteAmounts,
  checkQuoteInput,
  DEPOSIT_MINOR_MAX,
  HIRE_WINDOW_MAX_HOURS,
  hireIdempotency,
  QUOTE_EXTRAS_MAX,
  QUOTE_STATUSES,
  academyRootPath,
  quoteManageable,
  quoteNotFound,
  quoteStale,
  quoteWire,
  requireHireOn,
  requireQuoteManager,
  spaceOr404,
  type CheckedQuoteInput,
  type HireQuoteInput,
  type HireQuoteWire,
} from "../functions/hire-shared.function";
import { calendarYear } from "../functions/hire-calendar.function";
import { noteHirerTenant } from "../../venues/functions/hire-contact-retention";
import { academyTaxRounding, academyVat, type AcademyVat } from "../functions/hire-tax.function";
import { getOrm } from "../../../database/orm";
import {
  readFacilitySettings,
  readQuoteValidMaxDays,
} from "../../bookings/services/settings.service";
import { actorIdOf, supportReason, type Resource } from "../../facilities/actions/venues.action";

/*
 * Venue income, slice 3 (wave 6; flag `facilities.hireIncome`, off everywhere): quotes, the manager's side only. A quote
 * is one document for a hire (a space, a window, its extras), a sponsorship, a group deal or another one-off, numbered
 * QT-<year>-NNNN per academy and year. Every endpoint is `facilities.manage` (at the space's scope; a quote with no
 * space at the academy level) and starts with `requireHireOn`. The pure rules are the domain package's
 * (`hireQuoteLines`, `quoteTotals`, `canMoveQuote`, `formatQuoteNumber`, `quoteExpired`, `windowProblem`, `hireRoute`);
 * nothing here re-implements them. Money is integer minor units. No public endpoint, no payment, no booking: the
 * hirer's side (view, accept, pay) is slice 4.
 *
 * VAT: a hire is VAT included, any other kind VAT added. The rate is the academy's own, never the manager's: the
 * server reads it from the academy's invoicing entity at the quote's scope (`academyVat`, the regime commerce applies
 * to an invoice; 0 while the entity is not yet registered for VAT) and a quote is refused when the academy has no
 * invoicing entity. A replacement is a new document, so it re-reads the rate. The number's year is the academy's
 * calendar year in its own time zone, not the UTC year. A hire's deposit is the space's `depositMinor`, only while `facilities.hireDeposits` is
 * on for the academy and only when nobody under 18 takes part (that request goes to the academy for approval and
 * nothing is charged: `hireRoute` answers "approval"). A quote's own validity is the one clock: a sent or viewed
 * quote read after its `validUntil` becomes `expired` on that read (no scheduled job).
 *
 * The hirer's name, organisation, email and phone are personal data: managers only, kept with the quote, erased with
 * the academy. The audit records ids, the kind, status words, the number and the total, never a hirer's detail and never
 * a line's free-text name.
 */

/** Statuses a manager can set by hand: viewed / accepted are the hirer's (slice 4), replaced is `replaceHireQuote`. */
const SETTABLE = ["sent", "declined", "expired"] as const;
type Settable = (typeof SETTABLE)[number];

const LIST_LIMIT = 100;
/** The rows read per page before the manage filter (a sent quote past its validity is settled first). */
const LIST_SCAN = 500;
/** Pages read at most, so a list never scans more than LIST_SCAN x LIST_PAGES rows (the newest first). */
const LIST_PAGES = 20;

/** The next number of the academy's year series, taken in the insert's own transaction (gapless, never shared). */
async function nextQuoteNumber(em: EntityManager, year: number): Promise<string> {
  const rows = await em.execute<{ last: number }[]>(
    `INSERT INTO hire_quote_counters (tenant_id, year, last)
     VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, 1)
     ON CONFLICT (tenant_id, year) DO UPDATE SET last = hire_quote_counters.last + 1
     RETURNING last`,
    [year],
  );
  return formatQuoteNumber(year, Number(rows[0]!.last));
}

/** Where a quote without a space sits: the shallowest space or venue the caller manages (the scope columns are required). */
function anchorWithoutSpace(all: Resource[], a: AuthData): Resource {
  const mine = all
    .filter((r) => r.kind !== "coach" && can(a, "facilities.manage", r.scopePath))
    .sort((x, y) => pathDepth(x.scopePath) - pathDepth(y.scopePath) || x.id.localeCompare(y.id));
  if (!mine[0])
    throw coded.failedPrecondition(
      "facilities_hire_needs_a_space_first",
      "add a venue or space you manage before making a quote",
    );
  return mine[0];
}

interface Priced {
  spaceId: string | null;
  startsAt: Date | null;
  endsAt: Date | null;
  lines: HireQuoteLineRecord[];
  vatMode: "included" | "added";
  depositMinor: number;
  totals: ReturnType<typeof quoteTotals>;
  /** The academy's own rate (`academyVat`) the totals were made with. */
  vat: AcademyVat;
  /** The calendar year of the number: now in the zone the academy's facilities are priced in (one zone for the quote). */
  year: number;
  currency: string;
  scopeId: string;
  scopePath: string;
  /** `hireRoute`: where the request goes. */
  route: string;
  /** A quote made from an events and parties package (ACA-1498): what its sale row records. */
  sale?: { packageId: string; packageVersion: number; guests: number };
}

/** The extras chosen for a hire or added to a package: active and offered on this space (empty list = every space). */
async function pickExtras(
  em: EntityManager,
  input: HireQuoteInput,
  space: Resource,
): Promise<{ extra: HireExtra; count: number }[]> {
  const chosen = Array.isArray(input.extras) ? input.extras : [];
  if (chosen.length > QUOTE_EXTRAS_MAX)
    throw coded.invalidArgument(
      "facilities_hire_quote_extra_unavailable",
      `a hire can carry ${QUOTE_EXTRAS_MAX} extras at most`,
    );
  const ids = chosen.map((x) => x?.extraId);
  if (new Set(ids).size !== ids.length)
    throw coded.invalidArgument(
      "facilities_hire_quote_extra_unavailable",
      "each extra can be added once: raise its count instead",
    );
  const catalogue = chosen.length ? await em.find(HireExtraRow, { active: true }) : [];
  return chosen.map((x) => {
    const row = catalogue.find((e) => e.id === x?.extraId);
    const count = x?.count ?? 1;
    if (!row || (row.spaceIds.length > 0 && !row.spaceIds.includes(space.id)))
      throw coded.invalidArgument(
        "facilities_hire_quote_extra_unavailable",
        "an extra you chose is not offered on this space: choose from the extras switched on for it",
      );
    if (!Number.isInteger(count) || count < 1 || count > 100)
      throw coded.invalidArgument(
        "facilities_hire_quote_extra_unavailable",
        "an extra's count is a whole number from 1 to 100",
      );
    return { extra: extraOf(row), count };
  });
}

/** The hire's own parts, read against the stored terms, the space's price and the extras on offer. */
async function priceHire(
  em: EntityManager,
  a: AuthData & { tenantID: string },
  all: Resource[],
  input: HireQuoteInput,
  c: CheckedQuoteInput,
  now: Date,
): Promise<Priced> {
  if (typeof input.spaceId !== "string" || !input.spaceId)
    throw coded.invalidArgument(
      "facilities_hire_quote_space_invalid",
      "choose the space that is being hired",
    );
  const space = spaceOr404(all, a, input.spaceId);
  requirePermission(a, "facilities.manage", space.scopePath);
  let start: string;
  let end: string;
  try {
    start = parseIsoDateTime(input.start, "start");
    end = parseIsoDateTime(input.end, "end");
  } catch {
    throw coded.invalidArgument(
      "facilities_hire_quote_window_invalid",
      "give the start and end as ISO date-times like 2026-12-01T18:00:00Z",
    );
  }
  const startsAt = new Date(start);
  const endsAt = new Date(end);
  if (endsAt.getTime() <= startsAt.getTime())
    throw coded.invalidArgument(
      "facilities_hire_quote_window_invalid",
      "the end must be after the start",
    );
  if (endsAt.getTime() - startsAt.getTime() > HIRE_WINDOW_MAX_HOURS * 3_600_000)
    throw coded.invalidArgument(
      "facilities_hire_quote_window_invalid",
      `a hire can last ${HIRE_WINDOW_MAX_HOURS} hours at most: quote a longer use as a recurring hire`,
    );
  const terms = await em.findOne(HireTermsRow, { resourceId: space.id });
  if (!terms)
    throw coded.failedPrecondition(
      "facilities_hire_quote_space_not_for_hire",
      "this space is not for hire: set its hire terms first",
    );
  const problem = windowProblem(
    {
      ending: terms.ending as HireEnding,
      minMinutes: terms.minMinutes,
      ...(terms.maxMinutes == null ? {} : { maxMinutes: terms.maxMinutes }),
      leadMinHours: terms.leadMinHours,
      leadMaxDays: terms.leadMaxDays,
    },
    now.toISOString(),
    startsAt.toISOString(),
    endsAt.toISOString(),
  );
  if (problem) throw coded.invalidArgument("facilities_hire_quote_window_invalid", problem);

  // The extras chosen: active and offered on this space (an empty list of spaces = every space for hire).
  const picked = await pickExtras(em, input, space);

  // The space's price (inherited from its venue when it has none of its own), the academy's zone and the deposit switch.
  const ctx = await loadCtx(em, a, startsAt, endsAt);
  const pricing = effectivePricing(space.id, ctx.resources, ctx.profiles).pricing;
  if (!pricing)
    throw coded.failedPrecondition(
      "facilities_this_space_has_no_price_yet",
      "this space has no price yet: set its price before quoting it",
    );
  const built = hireQuoteLines({
    pricing,
    start: startsAt.toISOString(),
    end: endsAt.toISOString(),
    timeZone: ctx.timeZone,
    extras: picked,
  });
  const lines: HireQuoteLineRecord[] = built.lines.map((l: HireQuoteLine) => ({ ...l }));
  // The deposit moves money: only while the capability is on, and never when the request goes for approval.
  const depositMinor = ctx.depositsOn && !c.minorsTakePart ? (pricing.depositMinor ?? 0) : 0;
  if (depositMinor > DEPOSIT_MINOR_MAX)
    throw coded.failedPrecondition(
      "facilities_hire_quote_invalid",
      "this space's deposit is too large to quote: lower it in the space's prices",
    );
  // The deposit is charged by card as it stands: in a three-decimal currency it must end in 0 (never rounded for you).
  const depositProblem = providerAmountProblem(depositMinor, pricing.currency);
  if (depositProblem)
    throw coded.failedPrecondition(
      "facilities_hire_quote_invalid",
      `this space's deposit cannot be charged as set: ${depositProblem}`,
    );
  const vat = await academyVat(a, space.scopePath, now);
  const rounding = await academyTaxRounding(a);
  const totals = quoteTotals({
    vat: { mode: "included", rateBps: vat.rateBps },
    currency: pricing.currency,
    lines,
    depositMinor,
    payToConfirmBps: c.payToConfirmBps,
    rounding,
  });
  checkQuoteAmounts(lines, totals);
  return {
    spaceId: space.id,
    startsAt,
    endsAt,
    lines,
    vatMode: "included",
    depositMinor,
    totals,
    vat,
    year: calendarYear(now, ctx.timeZone),
    currency: pricing.currency,
    scopeId: space.branchScopeId,
    scopePath: space.scopePath,
    route: hireRoute({
      ending: terms.ending as HireEnding,
      hirerIsAdult: true,
      minorsTakePart: c.minorsTakePart,
    }),
  };
}

/**
 * A hire made from an events and parties package (ACA-1498): the space is one of the package's, the window starts when
 * asked and lasts the package's length (checked against the space's hire terms like any hire), the price is the stored
 * package's (VAT included) with the extras it includes at 0 and `extras` as add-ons at the catalogue's price. Nothing in
 * the request sets an amount. The deposit is the package's own or the space's, on the hire's rule.
 */
async function pricePackage(
  em: EntityManager,
  a: AuthData & { tenantID: string },
  all: Resource[],
  input: HireQuoteInput,
  c: CheckedQuoteInput,
  now: Date,
): Promise<Priced> {
  if (typeof input.spaceId !== "string" || !input.spaceId)
    throw coded.invalidArgument(
      "facilities_hire_quote_space_invalid",
      "choose the space the package is held in",
    );
  const space = spaceOr404(all, a, input.spaceId);
  requirePermission(a, "facilities.manage", space.scopePath);
  const pkg = await packageForQuote(em, a, input.packageId);
  if (!pkg.spaceIds.includes(space.id))
    throw coded.invalidArgument(
      "facilities_package_space_invalid",
      "this package is not held in that space: choose one of its spaces",
    );
  const guests = input.guests;
  if (
    typeof guests !== "number" ||
    !Number.isInteger(guests) ||
    guests < 1 ||
    guests > pkg.maxGuests
  )
    throw coded.invalidArgument(
      "facilities_package_guests_invalid",
      `say how many guests: a whole number from 1 to ${pkg.maxGuests}`,
    );
  let start: string;
  try {
    start = parseIsoDateTime(input.start, "start");
  } catch {
    throw coded.invalidArgument(
      "facilities_hire_quote_window_invalid",
      "give the start as an ISO date-time like 2026-12-01T18:00:00Z",
    );
  }
  const startsAt = new Date(start);
  const endsAt = new Date(packageEnd(startsAt.toISOString(), pkg.durationMinutes));
  if (input.end !== undefined && input.end !== null && input.end !== "") {
    let end: string;
    try {
      end = parseIsoDateTime(input.end, "end");
    } catch {
      throw coded.invalidArgument(
        "facilities_hire_quote_window_invalid",
        "give the end as an ISO date-time, or leave it out",
      );
    }
    if (new Date(end).getTime() !== endsAt.getTime())
      throw coded.invalidArgument(
        "facilities_hire_quote_window_invalid",
        `this package lasts ${pkg.durationMinutes} minutes: leave the end out or send exactly that`,
      );
  }
  const terms = await em.findOne(HireTermsRow, { resourceId: space.id });
  if (!terms || !isHireEnding(terms.ending))
    throw coded.failedPrecondition(
      "facilities_hire_quote_space_not_for_hire",
      "this space is not for hire: set its hire terms first",
    );
  const problem = windowProblem(
    {
      ending: terms.ending,
      minMinutes: terms.minMinutes,
      ...(terms.maxMinutes == null ? {} : { maxMinutes: terms.maxMinutes }),
      leadMinHours: terms.leadMinHours,
      leadMaxDays: terms.leadMaxDays,
    },
    now.toISOString(),
    startsAt.toISOString(),
    endsAt.toISOString(),
  );
  if (problem) throw coded.invalidArgument("facilities_hire_quote_window_invalid", problem);
  const addOns = await pickExtras(em, input, space);
  // The extras the package includes: still switched on and offered on this space, or the package needs updating.
  const includedRows = pkg.included.length
    ? await em.find(HireExtraRow, { id: { $in: pkg.included.map((x) => x.extraId) } })
    : [];
  const included = pkg.included.map((x) => {
    const row = includedRows.find((r) => r.id === x.extraId);
    if (!row || !row.active || (row.spaceIds.length > 0 && !row.spaceIds.includes(space.id)))
      throw coded.failedPrecondition(
        "facilities_package_extra_invalid",
        "an extra this package includes is no longer offered on this space: update the package",
      );
    return { extra: extraOf(row), count: x.count };
  });
  const ctx = await loadCtx(em, a, startsAt, endsAt);
  const pricing = effectivePricing(space.id, ctx.resources, ctx.profiles).pricing;
  let lines: HireQuoteLineRecord[];
  try {
    lines = packageQuoteLines({
      packageId: pkg.id,
      priceMinor: pkg.priceMinor,
      durationMinutes: pkg.durationMinutes,
      currency: pkg.currency,
      included,
      addOns,
    }).map((l: HireQuoteLine) => ({ ...l }));
  } catch (e) {
    throw coded.invalidArgument(
      "facilities_hire_quote_lines_invalid",
      e instanceof Error ? e.message : "this package can't be quoted as it stands",
    );
  }
  const depositMinor = packageDeposit({
    depositsOn: ctx.depositsOn,
    minorsTakePart: c.minorsTakePart,
    packageDepositMinor: pkg.depositMinor ?? null,
    spaceDepositMinor: pricing?.depositMinor,
  });
  if (depositMinor > DEPOSIT_MINOR_MAX)
    throw coded.failedPrecondition(
      "facilities_hire_quote_invalid",
      "this deposit is too large to quote: lower it on the package or the space",
    );
  const depositProblem = providerAmountProblem(depositMinor, pkg.currency);
  if (depositProblem)
    throw coded.failedPrecondition(
      "facilities_hire_quote_invalid",
      `this deposit cannot be charged as set: ${depositProblem}`,
    );
  const vat = await academyVat(a, space.scopePath, now);
  const rounding = await academyTaxRounding(a);
  const totals = quoteTotals({
    vat: { mode: "included", rateBps: vat.rateBps },
    currency: pkg.currency,
    lines,
    depositMinor,
    payToConfirmBps: c.payToConfirmBps,
    rounding,
  });
  checkQuoteAmounts(lines, totals);
  return {
    spaceId: space.id,
    startsAt,
    endsAt,
    lines,
    vatMode: "included",
    depositMinor,
    totals,
    vat,
    year: calendarYear(now, ctx.timeZone),
    currency: pkg.currency,
    scopeId: space.branchScopeId,
    scopePath: space.scopePath,
    // a package is sold by quote; anyone under 18 taking part sends it to the academy for approval
    route: hireRoute({ ending: "quote", hirerIsAdult: true, minorsTakePart: c.minorsTakePart }),
    sale: { packageId: pkg.id, packageVersion: pkg.version, guests },
  };
}

/** A sponsorship, group deal or other: free lines, VAT added, no deposit; it may name a space it concerns. */
async function priceOther(
  em: EntityManager,
  a: AuthData & { tenantID: string },
  all: Resource[],
  input: HireQuoteInput,
  c: CheckedQuoteInput,
  now: Date,
): Promise<Priced> {
  let anchor: Resource;
  if (input.spaceId != null && input.spaceId !== "") {
    anchor = spaceOr404(all, a, String(input.spaceId));
    requirePermission(a, "facilities.manage", anchor.scopePath);
  } else {
    // a quote with no space is managed at the academy's root, never at a `null` scope (which any one branch's manager passes)
    requirePermission(a, "facilities.manage", await academyRootPath());
    anchor = anchorWithoutSpace(all, a);
  }
  const { currency } = await readFacilitySettings(em, a.tenantID);
  // each line's amount is on the currency's card step (KWD / BHD / OMR end in 0), so the lines add up to the subtotal
  const step = providerStepMinor(currency);
  const lines = c.freeLines!.map((l) => ({
    ...l,
    amountMinor: roundToStepMinor(l.amountMinor, step),
  }));
  const vat = await academyVat(a, anchor.scopePath, now);
  const rounding = await academyTaxRounding(a);
  const totals = quoteTotals({
    vat: { mode: "added", rateBps: vat.rateBps },
    currency,
    lines,
    depositMinor: 0,
    payToConfirmBps: c.payToConfirmBps,
    rounding,
  });
  checkQuoteAmounts(lines, totals);
  // a quote with no space has no booking window: the academy's zone is read the way a hire's is
  const zone = (await loadCtx(em, a, now, new Date(now.getTime() + 60_000))).timeZone;
  return {
    spaceId: input.spaceId ? anchor.id : null,
    startsAt: null,
    endsAt: null,
    lines,
    vatMode: "added",
    depositMinor: 0,
    totals,
    vat,
    year: calendarYear(now, zone),
    currency,
    scopeId: anchor.branchScopeId,
    scopePath: anchor.scopePath,
    // A quote is its own ending; anyone under 18 taking part still sends it to the academy for approval.
    route: hireRoute({ ending: "quote", hirerIsAdult: true, minorsTakePart: c.minorsTakePart }),
  };
}

const priceQuote = (
  em: EntityManager,
  a: AuthData & { tenantID: string },
  all: Resource[],
  input: HireQuoteInput,
  c: CheckedQuoteInput,
  now: Date,
) =>
  c.kind !== "hire"
    ? priceOther(em, a, all, input, c, now)
    : input.packageId != null
      ? pricePackage(em, a, all, input, c, now)
      : priceHire(em, a, all, input, c, now);

/** The new draft row (number taken from the academy's counter in this transaction). */
async function insertDraft(
  em: EntityManager,
  a: AuthData & { tenantID: string },
  priced: Priced,
  c: CheckedQuoteInput,
  now: Date,
): Promise<{ row: HireQuoteRecord; sale: HirePackageSaleRecord | null }> {
  // The academy's calendar year in the zone its facilities are priced in (a quote made just after midnight there is the new year's).
  const year = priced.year;
  // The academy now holds a hirer's contact: the daily retention job (hire-contact-retention.ts) visits it. Ids only.
  await noteHirerTenant(em);
  const number = await nextQuoteNumber(em, year);
  const row = em.create(HireQuoteRow, {
    id: newPublicId("hireQuote"),
    tenantId: a.tenantID,
    scopeId: priced.scopeId,
    scopePath: priced.scopePath,
    number,
    year,
    kind: c.kind,
    status: "draft",
    spaceId: priced.spaceId,
    startsAt: priced.startsAt,
    endsAt: priced.endsAt,
    lines: priced.lines,
    vatMode: priced.vatMode,
    vatRateBps: priced.vat.rateBps,
    depositMinor: priced.depositMinor,
    payToConfirmBps: c.payToConfirmBps,
    totals: priced.totals,
    currency: priced.currency,
    validUntil: c.validUntil,
    hirerName: c.hirer.hirerName,
    hirerOrganisation: c.hirer.hirerOrganisation,
    hirerEmail: c.hirer.hirerEmail,
    hirerPhone: c.hirer.hirerPhone,
    minorsTakePart: c.minorsTakePart,
    replacedBy: null,
    version: 1,
    createdBy: actorIdOf(a),
    updatedBy: actorIdOf(a),
    createdAt: now,
    updatedAt: now,
  });
  const sale = priced.sale ? insertSale(em, a, row, priced.sale, now) : null;
  await em.flush();
  return { row, sale };
}

/** A package quote also needs the packages flag and the money module (ACA-2235), before anything is read. */
async function requirePackageQuoteGates(
  a: AuthData & { tenantID: string },
  input: HireQuoteInput,
): Promise<void> {
  if (input.packageId === undefined || input.packageId === null) return;
  await requirePackagesOn(a);
  await moneyGate.requireModule("payments", a.tenantID);
}

export interface CreateHireQuoteRequest extends HireQuoteInput {
  idempotencyKey: string;
}

/**
 * Make a DRAFT quote. A hire needs the space, the window and the extras; the lines come from the space's prices and
 * the extras on offer, the window is checked against the space's hire terms (a space with no terms is refused).
 * `route` in the answer is where the request goes (`approval` when anyone under 18 takes part: no deposit, nothing charged).
 */
export const createHireQuote = api(
  { expose: true, auth: true, method: "POST", path: "/facilities/hire/quotes", sensitive: true },
  async (req: CreateHireQuoteRequest): Promise<HireQuoteWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireHireOn(a);
      await requirePackageQuoteGates(a, req);
      const all = await requireQuoteManager(a);
      return idempotent(
        idempotencyStore,
        hireIdempotency(a, "createHireQuote", req.idempotencyKey),
        async () => {
          const now = new Date();
          const c = checkQuoteInput(req, now, await readQuoteValidMaxDays(a.tenantID));
          const orm = await getOrm();
          const { out, scopePath, total } = await withTenant(orm, a, async (em) => {
            const priced = await priceQuote(em, a, all, req, c, now);
            const { row, sale } = await insertDraft(em, a, priced, c, now);
            return {
              out: quoteWire(row, priced.route, sale),
              scopePath: priced.scopePath,
              total: priced.totals.totalMinor,
            };
          });
          await recordAudit(a, a.tenantID, {
            action: "hire.quote_created",
            scopePath,
            target: { type: "hire_quote", id: out.id },
            changes: [
              { field: "number", after: out.number, class: "internal" },
              { field: "kind", after: out.kind, class: "internal" },
              { field: "status", after: out.status, class: "internal" },
              { field: "totalMinor", after: total, class: "internal" },
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

/**
 * A sent or viewed quote read after its validity is `expired` from that read on (the one clock; no scheduled job). Runs in
 * the reader's transaction; the version moves so a screen holding the old one reloads. Answers what it changed (for audit).
 */
async function settleExpired(
  em: EntityManager,
  a: AuthData,
  rows: HireQuoteRecord[],
  now: Date,
): Promise<{ id: string; scopePath: string; from: string; version: number }[]> {
  const changed: { id: string; scopePath: string; from: string; version: number }[] = [];
  // A package quote with a pay link out stays open for that link (ACA-1498): its own life ends the link, not a read.
  const sales = await salesFor(
    em,
    rows.map((r) => r.id),
  );
  for (const row of rows) {
    if (saleLocksQuote(sales.get(row.id))) continue;
    if (
      (row.status === "sent" || row.status === "viewed") &&
      quoteExpired(row.validUntil.toISOString(), now.toISOString())
    ) {
      const n = await em.nativeUpdate(
        HireQuoteRow,
        { id: row.id, version: row.version, status: row.status },
        { status: "expired", version: row.version + 1, updatedBy: actorIdOf(a), updatedAt: now },
      );
      if (n > 0)
        changed.push({
          id: row.id,
          scopePath: row.scopePath,
          from: row.status,
          version: row.version + 1,
        });
    }
  }
  return changed;
}

const auditExpired = (
  a: AuthData & { tenantID: string },
  changed: { id: string; scopePath: string; from: string; version: number }[],
) =>
  Promise.all(
    changed.map((x) =>
      recordAudit(a, a.tenantID, {
        action: "hire.quote_status",
        scopePath: x.scopePath,
        target: { type: "hire_quote", id: x.id },
        changes: [
          { field: "version", after: x.version, class: "public" },
          { field: "status", before: x.from, after: "expired", class: "internal" },
        ],
        reason: supportReason(a) ?? "validity passed",
      }),
    ),
  );

export interface ListHireQuotesRequest {
  /** One status: draft | sent | viewed | accepted | declined | expired | replaced. */
  status?: Query<string>;
  /** One kind: hire | sponsorship | group_deal | other. */
  kind?: Query<string>;
}

/** The newest quotes first (at most 100) the caller manages, with the hirer's contact (managers only). */
export const hireQuotes = api(
  { expose: true, auth: true, method: "GET", path: "/facilities/hire/quotes", sensitive: true },
  async (req: ListHireQuotesRequest): Promise<{ quotes: HireQuoteWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireHireOn(a);
      await requireQuoteManager(a);
      const root = await academyRootPath();
      if (req.status && !QUOTE_STATUSES.includes(req.status as QuoteStatus))
        throw coded.invalidArgument(
          "facilities_hire_quote_invalid",
          "status is draft, sent, viewed, accepted, declined, expired or replaced",
        );
      if (req.kind && !["hire", "sponsorship", "group_deal", "other"].includes(req.kind))
        throw coded.invalidArgument(
          "facilities_hire_quote_invalid",
          "kind is hire, sponsorship, group_deal or other",
        );
      const orm = await getOrm();
      const now = new Date();
      const { rows, sales, changed } = await withTenant(orm, a, async (em) => {
        // An overdue sent or viewed quote may be listed under "sent" a moment before it is settled: look at those too.
        const statuses =
          req.status && ["sent", "viewed", "expired"].includes(req.status)
            ? ["sent", "viewed", "expired"]
            : req.status
              ? [req.status]
              : null;
        // only the quotes the caller manages are ever read further, and so only those can be settled by this read: a
        // reader of a branch must not move the version of a quote they cannot manage
        // Pages are read newest first until enough quotes the caller manages are found or the rows run out: a
        // manager of one branch whose quotes are older than the newest LIST_SCAN rows still sees them.
        const find = async () => {
          const found: HireQuoteRecord[] = [];
          for (let page = 0; page < LIST_PAGES && found.length < LIST_LIMIT; page++) {
            const batch = await em.find(
              HireQuoteRow,
              {
                ...(req.kind ? { kind: req.kind } : {}),
                ...(statuses ? { status: { $in: statuses } } : {}),
              },
              {
                orderBy: { createdAt: "desc", id: "desc" },
                limit: LIST_SCAN,
                offset: page * LIST_SCAN,
              },
            );
            found.push(...batch.filter((r) => quoteManageable(a, r, root)));
            if (batch.length < LIST_SCAN) break;
          }
          return found;
        };
        const first = await find();
        const settled = await settleExpired(em, a, first, now);
        const latest = settled.length ? await find() : first;
        const listed = latest
          .filter((r) => quoteManageable(a, r, root) && (!req.status || r.status === req.status))
          .slice(0, LIST_LIMIT);
        return {
          rows: listed,
          sales: await salesFor(
            em,
            listed.map((r) => r.id),
          ),
          changed: settled,
        };
      });
      await auditExpired(a, changed);
      return {
        quotes: rows.map((r) => quoteWire(r, undefined, sales.get(r.id) ?? null)),
      };
    }),
);

export interface HireQuoteRequest {
  quoteId: string;
}

/** One quote the caller manages; anything else (another academy, another scope, an id that never was) is `not_found`. */
export const hireQuote = api(
  {
    expose: true,
    auth: true,
    method: "GET",
    path: "/facilities/hire/quotes/:quoteId",
    sensitive: true,
  },
  async (req: HireQuoteRequest): Promise<HireQuoteWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireHireOn(a);
      await requireQuoteManager(a);
      const root = await academyRootPath();
      const orm = await getOrm();
      const now = new Date();
      const { out, changed } = await withTenant(orm, a, async (em) => {
        const row = await em.findOne(HireQuoteRow, { id: req.quoteId });
        if (!row || !quoteManageable(a, row, root)) throw quoteNotFound();
        const settled = await settleExpired(em, a, [row], now);
        const saved = settled.length
          ? await em.findOneOrFail(HireQuoteRow, { id: req.quoteId }, { refresh: true })
          : row;
        const sales = await salesFor(em, [saved.id]);
        return { out: quoteWire(saved, undefined, sales.get(saved.id) ?? null), changed: settled };
      });
      await auditExpired(a, changed);
      return out;
    }),
);

export interface SetHireQuoteStatusRequest {
  idempotencyKey: string;
  quoteId: string;
  /** The version the person saw. */
  version: number;
  /** sent | declined | expired (viewed and accepted belong to the hirer's side; replaced to `replaceHireQuote`). */
  to: string;
}

/** Move a quote along the status flow. A draft goes out only while its validity is still ahead. */
export const setHireQuoteStatus = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/facilities/hire/quotes/:quoteId/status",
    sensitive: true,
  },
  async (req: SetHireQuoteStatusRequest): Promise<HireQuoteWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireHireOn(a);
      await requireQuoteManager(a);
      const root = await academyRootPath();
      return idempotent(
        idempotencyStore,
        hireIdempotency(a, "setHireQuoteStatus", req.idempotencyKey),
        async () => {
          if (!QUOTE_STATUSES.includes(req.to as QuoteStatus))
            throw coded.invalidArgument(
              "facilities_hire_quote_invalid",
              "status is sent, declined or expired",
            );
          if (!(SETTABLE as readonly string[]).includes(req.to))
            throw coded.failedPrecondition(
              "facilities_hire_quote_status_not_settable",
              req.to === "replaced"
                ? "a quote becomes replaced when you replace it with a new version"
                : `a quote becomes ${req.to} when the hirer opens or accepts it: you can send it, record a decline or expire it`,
            );
          const to = req.to as Settable;
          const orm = await getOrm();
          const now = new Date();
          const { out, scopePath, from } = await withTenant(orm, a, async (em) => {
            // The facilities lock a package pay link's hold takes too: a decline or a hand expiry and a new hold never
            // both pass the open-link check (ACA-1498).
            await lock(em, a.tenantID);
            const row = await em.findOne(HireQuoteRow, { id: req.quoteId });
            if (!row || !quoteManageable(a, row, root)) throw quoteNotFound();
            if (row.version !== req.version) throw quoteStale();
            // A package quote with a pay link out moves only through its link (paid) or after the link is withdrawn.
            const sale = (await salesFor(em, [row.id])).get(row.id) ?? null;
            if (saleLocksQuote(sale)) throw payLinkOpenRefusal();
            const was = row.status as QuoteStatus;
            if (!canMoveQuote(was, to))
              throw coded.failedPrecondition(
                "facilities_hire_quote_cannot_move",
                `a ${was} quote cannot become ${to}`,
              );
            if (
              was === "draft" &&
              to === "sent" &&
              quoteExpired(row.validUntil.toISOString(), now.toISOString())
            )
              throw coded.failedPrecondition(
                "facilities_hire_quote_validity_passed",
                "this quote's validity has passed: replace it with a new quote that stays open until a later time",
              );
            // The UPDATE carries the version and the status the person saw: the loser of a race updates zero rows.
            const n = await em.nativeUpdate(
              HireQuoteRow,
              { id: req.quoteId, version: req.version, status: was },
              { status: to, version: req.version + 1, updatedBy: actorIdOf(a), updatedAt: now },
            );
            if (n === 0) throw quoteStale();
            const saved = await em.findOneOrFail(
              HireQuoteRow,
              { id: req.quoteId },
              { refresh: true },
            );
            return { out: quoteWire(saved, undefined, sale), scopePath: row.scopePath, from: was };
          });
          await recordAudit(a, a.tenantID, {
            action: "hire.quote_status",
            scopePath,
            target: { type: "hire_quote", id: out.id },
            changes: [
              { field: "version", after: out.version, class: "public" },
              { field: "status", before: from, after: out.status, class: "internal" },
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

export interface ReplaceHireQuoteRequest extends HireQuoteInput {
  idempotencyKey: string;
  quoteId: string;
  /** The version of the quote being replaced, as the person saw it. */
  version: number;
}

/**
 * Replace a sent or viewed quote with a new DRAFT version (same inputs as create, same kind). One transaction: the new
 * quote gets a NEW number, the old one becomes `replaced` and points at it (`replacedBy`), so the old link can lead on.
 */
export const replaceHireQuote = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/facilities/hire/quotes/:quoteId/replace",
    sensitive: true,
  },
  async (req: ReplaceHireQuoteRequest): Promise<HireQuoteWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireHireOn(a);
      await requirePackageQuoteGates(a, req);
      const all = await requireQuoteManager(a);
      const root = await academyRootPath();
      return idempotent(
        idempotencyStore,
        hireIdempotency(a, "replaceHireQuote", req.idempotencyKey),
        async () => {
          const now = new Date();
          const c = checkQuoteInput(req, now, await readQuoteValidMaxDays(a.tenantID));
          const orm = await getOrm();
          const { out, was, total } = await withTenant(orm, a, async (em) => {
            // The same facilities lock as a package pay link's hold: a replace and a new hold never both pass (ACA-1498).
            await lock(em, a.tenantID);
            const old = await em.findOne(HireQuoteRow, { id: req.quoteId });
            if (!old || !quoteManageable(a, old, root)) throw quoteNotFound();
            if (old.version !== req.version) throw quoteStale();
            // A package quote with a pay link out is replaced only after the link is withdrawn (one quote, one invoice).
            if (saleLocksQuote((await salesFor(em, [old.id])).get(old.id)))
              throw payLinkOpenRefusal();
            if (!canMoveQuote(old.status as QuoteStatus, "replaced"))
              throw coded.failedPrecondition(
                "facilities_hire_quote_cannot_replace",
                `only a sent or viewed quote can be replaced: this one is ${old.status}`,
              );
            if (old.kind !== c.kind)
              throw coded.invalidArgument(
                "facilities_hire_quote_kind_changed",
                "a replacement keeps the kind of the quote it replaces: make a new quote instead",
              );
            const priced = await priceQuote(em, a, all, req, c, now);
            const { row, sale } = await insertDraft(em, a, priced, c, now);
            // Old -> replaced, pointing at the new one, in this same transaction. The UPDATE carries the version and a
            // replaceable status: the loser of a race updates zero rows and the whole transaction (new row, number) rolls back.
            const n = await em.nativeUpdate(
              HireQuoteRow,
              { id: old.id, version: req.version, status: { $in: ["sent", "viewed"] } },
              {
                status: "replaced",
                replacedBy: row.id,
                version: req.version + 1,
                updatedBy: actorIdOf(a),
                updatedAt: now,
              },
            );
            if (n === 0) throw quoteStale();
            return {
              out: quoteWire(row, priced.route, sale),
              was: { id: old.id, status: old.status, scopePath: old.scopePath },
              total: priced.totals.totalMinor,
            };
          });
          await recordAudit(a, a.tenantID, {
            action: "hire.quote_replaced",
            scopePath: was.scopePath,
            target: { type: "hire_quote", id: was.id },
            changes: [
              { field: "status", before: was.status, after: "replaced", class: "internal" },
              { field: "replacedBy", after: out.id, class: "internal" },
              { field: "number", after: out.number, class: "internal" },
              { field: "kind", after: out.kind, class: "internal" },
              { field: "totalMinor", after: total, class: "internal" },
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);
