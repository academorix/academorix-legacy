import { newPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import {
  approvalProblem,
  errorCodeOf,
  EXTRA_KINDS,
  EXTRA_UNITS,
  isPackageKind,
  paidMatches,
  payLinkInvoiceLines,
  payLinkOpen,
  payLinkProblem,
  quoteExpired,
  SALE_STATES,
  validatePackage,
  withdrawProblem,
  type HireExtra,
  type PayLinkInvoiceLine,
  type QuoteStatus,
  type SaleProblem,
  type SaleState,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { commerce, config, scheduling } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { can, requirePermission, tenantCaller } from "../../../../../../platform/service-kit/authz";
import { envConfig } from "../../../../../../platform/service-kit/env-config";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotent } from "../../../../../../platform/service-kit/idempotency";
import { announce, recordChange } from "../../../../../../platform/service-kit/realtime/changes";
import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";
import {
  guestInvoicePaid,
  type GuestInvoicePaidV1,
} from "../../../../../../pay/commerce/src/infra/topics";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { recordAudit, recordSystemAudit } from "../../facilities/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  afterCancel,
  afterCreate,
  labelOf,
  loadCtx,
  lock,
  preview,
  publishOccupancy,
  publishOccupancyFor,
} from "../../facilities/actions/endpoints.action";
import {
  BookingRow,
  HireExtraRow,
  type Booking,
  HirePackageRow,
  HirePackageSaleRow,
  HireQuoteRow,
  type HireExtraRecord,
  type HirePackageRecord,
  type HirePackageSaleRecord,
  type HireQuoteRecord,
  type PackageIncludedRecord,
} from "../../../database/entities/entities";
import { bookingCancelled } from "../../../infra/topics";
import { moneyGate } from "../../facilities/functions/gate.function";
import {
  academyRootPath,
  hireIdempotency,
  isHireable,
  quoteManageable,
  QUOTE_STATUSES,
  quoteNotFound,
  saleWire,
  requireHireOn,
  requireQuoteManager,
  type PackageSaleWire,
} from "../../hire/functions/hire-shared.function";
import { getOrm } from "../../../database/orm";
import { readFacilitySettings } from "../../bookings/services/settings.service";
import {
  actorIdOf,
  resourcesOf,
  supportReason,
  type Resource,
} from "../../facilities/actions/venues.action";

/*
 * Events and parties packages (ACA-1498, LV12). Threat model: apps/academorix/docs/src/internal/security/threat-model-event-packages-aca-1498.md.
 *
 * A package is a packaged event or party: one or more spaces of one branch, a set length, a VAT-included price in integer
 * minor units, the extras the price includes, the most guests, an optional own deposit. It is SOLD through the one quote
 * flow: a manager makes a hire quote from it (`createHireQuote` with `packageId`, hire-quotes.ts: the lines come from the
 * stored package and catalogue, never from the request), sends it, and sends the hirer a PAY LINK: the space is held by a
 * pending booking, commerce issues one guest invoice for the quote (externalRef `hire-quote:<quoteId>`, its total must
 * equal what the quote asks to confirm or nothing is created) and mints the link. The signed provider path marks the
 * invoice paid; commerce's `guest-invoice-paid` reaches `onPackagePaid` here, which confirms the booking, holds the
 * deposit and accepts the quote, once. After the event the deposit is released (to the card) or kept through the
 * existing `settleFacilityDeposit`.
 *
 * Every endpoint, in this order, before any read, write or permission-dependent answer:
 *   1. the session's academy (`tenantCaller`; tenant and scope are never request fields);
 *   2. the flag `facilities.hireIncome`, then the flag `facilities.eventPackages` (both off everywhere): `not_found`;
 *   3. the money gate (`payments` module, ACA-2235): `money_module_off`;
 *   4. `facilities.view` / `facilities.manage`, then the exact check at the package's or the quote's own scope (a package or
 *      a quote the caller does not manage is `not_found`, the same answer as another academy's id).
 *
 * A quote anyone under 18 takes part in is approved by a SECOND manager (never its maker, never inside a support session;
 * the database repeats the rule) before any pay link. One quote is behind one invoice only: a withdrawn link is final
 * for that quote (replace the quote to sell again), so a payment can never land on a second invoice of the same quote.
 */

export const PACKAGES_FLAG = "facilities.eventPackages";

/** `not_found` while the flag is off for the caller's academy. A flag that cannot be read counts as off (fails closed). */
export async function requirePackagesOn(a: AuthData): Promise<void> {
  const on = await config.capabilityFlag({ key: PACKAGES_FLAG }, { authData: a }).then(
    (r) => r.on,
    () => false,
  );
  if (!on)
    throw coded.notFound(
      "facilities_packages_not_available",
      "events and parties packages are not available",
    );
}

/** The gates every package endpoint runs first: hire on, packages on, the `payments` money module on. */
export async function requirePackageGates(a: AuthData & { tenantID: string }): Promise<void> {
  await requireHireOn(a);
  await requirePackagesOn(a);
  await moneyGate.requireModule("payments", a.tenantID);
}

const packageNotFound = () => coded.notFound("facilities_package_not_found", "package not found");
const packageStale = () =>
  coded.aborted(
    "facilities_package_changed_while_you_were",
    "this package changed while you were editing: reload and try again",
  );
const saleStale = () =>
  coded.aborted(
    "facilities_package_sale_changed_while_you_were",
    "this quote's sale changed while you were looking at it: reload and try again",
  );
const notAPackageQuote = () =>
  coded.failedPrecondition(
    "facilities_package_not_a_package_quote",
    "this quote was not made from a package",
  );

/** A stored row's words read back through the domain's lists (a word the code does not know fails closed). */
const corrupt = () =>
  coded.failedPrecondition(
    "facilities_hire_quote_invalid",
    "a stored record holds a word this version does not know: reload, or ask support",
  );

export function quoteStatusOf(row: Pick<HireQuoteRecord, "status">): QuoteStatus {
  const s = QUOTE_STATUSES.find((x) => x === row.status);
  if (!s) throw corrupt();
  return s;
}

export function saleStateOf(sale: Pick<HirePackageSaleRecord, "state">): SaleState {
  const s = SALE_STATES.find((x) => x === sale.state);
  if (!s) throw corrupt();
  return s;
}

/** A catalogue row as the domain's extra (its kind and unit read back through the domain's lists). */
export function extraOf(row: HireExtraRecord): HireExtra {
  const kind = EXTRA_KINDS.find((k) => k === row.kind);
  const unit = EXTRA_UNITS.find((u) => u === row.unit);
  if (!kind || !unit) throw corrupt();
  return { id: row.id, name: row.name, kind, priceMinor: row.priceMinor, unit };
}

/** A domain refusal as the API error a person can act on: who-may refusals are permission errors. */
function refusal(p: SaleProblem) {
  return p.code === "facilities_package_self_approval" ||
    p.code === "facilities_package_approval_in_support_session"
    ? coded.permissionDenied(p.code, p.message)
    : coded.failedPrecondition(p.code, p.message);
}

/**
 * True while a package quote can still be paid at `at`: it is sent or viewed and its validity has not passed. A pay
 * link never outlives this (commerce caps the link at `validUntil`), and a payment outside it accepts nothing.
 */
export function quoteTakesPayment(
  q: Pick<HireQuoteRecord, "status" | "validUntil">,
  at: Date,
): boolean {
  return (
    (q.status === "sent" || q.status === "viewed") &&
    !quoteExpired(q.validUntil.toISOString(), at.toISOString())
  );
}

const validityPassed = () =>
  coded.failedPrecondition(
    "facilities_hire_quote_validity_passed",
    "this quote's validity has passed: replace it with a new quote first",
  );

const quoteNotOpen = () =>
  coded.failedPrecondition(
    "facilities_package_pay_link_not_sendable",
    "this quote is no longer open: no pay link was handed out",
  );

/** True when commerce refused a link because what it pays for has already closed (`linkExpiresBy` passed). */
const linkWindowPassed = (e: unknown): boolean =>
  e instanceof APIError && errorCodeOf(e.details) === "commerce_guest_invoice_link_window_passed";

// --- wire --------------------------------------------------------------------------------------------------------------

export interface PackageIncludedWire {
  extraId: string;
  count: number;
}

export interface HirePackageWire {
  id: string;
  /** The academy's own word for the offer ("Birthday party"), shown as written. */
  name: string;
  /** event | party */
  kind: string;
  /** Minutes: quarter hours, up to a day. */
  durationMinutes: number;
  /** The whole package, VAT included, integer minor units. */
  priceMinor: number;
  currency: string;
  maxGuests: number;
  /** null = the space's own deposit. */
  depositMinor: number | null;
  spaceIds: string[];
  included: PackageIncludedWire[];
  /** Off = not offered: no new quote is made from it (quotes already made stand). */
  active: boolean;
  version: number;
  updatedAt: string;
  canManage: boolean;
}

const packageWire = (row: HirePackageRecord, canManage: boolean): HirePackageWire => ({
  id: row.id,
  name: row.name,
  kind: row.kind,
  durationMinutes: row.durationMinutes,
  priceMinor: row.priceMinor,
  currency: row.currency,
  maxGuests: row.maxGuests,
  depositMinor: row.depositMinor ?? null,
  spaceIds: [...row.spaceIds],
  included: row.included.map((x) => ({ extraId: x.extraId, count: x.count })),
  active: row.active,
  version: row.version,
  updatedAt: row.updatedAt.toISOString(),
  canManage,
});

// --- the catalogue -------------------------------------------------------------------------------------------------------

export interface HirePackageInput {
  name: string;
  /** event | party */
  kind: string;
  durationMinutes: number;
  /** VAT included, integer minor units. */
  priceMinor: number;
  maxGuests: number;
  /** null or left out = the space's own deposit. */
  depositMinor?: number | null;
  /** 1 to 20 spaces of one branch, each a hall, court, pitch, pool or lane the caller manages. */
  spaceIds: string[];
  /** The extras the price includes (each once). */
  included?: PackageIncludedWire[];
}

/**
 * The spaces of a package: hireable spaces of this academy the caller manages, all in one branch. The same answer for an
 * id that never was and one of another academy (it is not among this academy's resources).
 */
function checkPackageSpaces(all: Resource[], a: AuthData, raw: unknown): Resource[] {
  if (!Array.isArray(raw) || raw.some((x) => typeof x !== "string"))
    throw coded.invalidArgument(
      "facilities_package_space_invalid",
      "the spaces of a package must be a list of space ids",
    );
  const spaces = raw.map((id) => {
    const r = all.find((x) => x.id === id);
    if (!r || !isHireable(r) || !can(a, "facilities.manage", r.scopePath))
      throw coded.invalidArgument(
        "facilities_package_space_invalid",
        "a package is held in halls, courts, pitches, pools or lanes of this academy that you manage",
      );
    return r;
  });
  if (spaces.some((s) => s.branchScopeId !== spaces[0]?.branchScopeId))
    throw coded.invalidArgument(
      "facilities_package_space_invalid",
      "a package's spaces must all be in one branch",
    );
  return spaces;
}

function checkIncludedShape(raw: unknown): PackageIncludedRecord[] {
  if (raw === undefined || raw === null) return [];
  if (
    !Array.isArray(raw) ||
    raw.some(
      (x) =>
        typeof x !== "object" ||
        x === null ||
        typeof x.extraId !== "string" ||
        typeof x.count !== "number",
    )
  )
    throw coded.invalidArgument(
      "facilities_package_extra_invalid",
      "the extras a package includes are a list of an extra id and a count",
    );
  return raw.map((x) => ({ extraId: String(x.extraId), count: Number(x.count) }));
}

/** Every included extra exists, is switched on and is offered on every space of the package. */
async function checkIncludedExtras(
  em: EntityManager,
  included: PackageIncludedRecord[],
  spaceIds: string[],
): Promise<void> {
  if (!included.length) return;
  const rows = await em.find(HireExtraRow, { id: { $in: included.map((x) => x.extraId) } });
  for (const x of included) {
    const row = rows.find((r) => r.id === x.extraId);
    if (
      !row ||
      !row.active ||
      (row.spaceIds.length > 0 && spaceIds.some((s) => !row.spaceIds.includes(s)))
    )
      throw coded.invalidArgument(
        "facilities_package_extra_invalid",
        "an extra a package includes must be switched on and offered on every space of the package",
      );
  }
}

/** The package's own fields, checked by the domain rule (in the academy's currency). */
function checkFields(input: HirePackageInput, currency: string, included: PackageIncludedRecord[]) {
  const depositMinor = input.depositMinor ?? null;
  const fields = {
    name: typeof input.name === "string" ? input.name.trim() : "",
    kind: input.kind,
    durationMinutes: input.durationMinutes,
    priceMinor: input.priceMinor,
    currency,
    maxGuests: input.maxGuests,
    depositMinor,
    spaceIds: input.spaceIds,
    included,
  };
  const problem = validatePackage(fields);
  if (problem) throw coded.invalidArgument("facilities_package_invalid", problem);
  if (!isPackageKind(fields.kind))
    throw coded.invalidArgument("facilities_package_invalid", "a package is an event or a party");
  return { ...fields, kind: fields.kind };
}

/** The catalogue: every package the caller may see; managers also see the switched-off ones. */
export const hirePackages = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/facilities/hire/packages" },
  async (): Promise<{ packages: HirePackageWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await requirePackageGates(a);
      requirePermission(a, "facilities.view", null);
      const orm = await getOrm();
      const rows = await withTenant(orm, a, (em) =>
        em.find(HirePackageRow, {}, { orderBy: { name: "asc", id: "asc" } }),
      );
      return {
        packages: rows.flatMap((row) => {
          // the `null` gate above only asks "may this caller see hire anything"; each package is seen at its own scope
          if (!can(a, "facilities.view", row.scopePath)) return [];
          const canManage = can(a, "facilities.manage", row.scopePath);
          return row.active || canManage ? [packageWire(row, canManage)] : [];
        }),
      };
    }),
);

export interface CreateHirePackageRequest extends HirePackageInput {
  idempotencyKey: string;
}

export const createHirePackage = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/facilities/hire/packages" },
  async (req: CreateHirePackageRequest): Promise<HirePackageWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requirePackageGates(a);
      return idempotent(
        idempotencyStore,
        hireIdempotency(a, "createHirePackage", req.idempotencyKey),
        async () => {
          requirePermission(a, "facilities.manage", null);
          const all = await resourcesOf();
          const spaces = checkPackageSpaces(all, a, req.spaceIds);
          const included = checkIncludedShape(req.included);
          const orm = await getOrm();
          const now = new Date();
          const out = await withTenant(orm, a, async (em) => {
            const { currency } = await readFacilitySettings(em, a.tenantID);
            const fields = checkFields(req, currency, included);
            const anchor = spaces[0];
            if (!anchor)
              throw coded.invalidArgument(
                "facilities_package_space_invalid",
                "name the spaces the package is held in",
              );
            await checkIncludedExtras(em, included, fields.spaceIds);
            const row = em.create(HirePackageRow, {
              id: newPublicId("hirePackage"),
              tenantId: a.tenantID,
              scopeId: anchor.branchScopeId,
              scopePath: anchor.scopePath,
              name: fields.name,
              kind: fields.kind,
              durationMinutes: fields.durationMinutes,
              priceMinor: fields.priceMinor,
              currency: fields.currency,
              maxGuests: fields.maxGuests,
              depositMinor: fields.depositMinor,
              spaceIds: spaces.map((s) => s.id),
              included,
              active: true,
              version: 1,
              createdBy: actorIdOf(a),
              updatedBy: actorIdOf(a),
              createdAt: now,
              updatedAt: now,
            });
            await em.flush();
            return packageWire(row, true);
          });
          await recordAudit(a, a.tenantID, {
            action: "hire.package_created",
            scopePath: spaces[0]?.scopePath ?? (await academyRootPath()),
            target: { type: "hire_package", id: out.id },
            changes: [
              { field: "kind", after: out.kind, class: "internal" },
              { field: "durationMinutes", after: out.durationMinutes, class: "internal" },
              { field: "priceMinor", after: out.priceMinor, class: "internal" },
              { field: "depositMinor", after: out.depositMinor, class: "internal" },
              { field: "maxGuests", after: out.maxGuests, class: "internal" },
              { field: "spaces", after: out.spaceIds.length, class: "internal" },
              { field: "included", after: out.included.length, class: "internal" },
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

export interface UpdateHirePackageRequest extends HirePackageInput {
  idempotencyKey: string;
  packageId: string;
  /** The version the person edited. */
  version: number;
}

/**
 * Change a package. Quotes already made keep the price they were made with (a quote is a document; it records the
 * package version it was priced on); the change applies to the next quote.
 */
export const updateHirePackage = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/facilities/hire/packages/:packageId",
  },
  async (req: UpdateHirePackageRequest): Promise<HirePackageWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requirePackageGates(a);
      return idempotent(
        idempotencyStore,
        hireIdempotency(a, "updateHirePackage", req.idempotencyKey),
        async () => {
          requirePermission(a, "facilities.manage", null);
          const all = await resourcesOf();
          const spaces = checkPackageSpaces(all, a, req.spaceIds);
          const included = checkIncludedShape(req.included);
          const orm = await getOrm();
          const { out, was } = await withTenant(orm, a, async (em) => {
            const row = await em.findOne(HirePackageRow, { id: req.packageId });
            if (!row || !can(a, "facilities.manage", row.scopePath)) throw packageNotFound();
            if (row.version !== req.version) throw packageStale();
            const fields = checkFields(req, row.currency, included);
            const anchor = spaces[0];
            if (!anchor)
              throw coded.invalidArgument(
                "facilities_package_space_invalid",
                "name the spaces the package is held in",
              );
            await checkIncludedExtras(em, included, fields.spaceIds);
            const prior = {
              priceMinor: row.priceMinor,
              durationMinutes: row.durationMinutes,
              depositMinor: row.depositMinor ?? null,
              maxGuests: row.maxGuests,
              scopePath: row.scopePath,
            };
            // The UPDATE carries the version the person edited on: the loser of a race updates zero rows.
            const n = await em.nativeUpdate(
              HirePackageRow,
              { id: req.packageId, version: req.version },
              {
                scopeId: anchor.branchScopeId,
                scopePath: anchor.scopePath,
                name: fields.name,
                kind: fields.kind,
                durationMinutes: fields.durationMinutes,
                priceMinor: fields.priceMinor,
                maxGuests: fields.maxGuests,
                depositMinor: fields.depositMinor,
                spaceIds: spaces.map((s) => s.id),
                included,
                version: req.version + 1,
                updatedBy: actorIdOf(a),
                updatedAt: new Date(),
              },
            );
            if (n === 0) throw packageStale();
            const saved = await em.findOneOrFail(
              HirePackageRow,
              { id: req.packageId },
              { refresh: true },
            );
            return { out: packageWire(saved, true), was: prior };
          });
          await recordAudit(a, a.tenantID, {
            action: "hire.package_updated",
            scopePath: was.scopePath,
            target: { type: "hire_package", id: out.id },
            changes: [
              { field: "version", after: out.version, class: "public" },
              {
                field: "priceMinor",
                before: was.priceMinor,
                after: out.priceMinor,
                class: "internal",
              },
              {
                field: "durationMinutes",
                before: was.durationMinutes,
                after: out.durationMinutes,
                class: "internal",
              },
              {
                field: "depositMinor",
                before: was.depositMinor,
                after: out.depositMinor,
                class: "internal",
              },
              {
                field: "maxGuests",
                before: was.maxGuests,
                after: out.maxGuests,
                class: "internal",
              },
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

export interface SwitchHirePackageRequest {
  idempotencyKey: string;
  packageId: string;
  /** The version the person saw. */
  version: number;
  active: boolean;
}

/** Switch a package on or off (off: no new quote is made from it; quotes already made stand). */
export const setHirePackageActive = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/facilities/hire/packages/:packageId/active",
  },
  async (req: SwitchHirePackageRequest): Promise<HirePackageWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requirePackageGates(a);
      return idempotent(
        idempotencyStore,
        hireIdempotency(a, "setHirePackageActive", req.idempotencyKey),
        async () => {
          requirePermission(a, "facilities.manage", null);
          const orm = await getOrm();
          const { out, scopePath, before } = await withTenant(orm, a, async (em) => {
            const row = await em.findOne(HirePackageRow, { id: req.packageId });
            if (!row || !can(a, "facilities.manage", row.scopePath)) throw packageNotFound();
            if (row.version !== req.version) throw packageStale();
            const wasActive = row.active;
            const n = await em.nativeUpdate(
              HirePackageRow,
              { id: req.packageId, version: req.version },
              {
                active: req.active === true,
                version: req.version + 1,
                updatedBy: actorIdOf(a),
                updatedAt: new Date(),
              },
            );
            if (n === 0) throw packageStale();
            const saved = await em.findOneOrFail(
              HirePackageRow,
              { id: req.packageId },
              { refresh: true },
            );
            return { out: packageWire(saved, true), scopePath: row.scopePath, before: wasActive };
          });
          await recordAudit(a, a.tenantID, {
            action: "hire.package_switched",
            scopePath,
            target: { type: "hire_package", id: out.id },
            changes: [
              { field: "version", after: out.version, class: "public" },
              { field: "active", before, after: out.active, class: "internal" },
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

// --- what the quote flow reads ----------------------------------------------------------------------------------------

/** The package a quote is made from, as the caller manages it; anything else is `not_found`. */
export async function packageForQuote(
  em: EntityManager,
  a: AuthData,
  packageId: unknown,
): Promise<HirePackageRecord> {
  if (typeof packageId !== "string" || !tryFromPublicId("hirePackage", packageId))
    throw packageNotFound();
  const row = await em.findOne(HirePackageRow, { id: packageId });
  if (!row || !can(a, "facilities.manage", row.scopePath)) throw packageNotFound();
  if (!row.active)
    throw coded.failedPrecondition(
      "facilities_package_off",
      "this package is switched off: switch it on or choose another",
    );
  return row;
}

/** The sales of these quotes (ids the caller already read), by quote id. */
export async function salesFor(
  em: EntityManager,
  quoteIds: string[],
): Promise<Map<string, HirePackageSaleRecord>> {
  if (!quoteIds.length) return new Map();
  const rows = await em.find(HirePackageSaleRow, { quoteId: { $in: quoteIds } });
  return new Map(rows.map((r) => [r.quoteId, r]));
}

/** True when the quote has a pay link (or a space held for one) out: it can't be declined, expired or replaced. */
export const saleLocksQuote = (sale: HirePackageSaleRecord | undefined | null): boolean =>
  !!sale && payLinkOpen({ state: saleStateOf(sale), holdsSpace: !!sale.bookingId });

export const payLinkOpenRefusal = () =>
  coded.failedPrecondition(
    "facilities_hire_quote_pay_link_open",
    "this quote has a pay link out: withdraw the pay link first",
  );

/** A new sale row for a package quote, in the quote's own transaction. */
export function insertSale(
  em: EntityManager,
  a: AuthData & { tenantID: string },
  quote: HireQuoteRecord,
  sale: { packageId: string; packageVersion: number; guests: number },
  now: Date,
): HirePackageSaleRecord {
  return em.create(HirePackageSaleRow, {
    quoteId: quote.id,
    tenantId: a.tenantID,
    scopeId: quote.scopeId,
    scopePath: quote.scopePath,
    packageId: sale.packageId,
    packageVersion: sale.packageVersion,
    guests: sale.guests,
    state: "quoted",
    quoteCreatedBy: quote.createdBy,
    approvedBy: null,
    approvedAt: null,
    bookingId: null,
    invoiceId: null,
    linkCount: 0,
    linkIssuedAt: null,
    paidAt: null,
    paidMinor: null,
    version: 1,
    createdAt: now,
    updatedAt: now,
  });
}

/** The externalRef of the one guest invoice behind a quote (commerce's `hire-quote:` contract). */
export const quoteInvoiceRef = (quoteId: string) => `hire-quote:${quoteId}`;

// --- approval (anyone under 18 takes part) -----------------------------------------------------------------------------

export interface ApprovePackageQuoteRequest {
  idempotencyKey: string;
  quoteId: string;
  /** The sale's version, as the person saw it (`packageSale.version`). */
  version: number;
}

/**
 * Approve a package quote anyone under 18 takes part in, before its pay link: a SECOND manager (never the quote's maker),
 * never inside a support session. The database repeats the second-person rule (CHECK).
 */
export const approvePackageQuote = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/facilities/hire/quotes/:quoteId/approve",
    sensitive: true,
  },
  async (req: ApprovePackageQuoteRequest): Promise<PackageSaleResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requirePackageGates(a);
      await requireQuoteManager(a);
      const root = await academyRootPath();
      return idempotent(
        idempotencyStore,
        hireIdempotency(a, "approvePackageQuote", req.idempotencyKey),
        async () => {
          const orm = await getOrm();
          const now = new Date();
          const { out, scopePath } = await withTenant(orm, a, async (em) => {
            await lock(em, a.tenantID);
            const quote = await em.findOne(HireQuoteRow, { id: req.quoteId });
            if (!quote || !quoteManageable(a, quote, root)) throw quoteNotFound();
            const sale = await em.findOne(HirePackageSaleRow, { quoteId: quote.id });
            if (!sale) throw notAPackageQuote();
            if (sale.version !== req.version) throw saleStale();
            const problem = approvalProblem({
              minorsTakePart: quote.minorsTakePart,
              quoteStatus: quoteStatusOf(quote),
              state: saleStateOf(sale),
              approvedBy: sale.approvedBy ?? null,
              createdBy: sale.quoteCreatedBy,
              approverId: actorIdOf(a),
              inSupportSession: !!a.actingFor,
            });
            if (problem) throw refusal(problem);
            if (quoteExpired(quote.validUntil.toISOString(), now.toISOString()))
              throw coded.failedPrecondition(
                "facilities_hire_quote_validity_passed",
                "this quote's validity has passed: replace it with a new quote first",
              );
            const n = await em.nativeUpdate(
              HirePackageSaleRow,
              { quoteId: quote.id, version: req.version, approvedBy: null, state: "quoted" },
              {
                approvedBy: actorIdOf(a),
                approvedAt: now,
                version: req.version + 1,
                updatedAt: now,
              },
            );
            if (n === 0) throw saleStale();
            const saved = await em.findOneOrFail(
              HirePackageSaleRow,
              { quoteId: quote.id },
              { refresh: true },
            );
            return { out: saleResult(quote, saved), scopePath: quote.scopePath };
          });
          await recordAudit(a, a.tenantID, {
            action: "hire.package_quote_approved",
            scopePath,
            target: { type: "hire_quote", id: out.quoteId },
            changes: [
              { field: "approved", before: false, after: true, class: "internal" },
              { field: "saleVersion", after: out.packageSale.version, class: "public" },
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

// --- the pay link --------------------------------------------------------------------------------------------------------

export interface SendPackagePayLinkRequest {
  idempotencyKey: string;
  quoteId: string;
  /** Hold the space even though the check warns (outside opening hours, over a soft limit). A clash always refuses. */
  acknowledgeWarnings?: boolean;
}

/** What a sale move answers: the quote's id, version and status, and its sale (the screen reloads the quote). */
export interface PackageSaleResultWire {
  quoteId: string;
  quoteVersion: number;
  /** draft | sent | viewed | accepted | declined | expired | replaced */
  quoteStatus: string;
  packageSale: PackageSaleWire;
}

const saleResult = (
  q: Pick<HireQuoteRecord, "id" | "version" | "status" | "minorsTakePart">,
  sale: HirePackageSaleRecord,
): PackageSaleResultWire => ({
  quoteId: q.id,
  quoteVersion: q.version,
  quoteStatus: q.status,
  packageSale: saleWire(sale, q.minorsTakePart),
});

export interface PackagePayLinkWire {
  /** The hirer's link (`<site>/pay/<token>`): shown once, never stored, never logged. Send it to the hirer. */
  url: string;
  /** The link's credential inside `url`, shown once. */
  token: string;
  expiresAt: string;
  invoiceNumber: string;
  /** What the link charges: the quote's `dueNowMinor` (the package and the refundable deposit), integer minor units. */
  totalMinor: number;
  currency: string;
  sale: PackageSaleResultWire;
}

interface Held {
  bookingId: string;
  /** Set when this call made the hold (its events and audit follow the transaction). */
  created: { row: Booking; label: string } | null;
}

/** Hold the space for the quote (once): a pending booking checked by the same clash check a booking runs. */
async function holdSpace(
  a: AuthData & { tenantID: string },
  quoteId: string,
  root: string,
  acknowledgeWarnings: boolean,
  now: Date,
): Promise<{ bookingId: string; created: boolean }> {
  const orm = await getOrm();
  const held = await withTenant(orm, a, async (em): Promise<Held> => {
    await lock(em, a.tenantID);
    const quote = await em.findOne(HireQuoteRow, { id: quoteId });
    if (!quote || !quoteManageable(a, quote, root)) throw quoteNotFound();
    const sale = await em.findOne(HirePackageSaleRow, { quoteId: quote.id });
    if (!sale) throw notAPackageQuote();
    const problem = payLinkProblem({
      quoteStatus: quoteStatusOf(quote),
      validUntil: quote.validUntil.toISOString(),
      now: now.toISOString(),
      state: saleStateOf(sale),
      minorsTakePart: quote.minorsTakePart,
      approvedBy: sale.approvedBy ?? null,
    });
    if (problem) throw refusal(problem);
    if (quote.totals.dueNowMinor <= 0)
      throw coded.failedPrecondition(
        "facilities_package_nothing_to_pay",
        "this quote asks for nothing to confirm: there is nothing to pay",
      );
    // A hold already made for this quote is reused while it still holds the space (a released one is replaced).
    if (sale.bookingId) {
      const current = await em.findOne(BookingRow, { id: sale.bookingId });
      if (current?.status === "pending_payment") return { bookingId: current.id, created: null };
    }
    if (!quote.spaceId || !quote.startsAt || !quote.endsAt) throw notAPackageQuote();
    const pkg = await em.findOne(HirePackageRow, { id: sale.packageId });
    const c = await loadCtx(em, a, quote.startsAt, quote.endsAt);
    const title = (pkg?.name ?? "Event package").slice(0, 120);
    const p = preview(c, {
      resourceId: quote.spaceId,
      kind: "hire",
      title,
      start: quote.startsAt.toISOString(),
      end: quote.endsAt.toISOString(),
      headcount: sale.guests,
      customer: { kind: "external", name: quote.hirerName },
    });
    if (p.check.blocked)
      throw coded.failedPrecondition(
        "facilities_package_space_taken",
        `the space can't be held then (${p.check.reason ?? "it is taken"}): replace the quote with another time`,
      );
    if (p.check.needsAcknowledgement && !acknowledgeWarnings)
      throw coded.failedPrecondition(
        "facilities_confirm_to_book_anyway",
        `confirm to hold the space anyway: ${p.check.reason}`,
      );
    const minutes = Math.round((quote.endsAt.getTime() - quote.startsAt.getTime()) / 60_000);
    const booking = em.create(BookingRow, {
      id: newPublicId("facilityBooking"),
      tenantId: a.tenantID,
      scopeId: p.r.branchScopeId,
      scopePath: p.r.scopePath,
      resourceId: p.r.id,
      kind: "hire",
      status: "pending_payment",
      title,
      startsAt: quote.startsAt,
      endsAt: quote.endsAt,
      headcount: sale.guests,
      customerKind: "external",
      customerUserId: null,
      customerName: quote.hirerName,
      customerEmail: quote.hirerEmail,
      customerPhone: quote.hirerPhone ?? null,
      // the hire's frozen price before VAT (the income reports read it); the deposit is apart
      quote: { currency: quote.currency, lines: [], minutes, totalMinor: quote.totals.netMinor },
      orderId: null,
      orderNumber: null,
      orderPaid: false,
      source: "console",
      createdBy: a.userID,
      createdAt: now,
      cancelledAt: null,
      cancelReason: null,
      version: 1,
      seriesId: null,
      depositMinor: quote.depositMinor,
      depositStatus: quote.depositMinor > 0 ? "pending" : "none",
      depositSettledAt: null,
      depositSettledBy: null,
      depositNote: null,
    });
    await em.flush();
    const n = await em.nativeUpdate(
      HirePackageSaleRow,
      { quoteId: quote.id, version: sale.version, state: "quoted" },
      { bookingId: booking.id, version: sale.version + 1, updatedAt: now },
    );
    if (n === 0) throw saleStale();
    return { bookingId: booking.id, created: { row: booking, label: labelOf(c, p.r) } };
  });
  if (held.created) await afterCreate(a, held.created.row, held.created.label);
  return { bookingId: held.bookingId, created: !!held.created };
}

/**
 * Let go of a held space. `quoteId` set (the link could not be made): only while that quote's sale is still `quoted`
 * with this hold, and the sale forgets it in the same transaction (an earlier link's hold is never let go). `quoteId`
 * null (the link was withdrawn): the sale is already `withdrawn` and keeps the id for its history.
 */
async function releaseHold(
  a: AuthData & { tenantID: string },
  bookingId: string,
  reason: string,
  quoteId: string | null,
): Promise<void> {
  const orm = await getOrm();
  const out = await withTenant(orm, a, async (em) => {
    await lock(em, a.tenantID);
    if (quoteId) {
      const n = await em.nativeUpdate(
        HirePackageSaleRow,
        { quoteId, bookingId, state: "quoted" },
        { bookingId: null, updatedAt: new Date() },
      );
      if (n === 0) return null;
    }
    const b = await em.findOne(BookingRow, { id: bookingId });
    if (!b || b.status !== "pending_payment") return null;
    b.status = "cancelled";
    b.cancelledAt = new Date();
    b.cancelReason = reason;
    b.version += 1;
    if (b.depositStatus === "pending") b.depositStatus = "none";
    await em.flush();
    return b;
  });
  if (out) {
    await publishOccupancy(a, [out]);
    await afterCancel(a, out, reason);
  }
}

/** What commerce's `createGuestInvoice` answers (the token is shown once and never stored). */
interface GuestInvoiceAnswer {
  invoiceId: string;
  invoiceNumber: string;
  token: string;
  expiresAt: string;
  totalMinor: number;
  currency: string;
}

// ACA-2952 u5: the pay link's token rides the FRAGMENT (commerce payLinkUrl's form), never the path.
const payUrl = (token: string) =>
  `${envConfig().siteUrl.replace(/\/+$/, "")}/pay#${new URLSearchParams({ token }).toString()}`;

/**
 * Send the hirer a pay link for a sent package quote: the space is held (once) by a pending booking, commerce issues the
 * quote's one guest invoice (its total must equal the quote's `dueNowMinor`, or nothing is created) and mints a FRESH link
 * on every call (the token is the credential: never stored, so it is never replayed from the idempotency store). A
 * quote anyone under 18 takes part in needs a second manager's approval first.
 */
export const sendPackagePayLink = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/facilities/hire/quotes/:quoteId/pay-link",
    sensitive: true,
  },
  async (req: SendPackagePayLinkRequest): Promise<PackagePayLinkWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requirePackageGates(a);
      await requireQuoteManager(a);
      const root = await academyRootPath();
      const now = new Date();
      // 1. The hold, under the request's idempotency key (its stored answer holds ids only, never the token).
      const hold = await idempotent(
        idempotencyStore,
        hireIdempotency(a, "sendPackagePayLink", req.idempotencyKey),
        () => holdSpace(a, req.quoteId, root, req.acknowledgeWarnings === true, now),
      );
      // 2. The quote's one invoice (commerce: idempotent by externalRef) and a fresh link, from the stored quote only.
      const orm = await getOrm();
      const quote = await withTenant(orm, a, async (em) => {
        const q = await em.findOne(HireQuoteRow, { id: req.quoteId });
        if (!q || !quoteManageable(a, q, root)) throw quoteNotFound();
        const sale = await em.findOne(HirePackageSaleRow, { quoteId: q.id });
        if (!sale) throw notAPackageQuote();
        const pkg = await em.findOne(HirePackageRow, { id: sale.packageId });
        return { q, kind: pkg?.kind ?? "event" };
      });
      let lines: PayLinkInvoiceLine[];
      try {
        lines = payLinkInvoiceLines({
          kind: quote.kind,
          lines: quote.q.lines,
          depositMinor: quote.q.depositMinor,
          dueNowMinor: quote.q.totals.dueNowMinor,
        });
      } catch (e) {
        await releaseHold(a, hold.bookingId, "pay link not made", req.quoteId);
        throw coded.failedPrecondition(
          "facilities_package_nothing_to_pay",
          e instanceof Error ? e.message : "this quote can't be charged as it stands",
        );
      }
      let invoice: GuestInvoiceAnswer;
      try {
        invoice = await commerce.createGuestInvoice({
          externalRef: quoteInvoiceRef(quote.q.id),
          payerName: quote.q.hirerName,
          payerEmail: quote.q.hirerEmail,
          scopeId: quote.q.scopeId,
          currency: quote.q.currency,
          entry: "gross",
          expectedTotalMinor: quote.q.totals.dueNowMinor,
          lines,
          // The link never outlives the quote: commerce caps its life at the end of the quote's validity.
          linkExpiresBy: quote.q.validUntil.toISOString(),
        });
      } catch (e) {
        // A hold made for this call goes again when no invoice could be issued (nothing is left half done).
        await releaseHold(a, hold.bookingId, "pay link not made", req.quoteId);
        if (linkWindowPassed(e)) throw validityPassed();
        throw e;
      }
      // 3. The sale records the invoice and the link (the state moves to awaiting_payment once), only while the quote is
      //    still open: it is read again here, under the facilities lock every quote move also takes, for its status and
      //    validity. A quote that closed meanwhile gets no link: the invoice just made is voided and nothing is handed out.
      const step = await withTenant(orm, a, async (em) => {
        await lock(em, a.tenantID);
        const open = await em.findOneOrFail(HireQuoteRow, { id: quote.q.id }, { refresh: true });
        if (!quoteTakesPayment(open, new Date()))
          return {
            closed: quoteExpired(open.validUntil.toISOString(), new Date().toISOString())
              ? ("validity" as const)
              : ("status" as const),
            saved: null,
          };
        const sale = await em.findOneOrFail(HirePackageSaleRow, { quoteId: quote.q.id });
        const state = saleStateOf(sale);
        // withdrawn meanwhile: the invoice is void and the link dead; paid meanwhile: nothing more to send
        if (state === "withdrawn" || state === "paid")
          throw refusal(
            withdrawProblem({ state, holdsSpace: !!sale.bookingId }) ?? {
              code: "facilities_package_pay_link_withdrawn",
              message: "this quote's pay link was withdrawn: replace the quote to send a new one",
            },
          );
        // the hold was let go meanwhile (a replayed key after a failed link): send the link again with a new key
        if (!sale.bookingId) throw saleStale();
        await em.nativeUpdate(
          HirePackageSaleRow,
          { quoteId: quote.q.id, state: { $in: ["quoted", "awaiting_payment"] } },
          {
            state: "awaiting_payment",
            invoiceId: invoice.invoiceId,
            linkCount: Math.min(sale.linkCount + 1, 1000),
            linkIssuedAt: now,
            version: sale.version + 1,
            updatedAt: now,
          },
        );
        const fresh = await em.findOneOrFail(
          HirePackageSaleRow,
          { quoteId: quote.q.id },
          { refresh: true },
        );
        const q = await em.findOneOrFail(HireQuoteRow, { id: quote.q.id }, { refresh: true });
        return {
          closed: null,
          saved: { wire: saleResult(q, fresh), scopePath: q.scopePath, count: fresh.linkCount },
        };
      });
      const saved = step.saved;
      if (!saved) {
        // Commerce refuses to void a paid invoice under its invoice lock (a payment in flight wins and settles through
        // onPackagePaid, which accepts nothing for a closed quote); either way no link is handed out here.
        await commerce
          .voidGuestInvoice({ externalRef: quoteInvoiceRef(quote.q.id), reason: "Quote closed" })
          .catch(() => {
            warn("a closed package quote's new invoice could not be voided", {
              quote: quote.q.id,
              invoice: invoice.invoiceId,
            });
          });
        await releaseHold(a, hold.bookingId, "quote closed", req.quoteId);
        throw step.closed === "validity" ? validityPassed() : quoteNotOpen();
      }
      await recordAudit(a, a.tenantID, {
        action: "hire.package_pay_link_sent",
        scopePath: saved.scopePath,
        target: { type: "hire_quote", id: saved.wire.quoteId },
        changes: [
          { field: "invoiceId", after: invoice.invoiceId, class: "internal" },
          { field: "bookingId", after: hold.bookingId, class: "internal" },
          { field: "dueNowMinor", after: invoice.totalMinor, class: "internal" },
          { field: "payLinkCount", after: saved.count, class: "internal" },
        ],
        reason: supportReason(a),
        idempotencyKey: req.idempotencyKey,
      });
      return {
        url: payUrl(invoice.token),
        token: invoice.token,
        expiresAt: invoice.expiresAt,
        invoiceNumber: invoice.invoiceNumber,
        totalMinor: invoice.totalMinor,
        currency: invoice.currency,
        sale: saved.wire,
      };
    }),
);

export interface WithdrawPackagePayLinkRequest {
  idempotencyKey: string;
  quoteId: string;
  /** Why (kept on the voided invoice and the cancelled hold; never a person's details). */
  reason: string;
}

/**
 * Take a package quote's pay link back: commerce voids the UNPAID invoice (a paid one is refused: refund it instead),
 * the held space is let go, and the sale is withdrawn for good (replace the quote to sell again).
 */
export const withdrawPackagePayLink = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/facilities/hire/quotes/:quoteId/pay-link/withdraw",
    sensitive: true,
  },
  async (req: WithdrawPackagePayLinkRequest): Promise<PackageSaleResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requirePackageGates(a);
      await requireQuoteManager(a);
      const root = await academyRootPath();
      const reason = typeof req.reason === "string" ? req.reason.trim().slice(0, 300) : "";
      if (!reason)
        throw coded.invalidArgument(
          "facilities_give_reason_hirer_sees",
          "give a reason — the hirer sees it",
        );
      return idempotent(
        idempotencyStore,
        hireIdempotency(a, "withdrawPackagePayLink", req.idempotencyKey),
        async () => {
          const orm = await getOrm();
          const first = await withTenant(orm, a, async (em) => {
            const quote = await em.findOne(HireQuoteRow, { id: req.quoteId });
            if (!quote || !quoteManageable(a, quote, root)) throw quoteNotFound();
            const sale = await em.findOne(HirePackageSaleRow, { quoteId: quote.id });
            if (!sale) throw notAPackageQuote();
            const problem = withdrawProblem({
              state: saleStateOf(sale),
              holdsSpace: !!sale.bookingId,
            });
            if (problem) throw refusal(problem);
            return { quoteId: quote.id };
          });
          // 1. The invoice first: commerce refuses a paid one under the invoice lock, so a payment in flight wins.
          await commerce.voidGuestInvoice({ externalRef: quoteInvoiceRef(first.quoteId), reason });
          // 2. The sale is withdrawn (from the state it was read in), then the hold goes.
          const now = new Date();
          const done = await withTenant(orm, a, async (em) => {
            await lock(em, a.tenantID);
            const sale = await em.findOneOrFail(HirePackageSaleRow, { quoteId: first.quoteId });
            const problem = withdrawProblem({
              state: saleStateOf(sale),
              holdsSpace: !!sale.bookingId,
            });
            if (problem) throw refusal(problem);
            const n = await em.nativeUpdate(
              HirePackageSaleRow,
              { quoteId: first.quoteId, version: sale.version, state: sale.state },
              { state: "withdrawn", version: sale.version + 1, updatedAt: now },
            );
            if (n === 0) throw saleStale();
            const fresh = await em.findOneOrFail(
              HirePackageSaleRow,
              { quoteId: first.quoteId },
              { refresh: true },
            );
            const q = await em.findOneOrFail(HireQuoteRow, { id: first.quoteId });
            return { wire: saleResult(q, fresh), scopePath: q.scopePath, sale: fresh };
          });
          if (done.sale.bookingId) await releaseHold(a, done.sale.bookingId, reason, null);
          await recordAudit(a, a.tenantID, {
            action: "hire.package_pay_link_withdrawn",
            scopePath: done.scopePath,
            target: { type: "hire_quote", id: done.wire.quoteId },
            changes: [
              { field: "state", after: "withdrawn", class: "internal" },
              { field: "bookingId", after: done.sale.bookingId ?? null, class: "internal" },
            ],
            reason,
            idempotencyKey: req.idempotencyKey,
          });
          return done.wire;
        },
      );
    }),
);

// --- the payment (commerce's signed provider path) ----------------------------------------------------------------------

/** Why a held space was let go when its payment came after the quote stopped taking payment (staff see it). */
export const PAID_TOO_LATE = "paid after the quote stopped taking payment: refund through Payments";

/**
 * The held space was let go inside `onPackagePaid` (no member acts: the provider's signed path): the occupancy, the
 * booking-cancelled event (no order on the booking, so commerce voids nothing; the paid invoice is refunded through
 * Payments) and the live change follow the transaction, as `releaseHold` does for a person.
 */
async function letGoAfterLatePayment(tenantId: string, b: Booking): Promise<void> {
  await publishOccupancyFor(tenantId, [b]);
  await bookingCancelled.publish({
    version: 1,
    dedupeKey: `booking-cancelled:${b.id}`,
    tenantId,
    bookingId: b.id,
    orderId: b.orderId ?? null,
    reason: PAID_TOO_LATE,
    occurredAt: new Date().toISOString(),
  });
  await announce(
    recordChanged.publish(recordChange(tenantId, b.scopePath, "facility_booking", b.id, "archive")),
  );
}

/** The quote id inside a `hire-quote:<quoteId>` externalRef, or null for anything else. */
export function quoteIdOfRef(ref: string): string | null {
  const m = /^hire-quote:(fhq_[A-Za-z0-9]{4,140})$/.exec(ref);
  return m?.[1] && tryFromPublicId("hireQuote", m[1]) ? m[1] : null;
}

/**
 * A guest invoice was paid in full (commerce, `guest-invoice-paid`, at least once). For a package quote's invoice that is
 * still awaiting payment, and only when the amount and currency are exactly what the quote asked to confirm: the held
 * booking is confirmed (its deposit now held), the quote is accepted and the sale is paid, in one transaction, once. A
 * redelivery finds the sale paid and changes nothing. A payment that does not match, or that comes when the space is no
 * longer held (its booking not pending payment), leaves everything as it is (fail closed) and is logged with ids only:
 * staff settle it in commerce. A matching payment that settles when the quote no longer takes payment (after its
 * validity, by the provider's `paidAt`, or once it is no longer sent or viewed) is recorded on the sale but accepts
 * nothing: the quote settles expired, the held space is let go, and the refund goes through Payments.
 */
export async function onPackagePaid(msg: GuestInvoicePaidV1): Promise<void> {
  const quoteId = quoteIdOfRef(msg.externalRef);
  if (!quoteId || !tryFromPublicId("tenant", msg.tenantId)) return;
  const orm = await getOrm();
  const now = new Date();
  const out = await withTenant(orm, { tenantID: msg.tenantId }, async (em) => {
    await lock(em, msg.tenantId);
    const sale = await em.findOne(HirePackageSaleRow, { quoteId });
    if (!sale) return null;
    if (sale.state === "paid") return null;
    if (sale.state !== "awaiting_payment" || sale.invoiceId !== msg.invoiceId) {
      warn("a package quote's invoice was paid while its sale was not awaiting that payment", {
        quote: quoteId,
        invoice: msg.invoiceId,
        state: sale.state,
      });
      return null;
    }
    const quote = await em.findOne(HireQuoteRow, { id: quoteId });
    if (!quote) return null;
    if (
      !paidMatches(
        { dueNowMinor: quote.totals.dueNowMinor, currency: quote.currency },
        { amountMinor: msg.amountMinor, currency: msg.currency },
      )
    ) {
      warn("a package quote's payment does not match what the quote asked for", {
        quote: quoteId,
        invoice: msg.invoiceId,
      });
      return null;
    }
    // The space must still be held for this sale: a payment for a hold that is gone (cancelled or confirmed by another
    // path) confirms nothing and accepts nothing (fail closed); staff settle it in commerce.
    const booking = sale.bookingId ? await em.findOne(BookingRow, { id: sale.bookingId }) : null;
    if (!booking || booking.status !== "pending_payment") {
      warn("a package quote's invoice was paid while its space was no longer held", {
        quote: quoteId,
        invoice: msg.invoiceId,
        booking: sale.bookingId,
        bookingStatus: booking?.status ?? null,
      });
      return null;
    }
    // The money is recorded either way (money that came in is never dropped). It accepts the quote only while the quote
    // still takes payment at the time the provider says it was paid (`paidAt`): a payment that settles after the quote's
    // validity (one started on a link just before it ended) or for a quote no longer open accepts nothing, the quote
    // settles expired as a read would settle it, the held space is let go, and the refund goes through Payments.
    const paidAt = Number.isFinite(Date.parse(msg.paidAt)) ? new Date(msg.paidAt) : now;
    const taken = quoteTakesPayment(quote, paidAt);
    const n = await em.nativeUpdate(
      HirePackageSaleRow,
      { quoteId, state: "awaiting_payment", version: sale.version },
      {
        state: "paid",
        paidAt: now,
        paidMinor: msg.amountMinor,
        version: sale.version + 1,
        updatedAt: now,
      },
    );
    if (n === 0) return null;
    const was = quote.status;
    const to = taken ? "accepted" : "expired";
    let quoteStatus = was;
    if (was === "sent" || was === "viewed") {
      const moved = await em.nativeUpdate(
        HireQuoteRow,
        { id: quoteId, status: was },
        { status: to, version: quote.version + 1, updatedAt: now },
      );
      if (moved > 0) quoteStatus = to;
    }
    if (taken) {
      booking.orderPaid = true;
      booking.orderId = msg.invoiceId;
      if (booking.depositStatus === "pending") booking.depositStatus = "held";
      booking.status = "confirmed";
    } else {
      booking.status = "cancelled";
      booking.cancelledAt = now;
      booking.cancelReason = PAID_TOO_LATE;
      if (booking.depositStatus === "pending") booking.depositStatus = "none";
      warn("a package quote's invoice was paid after the quote stopped taking payment", {
        quote: quoteId,
        invoice: msg.invoiceId,
        booking: booking.id,
      });
    }
    booking.version += 1;
    await em.flush();
    return { quote, was, quoteStatus, taken, booking };
  });
  if (!out) return;
  if (!out.taken) await letGoAfterLatePayment(msg.tenantId, out.booking);
  await recordSystemAudit(msg.tenantId, "Hire page", {
    action: "hire.package_paid",
    scopePath: out.quote.scopePath,
    target: { type: "hire_quote", id: out.quote.id },
    changes: [
      { field: "status", before: out.was, after: out.quoteStatus, class: "internal" },
      { field: "paidMinor", after: msg.amountMinor, class: "internal" },
      { field: "invoiceId", after: msg.invoiceId, class: "internal" },
      { field: "bookingId", after: out.booking.id, class: "internal" },
      { field: "quoteOpen", after: out.taken, class: "internal" },
      { field: "bookingStatus", after: out.booking.status, class: "internal" },
    ],
    dedupeKey: `hire.package_paid:${out.quote.id}`,
  });
  await announce(
    recordChanged.publish(
      recordChange(msg.tenantId, out.quote.scopePath, "hire_quote", out.quote.id, "update"),
    ),
  );
  await announce(
    recordChanged.publish(
      recordChange(
        msg.tenantId,
        out.booking.scopePath,
        "facility_booking",
        out.booking.id,
        "update",
      ),
    ),
  );
}

export const _packagePaid = new Subscription(guestInvoicePaid, "facilities-package-paid", {
  handler: onPackagePaid,
});

// --- the public offer (an academy's website) ---------------------------------------------------------------------------

export interface SitePackageWire {
  id: string;
  name: string;
  /** event | party */
  kind: string;
  durationMinutes: number;
  /** VAT included, integer minor units. */
  priceMinor: number;
  currency: string;
  maxGuests: number;
  /** The spaces it can be held in: their names and kinds only. */
  spaces: { id: string; name: string; kind: string }[];
  /** The extras the price includes: their names and counts only. */
  included: { name: string; count: number }[];
}

/** Is a flag on for this academy (a website has no session)? A flag that cannot be read counts as off. */
async function onFor(tenantId: string, kind: "capability" | "module", key: string) {
  const as = { authData: authAs({ tenantID: tenantId, name: "Facilities" }) };
  const read =
    kind === "module" ? config.moduleFlag({ key }, as) : config.capabilityFlag({ key }, as);
  return read.then(
    (r) => r.on,
    () => false,
  );
}

/**
 * The public offer of an academy's packages, for its website (apps/sites; the screen waits for its board). Internal and
 * without a session: the website side passes the tenant it resolved from the host (never client input), the contract of
 * `siteSpaceAvailability`. Switched-on packages only, with names, kinds, lengths, prices, the most guests, their spaces'
 * names and the included extras' names: nothing about any hire, hirer or booking. With hire, packages or the payments
 * module off the answer is `not_found` (nothing to probe).
 */
export const siteHirePackages = api(
  { expose: false, method: "POST", path: "/internal/facilities/hire/site-packages" },
  async (req: { tenantId: string }): Promise<{ packages: SitePackageWire[] }> =>
    guard(async () => {
      const notFound = () =>
        coded.notFound(
          "facilities_packages_not_available",
          "events and parties packages are not available",
        );
      if (!tryFromPublicId("tenant", req.tenantId)) throw notFound();
      const on =
        (await onFor(req.tenantId, "capability", "facilities.hireIncome")) &&
        (await onFor(req.tenantId, "capability", PACKAGES_FLAG)) &&
        (await onFor(req.tenantId, "module", "payments"));
      if (!on) throw notFound();
      const orm = await getOrm();
      const { rows, extras } = await withTenant(orm, { tenantID: req.tenantId }, async (em) => {
        const found = await em.find(
          HirePackageRow,
          { active: true },
          { orderBy: { name: "asc", id: "asc" } },
        );
        const ids = [...new Set(found.flatMap((p) => p.included.map((x) => x.extraId)))];
        const ex = ids.length
          ? await em.find(HireExtraRow, { id: { $in: ids }, active: true })
          : [];
        return { rows: found, extras: ex };
      });
      // The spaces' names and kinds from scheduling's tenant-keyed site read (no title, team, coach or person).
      const now = Date.now();
      const { resources } = await scheduling.siteSpaceOccupancy({
        tenantId: req.tenantId,
        from: new Date(now).toISOString(),
        to: new Date(now + 60_000).toISOString(),
      });
      return {
        packages: rows.map((p) => ({
          id: p.id,
          name: p.name,
          kind: p.kind,
          durationMinutes: p.durationMinutes,
          priceMinor: p.priceMinor,
          currency: p.currency,
          maxGuests: p.maxGuests,
          spaces: p.spaceIds.flatMap((id) => {
            const r = resources.find((x) => x.id === id);
            return r ? [{ id: r.id, name: r.name, kind: r.kind }] : [];
          }),
          included: p.included.flatMap((x) => {
            const e = extras.find((row) => row.id === x.extraId);
            return e ? [{ name: e.name, count: x.count }] : [];
          }),
        })),
      };
    }),
);
