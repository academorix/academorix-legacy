import { randomUUID } from "node:crypto";

import {
  ANY_ELIGIBILITY,
  addDaysIso,
  assertUnitsBalanced,
  bookingPolicy,
  entitlementKeys,
  unitMoves,
  versionInEffect,
  type BookingPolicy,
  type Eligibility,
  type EntitlementTxnKind,
  type FundingGrant,
  type GrantSource,
  type UnitEntry,
  firstCycleWorking,
  prorateFirstCycle,
  weeklyAllowanceUnits,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { warn } from "encore.dev/log";

import { actorUserId, type Tx } from "../../commerce/services/op.service";
import { OrderRow, ProductRow, type Invoice } from "../../../database/entities/entities";
import { bookingPolicySettings } from "../../settings/listeners/settings-read.listener";
import { deferPackSale } from "../functions/deferred.function";
import { stageNotice } from "../functions/notices.function";

/*
 * The session-unit ledger on rows (spec 058 §4, §5.2; migration 16): grants, balanced unit txns
 * and the per-athlete view funding reads. Every txn key and grant key is unique per tenant, so a
 * replay (webhook redelivery, cron rerun, retried booking) posts once. Balances are SUMs.
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

export interface UnitTxnInput {
  kind: EntitlementTxnKind;
  key: string;
  athleteUuid: string;
  bookingUuid?: string | null;
  entries: UnitEntry[];
  reason?: string | null;
}

/** Post one balanced unit txn; a key already posted is a no-op (`created: false`). */
export async function postUnits(tx: Tx, input: UnitTxnInput): Promise<{ created: boolean }> {
  assertUnitsBalanced(input.entries);
  const id = randomUUID();
  const user = actorUserId(tx.actor);
  const rows = await tx.em.execute<{ id: string }[]>(
    `INSERT INTO entitlement_txns (id, tenant_id, kind, key, athlete_id, booking_id, reason, actor_user_id, at)
     VALUES (?, ${T}, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (tenant_id, key) DO NOTHING RETURNING id`,
    [
      id,
      input.kind,
      input.key,
      input.athleteUuid,
      input.bookingUuid ?? null,
      input.reason ?? null,
      user ? fromPublicId("user", user) : null,
      tx.now.toISOString(),
    ],
  );
  if (!rows.length) return { created: false };
  for (const e of input.entries)
    await tx.em.execute(
      `INSERT INTO entitlement_entries (tenant_id, txn_id, grant_id, bucket, units) VALUES (${T}, ?, ?, ?, ?)`,
      [id, e.grantId, e.bucket, e.units],
    );
  return { created: true };
}

export interface GrantInput {
  key: string;
  source: GrantSource;
  athleteUuid: string;
  payerUuid: string;
  units: number;
  validFrom: string;
  expiresOn: string | null;
  membershipUuid?: string | null;
  invoiceUuid?: string | null;
  priceVersionId?: string | null;
  cycle?: { start: string; end: string } | null;
  eligibility?: Record<string, unknown>;
  /** Required for staff-made lots (`adjustment`, `exception`): stored on the grant. */
  reason?: string | null;
  /** The unit txn that issues the lot; staff lots post `adjust` / `exception` (default `grant`). */
  txnKind?: "grant" | "adjust" | "exception";
}

/** Issue a lot (row + `grant` txn issued → available). The same key grants once. */
export async function grantUnits(
  tx: Tx,
  g: GrantInput,
): Promise<{ created: boolean; grantUuid: string | null }> {
  const id = fromPublicId("entitlementGrant", newPublicId("entitlementGrant"));
  const actorUser = g.reason ? actorUserId(tx.actor) : null;
  const rows = await tx.em.execute<{ id: string }[]>(
    `INSERT INTO entitlement_grants (id, tenant_id, grant_key, athlete_id, payer_user_id, source,
       membership_id, invoice_id, price_version_id, units, valid_from, expires_on, cycle_start,
       cycle_end, eligibility, reason, granted_by, granted_at)
     VALUES (?, ${T}, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?)
     ON CONFLICT (tenant_id, grant_key) DO NOTHING RETURNING id`,
    [
      id,
      g.key,
      g.athleteUuid,
      g.payerUuid,
      g.source,
      g.membershipUuid ?? null,
      g.invoiceUuid ?? null,
      g.priceVersionId ?? null,
      g.units,
      g.validFrom,
      g.expiresOn,
      g.cycle?.start ?? null,
      g.cycle?.end ?? null,
      JSON.stringify(g.eligibility ?? {}),
      g.reason ?? null,
      actorUser ? fromPublicId("user", actorUser) : null,
      tx.now.toISOString(),
    ],
  );
  if (!rows.length) return { created: false, grantUuid: null };
  await postUnits(tx, {
    kind: g.txnKind ?? "grant",
    key: `${g.txnKind ?? "grant"}:${g.key}`,
    athleteUuid: g.athleteUuid,
    entries: unitMoves.grant(id, g.units),
    reason: g.reason ?? null,
  });
  return { created: true, grantUuid: id };
}

/** A stored eligibility snapshot as the domain type; a missing or odd field means "any". */
export function asEligibility(raw: unknown): Eligibility {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const list = <V>(v: unknown, ok: (x: unknown) => boolean): V[] =>
    Array.isArray(v) ? (v.filter(ok) as V[]) : [];
  const str = (x: unknown) => typeof x === "string";
  const age = (v: unknown) => (Number.isInteger(v) ? (v as number) : null);
  return {
    ...ANY_ELIGIBILITY,
    kinds: list(o.kinds, str),
    scopePaths: list(o.scopePaths, str),
    resourceIds: list(o.resourceIds, str),
    coachIds: list(o.coachIds, str),
    weekdays: list(o.weekdays, Number.isInteger),
    minAge: age(o.minAge),
    maxAge: age(o.maxAge),
  };
}

/**
 * The athlete's grants with their available units. `lock` takes the rows `FOR UPDATE` (the
 * caller already holds the athlete's advisory lock), so two bookings never spend one unit.
 * An allowance whose membership is not active / past_due is frozen: kept, not usable.
 */
export async function athleteGrants(
  em: EntityManager,
  athleteUuid: string,
  lock = false,
): Promise<FundingGrant[]> {
  if (lock)
    await em.execute(
      `SELECT id FROM entitlement_grants WHERE tenant_id = ${T} AND athlete_id = ? FOR UPDATE`,
      [athleteUuid],
    );
  const rows = await em.execute<
    {
      id: string;
      source: GrantSource;
      valid_from: string;
      expires_on: string | null;
      granted_at: string | Date;
      eligibility: unknown;
      available: string | number;
      frozen: boolean;
    }[]
  >(
    `SELECT g.id::text AS id, g.source, g.valid_from::text AS valid_from,
            g.expires_on::text AS expires_on, g.granted_at, g.eligibility,
            COALESCE((SELECT SUM(e.units) FROM entitlement_entries e
                       WHERE e.tenant_id = g.tenant_id AND e.grant_id = g.id
                         AND e.bucket = 'available'), 0) AS available,
            (g.source = 'allowance' AND m.id IS NOT NULL
               AND m.status NOT IN ('active', 'past_due')) AS frozen
       FROM entitlement_grants g
       LEFT JOIN memberships m ON m.tenant_id = g.tenant_id AND m.id = g.membership_id
      WHERE g.tenant_id = ${T} AND g.athlete_id = ?`,
    [athleteUuid],
  );
  return rows.map((r) => ({
    id: r.id,
    source: r.source,
    validFrom: r.valid_from,
    expiresOn: r.expires_on,
    grantedAt: new Date(r.granted_at).toISOString(),
    eligibility: asEligibility(r.eligibility),
    available: Number(r.available),
    frozen: r.frozen,
  }));
}

export interface PriceVersionRow {
  id: string;
  version: number;
  effectiveFrom: string;
  effectiveUntil: string | null;
  priceMinor: number;
  currency: string;
  terms: Record<string, unknown>;
  eligibility: Record<string, unknown>;
}

/** The unarchived price version of one offer in effect on `on` (null when none is published). */
export async function priceInEffect(
  em: EntityManager,
  offerKind: "plan" | "pack" | "payg",
  offerUuid: string,
  on: string,
): Promise<PriceVersionRow | null> {
  const rows = await em.execute<
    {
      id: string;
      version: number;
      effective_from: string;
      effective_until: string | null;
      price_minor: string | number;
      currency: string;
      terms: Record<string, unknown>;
      eligibility: Record<string, unknown>;
    }[]
  >(
    `SELECT id::text AS id, version, effective_from::text AS effective_from,
            effective_until::text AS effective_until, price_minor, currency, terms, eligibility
       FROM price_versions
      WHERE tenant_id = ${T} AND offer_kind = ? AND offer_id = ? AND archived_at IS NULL
        AND effective_from <= ?`,
    [offerKind, offerUuid, on],
  );
  return versionInEffect(
    rows.map((r) => ({
      id: r.id,
      version: r.version,
      effectiveFrom: r.effective_from,
      effectiveUntil: r.effective_until,
      priceMinor: Number(r.price_minor),
      currency: r.currency,
      terms: r.terms ?? {},
      eligibility: r.eligibility ?? {},
    })),
    on,
  );
}

const POLICY_PATH = /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$/;

/**
 * The booking-policy version in effect on `on` for a session on `scopePath` (its programme), or
 * null when none is published. The most specific published path that holds the session wins: a
 * programme version (policies.ts, `scopePath`) over the academy-wide one (the tenant root, a
 * one-label path). With no `scopePath` (or a malformed one) only academy-wide versions count.
 */
export async function policyInEffect(
  em: EntityManager,
  on: string,
  scopePath?: string | null,
): Promise<{ id: string; policy: BookingPolicy } | null> {
  const path =
    scopePath && scopePath.length <= 500 && POLICY_PATH.test(scopePath) ? scopePath : null;
  const rows = await em.execute<
    {
      id: string;
      version: number;
      depth: number;
      effective_from: string;
      effective_until: string | null;
      terms: Record<string, unknown>;
    }[]
  >(
    `SELECT id::text AS id, version, nlevel(scope_path) AS depth,
            effective_from::text AS effective_from,
            effective_until::text AS effective_until, terms
       FROM policy_versions
      WHERE tenant_id = ${T} AND archived_at IS NULL AND effective_from <= ?
        AND (nlevel(scope_path) = 1 ${path ? "OR scope_path @> ?::ltree" : ""})`,
    path ? [on, path] : [on],
  );
  // Deepest path first: a programme's own line, then its parents, then the academy-wide line.
  const depths = [...new Set(rows.map((r) => Number(r.depth)))].sort((x, y) => y - x);
  for (const depth of depths) {
    const v = versionInEffect(
      rows
        .filter((r) => Number(r.depth) === depth)
        .map((r) => ({
          id: r.id,
          version: r.version,
          effectiveFrom: r.effective_from,
          effectiveUntil: r.effective_until,
          terms: r.terms,
        })),
      on,
    );
    if (v) return { id: v.id, policy: bookingPolicy(v.terms) };
  }
  return null;
}

const int = (v: unknown, min: number): number | null =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min ? v : null;

/**
 * E.9 packs: an invoice became paid → one lot per paid `session_pack` order line, keyed
 * `pack:<invoice>:<line>` (a redelivered webhook or replayed payment grants once, AC-08). Units
 * and validity come from the pack's price version in effect, else the product's `sessions` and
 * the policy's `creditExpiryDays`. Runs inside the payment's own transaction.
 */
export async function grantPacksForInvoice(tx: Tx, inv: Invoice): Promise<number> {
  if (!inv.orderId) return 0;
  const order = await tx.em.findOne(OrderRow, { id: inv.orderId as never });
  const lines = (order?.lines ?? []).filter(
    (l) => l.kind === "session_pack" && l.productId && l.athleteId,
  );
  if (!lines.length) return 0;
  let policy: BookingPolicy | null = null;
  let n = 0;
  for (const l of lines) {
    const product = await tx.em.findOne(ProductRow, { id: l.productId as never });
    if (!product) continue;
    const productUuid = fromPublicId("product", product.id);
    const version = await priceInEffect(tx.em, "pack", productUuid, tx.today);
    const credits = int(version?.terms.credits, 1) ?? int(product.sessions, 1);
    if (!credits) {
      warn("session pack has no credits; no lot granted", { product: product.id });
      continue;
    }
    let days = int(version?.terms.validityDays, 1);
    if (days === null) {
      policy ??=
        (await policyInEffect(tx.em, tx.today))?.policy ??
        (await bookingPolicySettings(tx.tenantID));
      days = policy.creditExpiryDays;
    }
    const r = await grantUnits(tx, {
      key: entitlementKeys.pack(fromPublicId("invoice", inv.id), l.id),
      source: "pack",
      athleteUuid: fromPublicId("athlete", l.athleteId!),
      payerUuid: fromPublicId("user", inv.payerUserId),
      units: credits * Math.max(1, Math.trunc(l.quantity) || 1),
      validFrom: tx.today,
      // Valid for `days` days including today.
      expiresOn: addDaysIso(tx.today, days - 1),
      invoiceUuid: fromPublicId("invoice", inv.id),
      priceVersionId: version?.id ?? null,
      eligibility: version?.eligibility ?? {},
    });
    if (r.created) {
      n++;
      // E.17: the pack's net price is a liability until its sessions are used.
      await deferPackSale(tx, {
        grantUuid: r.grantUuid!,
        invoiceUuid: fromPublicId("invoice", inv.id),
        invoiceId: inv.id,
        units: credits * Math.max(1, Math.trunc(l.quantity) || 1),
        netMinor: l.netMinor,
        currency: order!.currency,
      });
    }
  }
  return n;
}

/**
 * E.9 allowance: a fixed-cycle plan grants `sessionsPerCycle` units for the cycle
 * `[start, end]`, keyed `allowance:<membership>:<start>` (a cron rerun grants once). Terms are
 * the plan's price version in effect on `start`; a plan with no version grants nothing.
 *
 * shortcut: fixed_cycle only; weekly_frequency (one grant per week in the branch time zone) and
 * first-cycle unit proration come with the plan terms screens.
 */
export async function grantAllowanceForCycle(
  tx: Tx,
  m: { id: string; planId?: string | null; athleteId: string; payerUserId: string },
  start: string,
  end: string,
  /** D1: a first, partial cycle — fixed-cycle sessions prorated by days, rounded up. */
  firstCycle?: { days: number; ofDays: number } | null,
  /** Review M3: the membership's first cycle (a week cut at its start is still counted). */
  opening = false,
): Promise<boolean> {
  return (await allowanceForCycle(tx, m, start, end, firstCycle, opening)).granted;
}

/**
 * The units a plan's cycle `[start, end]` grants: fixed cycle → `sessionsPerCycle` (a first partial
 * cycle prorated, rounded up); weekly frequency → the weeks whose Monday it holds
 * (`weeklyAllowanceUnits`, review M3; the opening cycle also counts a week cut at its start). With
 * the full cycle's number, for showing the working.
 */
export async function allowanceUnitsFor(
  em: EntityManager,
  planUuid: string,
  start: string,
  end: string,
  firstCycle?: { days: number; ofDays: number } | null,
  opening = false,
): Promise<{ units: number; ofUnits: number; version: PriceVersionRow } | null> {
  const version = await priceInEffect(em, "plan", planUuid, start);
  if (!version) return null;
  const t = version.terms;
  if (t.allowanceMode === "weekly_frequency") {
    const perWeek = int(t.sessionsPerWeek, 1);
    if (!perWeek) return null;
    const allowedDays = Array.isArray(t.allowedDays) ? (t.allowedDays as number[]) : [];
    const units = weeklyAllowanceUnits({ perWeek, start, end, allowedDays, opening }).units;
    // A full cycle for comparison: the same length from the cycle start of a whole month.
    const ofUnits = firstCycle
      ? weeklyAllowanceUnits({
          perWeek,
          start: addDaysIso(end, -(firstCycle.ofDays - 1)),
          end,
          allowedDays,
        }).units
      : units;
    return { units, ofUnits, version };
  }
  if (t.allowanceMode !== "fixed_cycle") return null;
  const full = int(t.sessionsPerCycle, 1);
  if (!full) return null;
  const units = firstCycle
    ? (prorateFirstCycle({
        priceMinor: 0,
        sessionsPerCycle: full,
        days: firstCycle.days,
        ofDays: firstCycle.ofDays,
      }).sessions ?? full)
    : full;
  return { units, ofUnits: full, version };
}

async function allowanceForCycle(
  tx: Tx,
  m: { id: string; planId?: string | null; athleteId: string; payerUserId: string },
  start: string,
  end: string,
  firstCycle?: { days: number; ofDays: number } | null,
  opening = false,
): Promise<{ granted: boolean; units: number }> {
  if (!m.planId) return { granted: false, units: 0 };
  const a = await allowanceUnitsFor(
    tx.em,
    fromPublicId("plan", m.planId),
    start,
    end,
    firstCycle,
    opening,
  );
  if (!a || a.units <= 0) return { granted: false, units: 0 };
  const { units, version } = a;
  const membershipUuid = fromPublicId("membership", m.id);
  const r = await grantUnits(tx, {
    key: entitlementKeys.allowance(membershipUuid, start),
    source: "allowance",
    athleteUuid: fromPublicId("athlete", m.athleteId),
    payerUuid: fromPublicId("user", m.payerUserId),
    units,
    validFrom: start,
    expiresOn: end,
    membershipUuid,
    priceVersionId: version.id,
    cycle: { start, end },
    eligibility: version.eligibility,
    // D1: the working of a first partial cycle stays on the lot.
    ...(firstCycle && firstCycle.days < firstCycle.ofDays
      ? {
          reason: firstCycleWorking({
            days: firstCycle.days,
            ofDays: firstCycle.ofDays,
            sessions: units,
            ofSessions: a.ofUnits,
          }),
        }
      : {}),
  });
  // E.29: the payer hears that the new cycle's sessions are there (once per membership × cycle).
  if (r.created && r.grantUuid)
    await stageNotice(
      tx,
      fromPublicId("user", m.payerUserId),
      fromPublicId("athlete", m.athleteId),
      {
        kind: "allowance_renewed",
        dedupeKey: `allowance_renewed:${membershipUuid}:${start}`,
        grantId: toPublicId("entitlementGrant", r.grantUuid),
        units,
        cycleEnd: end,
      },
    );
  return { granted: r.created, units };
}
