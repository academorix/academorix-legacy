import {
  eligibilityOf,
  offerTerms,
  versionInEffect,
  type Eligibility,
  type OfferKind,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, tryFromPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";

import { guard, coded } from "#lib/errors";
import {
  actorUserId,
  tenantRoot,
  userActor,
  writeOp,
  type Tx,
} from "../../commerce/services/op.service";
import { me, read, staff, today, type Caller } from "../../commerce/services/shared.service";
import { gate } from "../../commerce/functions/gate.function";

/*
 * The versioned price book admin (spec 058 E.7; tables from migration 16). `pricing.manage` only.
 *
 * - Offers are the heads: plans (`membership_plans`), packs (`products` kind `session_pack`) and
 *   PAYG rates (`payg_rates`, created here with their selector).
 * - A price version is append-only: a price change is a new version with today's or a future
 *   `effectiveFrom` (a future date = scheduled). Archiving stops a version applying; it is never
 *   edited.
 * - Credit rules (units per session by selector) are versioned per rule the same way.
 *
 * Every query runs under the caller's tenant (RLS + the explicit tenant filter). A selector's
 * programme path must sit inside the caller's own `pricing.manage` grant, so a path from another
 * tenant (or another branch) is refused before anything is written.
 */

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const LTREE = /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$/;

/** A version's terms on the wire: plan fields, pack fields, or none (PAYG); see `offerTerms`. */
export interface TermsWire {
  allowanceMode?: "fixed_cycle" | "weekly_frequency";
  sessionsPerCycle?: number | null;
  sessionsPerWeek?: number | null;
  allowedDays?: number[];
  cycleAnchor?: "calendar_month" | "subscription_start";
  graceDays?: number;
  reserveOnBooking?: boolean;
  carryoverMax?: number;
  credits?: number;
  validityDays?: number;
}

/** `Eligibility` on the wire (missing / empty = any). */
export interface EligibilityWire {
  kinds: string[];
  scopePaths: string[];
  minAge: number | null;
  maxAge: number | null;
  resourceIds: string[];
  coachIds: string[];
  weekdays: number[];
}

const iso = (v: string | Date | null) => (v === null ? null : new Date(v).toISOString());

// ─── selectors ───────────────────────────────────────────────────────────────────────────────

export interface SelectorWire {
  /** Session kind; null = any. */
  kind: string | null;
  /** Programme / team scope path (subtree); null = any. */
  scopePath: string | null;
  /** Venue resource id (`res_…`); null = any. */
  resourceId: string | null;
  /** Coach staff id (`stf_…`); null = any. */
  coachId: string | null;
}

interface SelectorRow {
  kind: string | null;
  scope_path: string | null;
  resource_id: string | null;
  coach_id: string | null;
}

const selectorOut = (r: SelectorRow): SelectorWire => ({
  kind: r.kind,
  scopePath: r.scope_path,
  resourceId: r.resource_id ? toPublicId("resource", r.resource_id) : null,
  coachId: r.coach_id ? toPublicId("staff", r.coach_id) : null,
});

/** A scope path the caller may price: well-formed and inside their `pricing.manage` grant. */
function ownPath(a: Caller, path: string, field: string): string {
  if (!LTREE.test(path) || path.length > 500)
    throw coded.invalidArgument(
      "commerce_price_book_invalid_input",
      `${field} is not a scope path`,
    );
  try {
    staff(a, "pricing.manage", path);
  } catch {
    throw coded.invalidArgument(
      "commerce_price_book_invalid_input",
      `${field} is outside your academy`,
    );
  }
  return path;
}

/** The checked selector as stored (uuids for venue / coach). */
function selectorIn(a: Caller, s: Partial<SelectorWire> | undefined) {
  const kind = s?.kind?.trim() || null;
  if (kind && kind.length > 60)
    throw coded.invalidArgument("commerce_kind_is_too_long", "kind is too long");
  return {
    kind,
    scopePath: s?.scopePath ? ownPath(a, s.scopePath, "scopePath") : null,
    resourceId: s?.resourceId ? fromPublicId("resource", s.resourceId) : null,
    coachId: s?.coachId ? fromPublicId("staff", s.coachId) : null,
  };
}

/** Eligibility with its scope paths checked like a selector's and ids checked by prefix. */
export function eligibilityIn(a: Caller, input: Partial<EligibilityWire> | undefined): Eligibility {
  const e = eligibilityOf(input ?? {});
  e.scopePaths.forEach((p) => ownPath(a, p, "eligibility.scopePaths"));
  e.resourceIds.forEach((r) => fromPublicId("resource", r));
  e.coachIds.forEach((c) => fromPublicId("staff", c));
  return e;
}

function dates(from: string, until: string | null | undefined): void {
  for (const [k, v] of [
    ["effectiveFrom", from],
    ["effectiveUntil", until],
  ] as const)
    if (v != null && (!DATE.test(v) || Number.isNaN(Date.parse(v))))
      throw coded.invalidArgument(
        "commerce_price_book_invalid_input",
        `${k} must be a date (YYYY-MM-DD)`,
      );
  if (from < today())
    throw coded.invalidArgument(
      "commerce_effectivefrom_cannot_be_in_past",
      "effectiveFrom cannot be in the past",
    );
  if (until != null && until <= from)
    throw coded.invalidArgument(
      "commerce_effectiveuntil_must_be_after_effectivefrom",
      "effectiveUntil must be after effectiveFrom",
    );
}

/** Serialises version numbering per key inside the write transaction. */
const lockFor = (tx: Tx, key: string) =>
  tx.em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [`${tx.tenantID}|${key}`]);

const createdBy = (tx: Tx) => {
  const u = actorUserId(tx.actor);
  return u ? fromPublicId("user", u) : null;
};

// ─── offers + price versions ─────────────────────────────────────────────────────────────────

export interface PriceVersionWire {
  id: string;
  offerKind: OfferKind;
  offerId: string;
  version: number;
  effectiveFrom: string;
  effectiveUntil: string | null;
  priceMinor: number;
  currency: string;
  terms: TermsWire;
  eligibility: EligibilityWire;
  createdAt: string;
  archivedAt: string | null;
}

interface VersionRow {
  id: string;
  offer_kind: OfferKind;
  offer_id: string;
  version: number;
  effective_from: string;
  effective_until: string | null;
  price_minor: string | number;
  currency: string;
  terms: TermsWire;
  eligibility: Partial<EligibilityWire>;
  created_at: string | Date;
  archived_at: string | Date | null;
}

const OFFER_ID_KIND = { plan: "plan", pack: "product", payg: "paygRate" } as const;

const versionOut = (r: VersionRow): PriceVersionWire => ({
  id: toPublicId("priceVersion", r.id),
  offerKind: r.offer_kind,
  offerId: toPublicId(OFFER_ID_KIND[r.offer_kind], r.offer_id),
  version: r.version,
  effectiveFrom: r.effective_from,
  effectiveUntil: r.effective_until,
  priceMinor: Number(r.price_minor),
  currency: r.currency,
  terms: r.terms,
  eligibility: eligibilityOf(r.eligibility) as EligibilityWire,
  createdAt: iso(r.created_at)!,
  archivedAt: iso(r.archived_at),
});

const VERSIONS = `SELECT id::text AS id, offer_kind, offer_id::text AS offer_id, version,
         effective_from::text AS effective_from, effective_until::text AS effective_until,
         price_minor, currency, terms, eligibility, created_at, archived_at
    FROM price_versions WHERE tenant_id = ${TENANT}`;

/** An offer public id → its kind and row uuid (`pln_` plan, `prd_` pack, `prt_` PAYG rate). */
function offerRef(id: string): { kind: OfferKind; uuid: string } {
  for (const kind of ["plan", "pack", "payg"] as const) {
    const uuid = tryFromPublicId(OFFER_ID_KIND[kind], id);
    if (uuid) return { kind, uuid };
  }
  throw coded.invalidArgument(
    "commerce_offerid_must_be_plan_pack",
    "offerId must be a plan, pack or PAYG rate id",
  );
}

interface OfferHead {
  name: string;
  active: boolean;
  currency: string | null;
}

/** The offer head inside the tenant, or null (another tenant's id reads as missing). */
async function offerHead(
  em: EntityManager,
  ref: { kind: OfferKind; uuid: string },
): Promise<OfferHead | null> {
  const sql = {
    plan: `SELECT name, active, currency FROM membership_plans WHERE tenant_id = ${TENANT} AND id = ?`,
    pack: `SELECT name, active, currency FROM products
            WHERE tenant_id = ${TENANT} AND id = ? AND kind = 'session_pack'`,
    payg: `SELECT name, active, NULL::text AS currency FROM payg_rates WHERE tenant_id = ${TENANT} AND id = ?`,
  }[ref.kind];
  return (await em.execute<OfferHead[]>(sql, [ref.uuid]))[0] ?? null;
}

export interface OfferWire {
  kind: OfferKind;
  id: string;
  name: string;
  active: boolean;
  /** PAYG rates only. */
  selector: SelectorWire | null;
  /** The version in effect today, if any. */
  current: PriceVersionWire | null;
  /** Published versions starting after today (scheduled), earliest first. */
  scheduled: PriceVersionWire[];
}

/** `GET /commerce/admin/pricing/offers` — plans, packs and PAYG rates with today's price. */
export const listPricingOffers = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/pricing/offers",
  },
  async (): Promise<{ offers: OfferWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "pricing.manage");
      return read(a, async (em) => {
        type Head = SelectorRow & { kind_: OfferKind; id: string; name: string; active: boolean };
        const heads = await em.execute<Head[]>(
          `SELECT 'plan' AS kind_, id::text AS id, name, active, NULL AS kind, NULL AS scope_path,
                  NULL AS resource_id, NULL AS coach_id
             FROM membership_plans WHERE tenant_id = ${TENANT}
           UNION ALL
           SELECT 'pack', id::text, name, active, NULL, NULL, NULL, NULL
             FROM products WHERE tenant_id = ${TENANT} AND kind = 'session_pack'
           UNION ALL
           SELECT 'payg', id::text, name, active, kind, scope_path::text, resource_id::text, coach_id::text
             FROM payg_rates WHERE tenant_id = ${TENANT}
           ORDER BY 1, 3 LIMIT 500`,
        );
        const rows = (
          await em.execute<VersionRow[]>(`${VERSIONS} AND archived_at IS NULL LIMIT 5000`)
        ).map(versionOut);
        const on = today();
        return {
          offers: heads.map((h) => {
            const id = toPublicId(OFFER_ID_KIND[h.kind_], h.id);
            const mine = rows.filter((v) => v.offerId === id);
            return {
              kind: h.kind_,
              id,
              name: h.name,
              active: h.active,
              selector: h.kind_ === "payg" ? selectorOut(h) : null,
              current: versionInEffect(mine, on),
              scheduled: mine
                .filter((v) => v.effectiveFrom > on)
                .sort((x, y) => (x.effectiveFrom < y.effectiveFrom ? -1 : 1)),
            };
          }),
        };
      });
    }),
);

interface ListVersionsRequest {
  offerId: Query<"offerId">;
}

/** `GET /commerce/admin/pricing/versions?offerId=` — every version of one offer, newest first. */
export const listPriceVersions = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/pricing/versions",
  },
  async (req: ListVersionsRequest): Promise<{ versions: PriceVersionWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "pricing.manage");
      const ref = offerRef(req.offerId);
      const rows = await read(a, (em) =>
        em.execute<VersionRow[]>(
          `${VERSIONS} AND offer_kind = ? AND offer_id = ? ORDER BY version DESC LIMIT 200`,
          [ref.kind, ref.uuid],
        ),
      );
      return { versions: rows.map(versionOut) };
    }),
);

interface PublishPriceRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** `pln_…`, `prd_…` (a session pack) or `prt_…`. */
  offerId: string;
  /** First day it applies (YYYY-MM-DD; today, or later to schedule). */
  effectiveFrom: string;
  /** Exclusive end; omitted = open-ended. */
  effectiveUntil?: string | null;
  priceMinor: number;
  currency: string;
  /** Plan: allowance terms; pack: credits + validityDays (see `offerTerms`). */
  terms?: TermsWire;
  eligibility?: Partial<EligibilityWire>;
}

/** `POST /commerce/admin/pricing/versions` — publish (or schedule) a new price version. */
export const publishPriceVersion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/pricing/versions",
    tags: ["financial"],
  },
  async (req: PublishPriceRequest): Promise<PriceVersionWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "pricing.manage");
      const ref = offerRef(req.offerId);
      dates(req.effectiveFrom, req.effectiveUntil);
      if (!Number.isSafeInteger(req.priceMinor) || req.priceMinor < 0)
        throw coded.invalidArgument(
          "commerce_priceminor_must_be_whole_minor_units_0",
          "priceMinor must be whole minor units ≥ 0",
        );
      if (!/^[A-Z]{3}$/.test(req.currency))
        throw coded.invalidArgument(
          "commerce_currency_is_iso_4217_code_2",
          "currency is an ISO 4217 code",
        );
      const terms = offerTerms(ref.kind, { ...req.terms });
      const eligibility = eligibilityIn(a, req.eligibility);

      return writeOp(
        userActor(a),
        { op: "publishPriceVersion", key: req.idempotencyKey, request: req },
        async (tx) => {
          const head = await offerHead(tx.em, ref);
          if (!head) throw coded.notFound("commerce_offer_not_found", "offer not found");
          if (!head.active)
            throw coded.failedPrecondition("commerce_offer_is_archived", "offer is archived");
          if (head.currency && head.currency !== req.currency)
            throw coded.invalidArgument(
              "commerce_currency_must_be_offer_s_currency",
              `currency must be the offer's currency (${head.currency})`,
            );
          await lockFor(tx, `price_versions|${ref.uuid}`);
          const next = await tx.em.execute<{ next: number }[]>(
            `SELECT COALESCE(MAX(version), 0) + 1 AS next FROM price_versions
              WHERE tenant_id = ${TENANT} AND offer_kind = ? AND offer_id = ?`,
            [ref.kind, ref.uuid],
          );
          const version = Number(next[0]?.next ?? 1);
          const id = fromPublicId("priceVersion", newPublicId("priceVersion"));
          await tx.em.execute(
            `INSERT INTO price_versions (id, tenant_id, offer_kind, offer_id, version, effective_from,
               effective_until, price_minor, currency, terms, eligibility, created_by, created_at)
             VALUES (?, ${TENANT}, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, ?)`,
            [
              id,
              ref.kind,
              ref.uuid,
              version,
              req.effectiveFrom,
              req.effectiveUntil ?? null,
              req.priceMinor,
              req.currency,
              JSON.stringify(terms),
              JSON.stringify(eligibility),
              createdBy(tx),
              tx.now.toISOString(),
            ],
          );
          const row = (await tx.em.execute<VersionRow[]>(`${VERSIONS} AND id = ?`, [id]))[0]!;
          await tx.audit({
            action: "settings.updated",
            scopePath: await tenantRoot(tx),
            target: {
              type: "settings",
              id: toPublicId("priceVersion", id),
              label: `${head.name} v${version}`,
            },
            changes: [
              { field: "priceMinor", after: req.priceMinor, class: "public" },
              { field: "effectiveFrom", after: req.effectiveFrom, class: "public" },
            ],
          });
          return versionOut(row);
        },
      );
    }),
);

interface ArchiveRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
}

/** `PUT /commerce/admin/pricing/versions/:id/archive` — stop a version applying (no-op when archived). */
export const archivePriceVersion = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/commerce/admin/pricing/versions/:id/archive",
    tags: ["financial"],
  },
  async (req: ArchiveRequest): Promise<PriceVersionWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "pricing.manage");
      const uuid = fromPublicId("priceVersion", req.id);
      return writeOp(
        userActor(a),
        { op: "archivePriceVersion", key: req.idempotencyKey, request: req },
        async (tx) => {
          const get = async () =>
            (await tx.em.execute<VersionRow[]>(`${VERSIONS} AND id = ?`, [uuid]))[0] ?? null;
          const row = await get();
          if (!row)
            throw coded.notFound("commerce_price_version_not_found", "price version not found");
          if (row.archived_at) return versionOut(row);
          await tx.em.execute(
            `UPDATE price_versions SET archived_at = ?
              WHERE tenant_id = ${TENANT} AND id = ? AND archived_at IS NULL`,
            [tx.now.toISOString(), uuid],
          );
          await tx.audit({
            action: "settings.updated",
            scopePath: await tenantRoot(tx),
            target: { type: "settings", id: req.id, label: `Price v${row.version}` },
            changes: [
              { field: "archivedAt", before: null, after: tx.now.toISOString(), class: "public" },
            ],
          });
          return versionOut((await get())!);
        },
      );
    }),
);

// ─── PAYG rate heads ─────────────────────────────────────────────────────────────────────────

export interface PaygRateWire {
  id: string;
  name: string;
  selector: SelectorWire;
  active: boolean;
  createdAt: string;
}

type RateRow = SelectorRow & {
  id: string;
  name: string;
  active: boolean;
  created_at: string | Date;
};

const RATES = `SELECT id::text AS id, name, kind, scope_path::text AS scope_path,
         resource_id::text AS resource_id, coach_id::text AS coach_id, active, created_at
    FROM payg_rates WHERE tenant_id = ${TENANT}`;

const rateOut = (r: RateRow): PaygRateWire => ({
  id: toPublicId("paygRate", r.id),
  name: r.name,
  selector: selectorOut(r),
  active: r.active,
  createdAt: iso(r.created_at)!,
});

interface CreateRateRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  name: string;
  /** Omitted fields match any session; the most specific rate wins (coach > venue > programme > kind). */
  selector?: Partial<SelectorWire>;
}

/** `POST /commerce/admin/pricing/rates` — a PAYG rate head; price it with a version. */
export const createPaygRate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/pricing/rates",
    tags: ["financial"],
  },
  async (req: CreateRateRequest): Promise<PaygRateWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "pricing.manage");
      const name = req.name?.trim();
      if (!name || name.length > 120)
        throw coded.invalidArgument("commerce_give_rate_name_120", "Give the rate a name (≤ 120)");
      const s = selectorIn(a, req.selector);
      return writeOp(
        userActor(a),
        { op: "createPaygRate", key: req.idempotencyKey, request: req },
        async (tx) => {
          const id = fromPublicId("paygRate", newPublicId("paygRate"));
          await tx.em.execute(
            `INSERT INTO payg_rates (id, tenant_id, name, kind, scope_path, resource_id, coach_id,
               active, created_at, updated_at)
             VALUES (?, ${TENANT}, ?, ?, ?::ltree, ?, ?, true, ?, ?)`,
            [
              id,
              name,
              s.kind,
              s.scopePath,
              s.resourceId,
              s.coachId,
              tx.now.toISOString(),
              tx.now.toISOString(),
            ],
          );
          await tx.audit({
            action: "settings.updated",
            scopePath: await tenantRoot(tx),
            target: { type: "settings", id: toPublicId("paygRate", id), label: name },
            changes: [{ field: "active", before: null, after: true, class: "public" }],
          });
          return rateOut((await tx.em.execute<RateRow[]>(`${RATES} AND id = ?`, [id]))[0]!);
        },
      );
    }),
);

/** `PUT /commerce/admin/pricing/rates/:id/archive` — stop new sales at this rate (no-op when archived). */
export const archivePaygRate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/commerce/admin/pricing/rates/:id/archive",
    tags: ["financial"],
  },
  async (req: ArchiveRequest): Promise<PaygRateWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "pricing.manage");
      const uuid = fromPublicId("paygRate", req.id);
      return writeOp(
        userActor(a),
        { op: "archivePaygRate", key: req.idempotencyKey, request: req },
        async (tx) => {
          const get = async () =>
            (await tx.em.execute<RateRow[]>(`${RATES} AND id = ?`, [uuid]))[0] ?? null;
          const row = await get();
          if (!row) throw coded.notFound("commerce_rate_not_found", "rate not found");
          if (!row.active) return rateOut(row);
          await tx.em.execute(
            `UPDATE payg_rates SET active = false, updated_at = ? WHERE tenant_id = ${TENANT} AND id = ?`,
            [tx.now.toISOString(), uuid],
          );
          await tx.audit({
            action: "settings.updated",
            scopePath: await tenantRoot(tx),
            target: { type: "settings", id: req.id, label: row.name },
            changes: [{ field: "active", before: true, after: false, class: "public" }],
          });
          return rateOut((await get())!);
        },
      );
    }),
);

// ─── credit rules ────────────────────────────────────────────────────────────────────────────

export interface CreditRuleVersionWire {
  ruleId: string;
  version: number;
  effectiveFrom: string;
  effectiveUntil: string | null;
  selector: SelectorWire;
  units: number;
  createdAt: string;
  archivedAt: string | null;
}

type RuleRow = SelectorRow & {
  rule_id: string;
  version: number;
  effective_from: string;
  effective_until: string | null;
  units: number;
  created_at: string | Date;
  archived_at: string | Date | null;
};

const RULES = `SELECT rule_id::text AS rule_id, version, effective_from::text AS effective_from,
         effective_until::text AS effective_until, kind, scope_path::text AS scope_path,
         resource_id::text AS resource_id, coach_id::text AS coach_id, units, created_at, archived_at
    FROM credit_rules WHERE tenant_id = ${TENANT}`;

const ruleOut = (r: RuleRow): CreditRuleVersionWire => ({
  ruleId: toPublicId("creditRule", r.rule_id),
  version: r.version,
  effectiveFrom: r.effective_from,
  effectiveUntil: r.effective_until,
  selector: selectorOut(r),
  units: r.units,
  createdAt: iso(r.created_at)!,
  archivedAt: iso(r.archived_at),
});

/** `GET /commerce/admin/pricing/credit-rules` — every rule version, newest first. */
export const listCreditRules = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/pricing/credit-rules",
  },
  async (): Promise<{ rules: CreditRuleVersionWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "pricing.manage");
      const rows = await read(a, (em) =>
        em.execute<RuleRow[]>(`${RULES} ORDER BY created_at DESC, version DESC LIMIT 500`),
      );
      return { rules: rows.map(ruleOut) };
    }),
);

interface PublishRuleRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** An existing rule (`crr_…`) to version; omitted = a new rule. */
  ruleId?: string | null;
  selector?: Partial<SelectorWire>;
  /** Units a matching session costs from a credit lot (≥ 1; no rule = 1). */
  units: number;
  effectiveFrom: string;
  effectiveUntil?: string | null;
}

/** `POST /commerce/admin/pricing/credit-rules` — publish a credit-rule version. */
export const publishCreditRule = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/pricing/credit-rules",
    tags: ["financial"],
  },
  async (req: PublishRuleRequest): Promise<CreditRuleVersionWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "pricing.manage");
      if (!Number.isSafeInteger(req.units) || req.units < 1 || req.units > 100)
        throw coded.invalidArgument(
          "commerce_units_must_be_whole_number",
          "units must be a whole number from 1 to 100",
        );
      dates(req.effectiveFrom, req.effectiveUntil);
      const s = selectorIn(a, req.selector);
      const existing = req.ruleId ? fromPublicId("creditRule", req.ruleId) : null;
      return writeOp(
        userActor(a),
        { op: "publishCreditRule", key: req.idempotencyKey, request: req },
        async (tx) => {
          const ruleId = existing ?? fromPublicId("creditRule", newPublicId("creditRule"));
          await lockFor(tx, `credit_rules|${ruleId}`);
          const next = await tx.em.execute<{ next: number }[]>(
            `SELECT COALESCE(MAX(version), 0) + 1 AS next FROM credit_rules
              WHERE tenant_id = ${TENANT} AND rule_id = ?`,
            [ruleId],
          );
          const version = Number(next[0]?.next ?? 1);
          if (existing && version === 1)
            throw coded.notFound("commerce_credit_rule_not_found", "credit rule not found");
          await tx.em.execute(
            `INSERT INTO credit_rules (id, tenant_id, rule_id, version, effective_from, effective_until,
               kind, scope_path, resource_id, coach_id, units, created_by, created_at)
             VALUES (gen_random_uuid(), ${TENANT}, ?, ?, ?, ?, ?, ?::ltree, ?, ?, ?, ?, ?)`,
            [
              ruleId,
              version,
              req.effectiveFrom,
              req.effectiveUntil ?? null,
              s.kind,
              s.scopePath,
              s.resourceId,
              s.coachId,
              req.units,
              createdBy(tx),
              tx.now.toISOString(),
            ],
          );
          await tx.audit({
            action: "settings.updated",
            scopePath: await tenantRoot(tx),
            target: {
              type: "settings",
              id: toPublicId("creditRule", ruleId),
              label: `Credit rule v${version}`,
            },
            changes: [{ field: "units", after: req.units, class: "public" }],
          });
          const row = await tx.em.execute<RuleRow[]>(`${RULES} AND rule_id = ? AND version = ?`, [
            ruleId,
            version,
          ]);
          return ruleOut(row[0]!);
        },
      );
    }),
);

/** `PUT /commerce/admin/pricing/credit-rules/:id/archive` — archive every live version of a rule. */
export const archiveCreditRule = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/commerce/admin/pricing/credit-rules/:id/archive",
  },
  async (req: ArchiveRequest): Promise<{ archived: number }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("memberships", a.tenantID);
      staff(a, "pricing.manage");
      const ruleId = fromPublicId("creditRule", req.id);
      return writeOp(
        userActor(a),
        { op: "archiveCreditRule", key: req.idempotencyKey, request: req },
        async (tx) => {
          const known = await tx.em.execute<{ n: number }[]>(
            `SELECT COUNT(*)::int AS n FROM credit_rules WHERE tenant_id = ${TENANT} AND rule_id = ?`,
            [ruleId],
          );
          if (!known[0]?.n)
            throw coded.notFound("commerce_credit_rule_not_found", "credit rule not found");
          const done = await tx.em.execute<{ id: string }[]>(
            `UPDATE credit_rules SET archived_at = ?
              WHERE tenant_id = ${TENANT} AND rule_id = ? AND archived_at IS NULL RETURNING id`,
            [tx.now.toISOString(), ruleId],
          );
          if (done.length)
            await tx.audit({
              action: "settings.updated",
              scopePath: await tenantRoot(tx),
              target: { type: "settings", id: req.id, label: "Credit rule" },
              changes: [
                { field: "archivedAt", before: null, after: tx.now.toISOString(), class: "public" },
              ],
            });
          return { archived: done.length };
        },
      );
    }),
);
