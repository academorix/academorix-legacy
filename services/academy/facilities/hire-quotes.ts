import { newPublicId, withTenant } from "@academorix/db";
import {
  canMoveQuote,
  effectivePricing,
  formatQuoteNumber,
  hireQuoteLines,
  hireRoute,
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

import type { AuthData } from "../../lib/auth-data";
import { can, requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { loadCtx } from "./endpoints";
import {
  HireExtraRow,
  HireQuoteRow,
  HireTermsRow,
  type HireQuoteLineRecord,
  type HireQuoteRecord,
} from "./entities";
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
} from "./hire-shared";
import { calendarYear } from "./hire-calendar";
import { noteHirerTenant } from "./hire-contact-retention";
import { academyTaxRounding, academyVat, type AcademyVat } from "./hire-tax";
import { getOrm } from "./orm";
import { readFacilitySettings, readQuoteValidMaxDays } from "./settings";
import { actorIdOf, supportReason, type Resource } from "./venues";
import { gate } from "./gate";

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
  const picked = chosen.map((x) => {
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
    const extra: HireExtra = {
      id: row.id,
      name: row.name,
      kind: row.kind as HireExtra["kind"],
      priceMinor: row.priceMinor,
      unit: row.unit as HireExtra["unit"],
    };
    return { extra, count };
  });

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
  c.kind === "hire" ? priceHire(em, a, all, input, c, now) : priceOther(em, a, all, input, c, now);

/** The new draft row (number taken from the academy's counter in this transaction). */
async function insertDraft(
  em: EntityManager,
  a: AuthData & { tenantID: string },
  priced: Priced,
  c: CheckedQuoteInput,
  now: Date,
): Promise<HireQuoteRecord> {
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
  await em.flush();
  return row;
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
            const row = await insertDraft(em, a, priced, c, now);
            return {
              out: quoteWire(row, priced.route),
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
  for (const row of rows) {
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
      const { rows, changed } = await withTenant(orm, a, async (em) => {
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
        return { rows: latest, changed: settled };
      });
      await auditExpired(a, changed);
      return {
        quotes: rows
          .filter((r) => quoteManageable(a, r, root) && (!req.status || r.status === req.status))
          .slice(0, LIST_LIMIT)
          .map((r) => quoteWire(r)),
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
        return { out: quoteWire(saved), changed: settled };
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
            const row = await em.findOne(HireQuoteRow, { id: req.quoteId });
            if (!row || !quoteManageable(a, row, root)) throw quoteNotFound();
            if (row.version !== req.version) throw quoteStale();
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
            return { out: quoteWire(saved), scopePath: row.scopePath, from: was };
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
            const old = await em.findOne(HireQuoteRow, { id: req.quoteId });
            if (!old || !quoteManageable(a, old, root)) throw quoteNotFound();
            if (old.version !== req.version) throw quoteStale();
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
            const row = await insertDraft(em, a, priced, c, now);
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
              out: quoteWire(row, priced.route),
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
