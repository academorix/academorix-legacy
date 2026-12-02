import { withTenant } from "@academorix/db";
import { coded } from "#lib/errors";
import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { error, warn } from "encore.dev/log";
import { commerce } from "~encore/clients";

import { openDevSeedAllowed } from "#lib/seed/policy";
import { assertDemoSeedAllowed } from "#lib/seed/tenant-data";
import { authAs, grant } from "#lib/synthetic-auth";
import {
  commerceSeedSkip,
  SEED_DISCOUNT,
  SEED_KIT,
  SEED_PRODUCTS,
} from "../../modules/commerce/actions/dev-seed-plan";
import { InvoiceRow, ProductRow } from "../entities/entities";
import { getOrm } from "../orm";
import { knownTenants } from "../../modules/commerce/actions/outbox.action";

/*
 * `POST /dev/seed-commerce` — open, local / development only (not_found elsewhere, staging
 * included); `seedCommerceDemo` — the same, private, for the demo-world run (tenancy/demo-run.ts,
 * staging through the key-protected `POST /ops/seed-demo`).
 * After `/dev/seed` (memberships + first invoices), give every seeded academy a small shop and
 * some money history so the console's money screens and the contract recordings have rows:
 * products, a promo code, wallet credit, a paid kit order with a return and a refund, a saved
 * test card. Idempotent: an academy that already has the seed's kit is left alone (products made
 * elsewhere, such as the website step's camp, don't count: ./dev-seed-plan.ts), and every step
 * carries a fixed Idempotency-Key, so a retried run replays.
 * Every write goes through the real endpoints (their permissions, ledger postings and audit).
 */

const key = (t: string, what: string) => `seed-commerce-${t.slice(4, 30)}-${what}`;

async function seedTenant(tenantId: string, errors: string[]): Promise<boolean> {
  const step = async <T>(name: string, fn: () => Promise<T>): Promise<T | null> => {
    try {
      return await fn();
    } catch (e) {
      errors.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  };
  const orm = await getOrm();
  const state = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const invoices = await em.find(
      InvoiceRow,
      { membershipId: { $ne: null } },
      { filters: { scope: false }, orderBy: { createdAt: "asc" }, limit: 50 },
    );
    const root = await em.execute<{ root_path: string | null }[]>(
      `SELECT root_path::text AS root_path FROM known_tenants
        WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
    );
    // Only the seed's own kit marks it as done: the website step's camp product (made earlier in
    // the demo run) or an academy's own shop must not skip it (./dev-seed-plan.ts).
    const markerProducts = await em.count(
      ProductRow,
      { kind: SEED_KIT.kind, name: SEED_KIT.name },
      { filters: { scope: false } },
    );
    return { invoices, root: root[0]?.root_path ?? null, markerProducts };
  });
  if (
    !state.root ||
    commerceSeedSkip({
      root: state.root,
      membershipInvoices: state.invoices.length,
      markerProducts: state.markerProducts,
    })
  )
    return false;
  const owner = authAs({
    tenantID: tenantId,
    grants: [grant("owner", state.root)],
    name: "Seed owner",
  });
  const as = { authData: owner };
  const payers = [...new Set(state.invoices.map((i) => i.payerUserId as string))].slice(0, 3);
  const first = state.invoices.find((i) => i.payerUserId === payers[0])!;
  const currency = first.currency;
  const payerAuth = (userId: string) =>
    authAs({ tenantID: tenantId, userID: userId, grants: [grant("parent_guardian", state.root!)] });

  let kit: { id: string } | null = null;
  for (const spec of SEED_PRODUCTS) {
    const made = await step(`product ${spec.what}`, () =>
      commerce.upsertProduct(
        {
          idempotencyKey: key(tenantId, `prd2-${spec.what}`),
          kind: spec.kind,
          name: spec.name,
          description: spec.name,
          priceMinor: spec.priceMinor,
          currency,
          returnWindowDays: spec.returnWindowDays,
          variants: spec.variants,
          sessions: spec.sessions,
          active: true,
        },
        as,
      ),
    );
    if (spec === SEED_KIT) kit = made;
  }
  // A rate the ECB doesn't publish (row 2.48): finance enters KWD → the reporting currency.
  await step("fx rate", () =>
    commerce.setFxRate(
      {
        idempotencyKey: key(tenantId, "fx-kwd"),
        from: "KWD",
        rate: 11.95,
        rateDate: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10),
      },
      as,
    ),
  );
  await step("discount", () =>
    commerce.upsertDiscount(
      {
        idempotencyKey: key(tenantId, "dsc-welcome"),
        name: SEED_DISCOUNT.name,
        code: SEED_DISCOUNT.code,
        kind: SEED_DISCOUNT.kind,
        value: SEED_DISCOUNT.value,
        currency: null,
        appliesTo: SEED_DISCOUNT.appliesTo,
        validFrom: null,
        validUntil: null,
        maxRedemptions: SEED_DISCOUNT.maxRedemptions,
        perPayerLimit: SEED_DISCOUNT.perPayerLimit,
        minSubtotalMinor: 0,
        active: true,
      },
      as,
    ),
  );
  for (const [n, payer] of payers.entries())
    await step(`credit ${n}`, () =>
      commerce.adjustWallet(
        {
          idempotencyKey: key(tenantId, `credit-${n}`),
          payerUserId: payer,
          amountMinor: 5_000 * (n + 1),
          source: n === 0 ? "make_up" : "promo",
          reason: n === 0 ? "Make-up for a cancelled session" : "Welcome credit",
          expiresOn: null,
        },
        as,
      ),
    );
  const payer = { authData: payerAuth(payers[0]!) };
  await step("card", () =>
    commerce.addPaymentMethod(
      {
        idempotencyKey: key(tenantId, "card"),
        provider: "stripe",
        providerRef: "pm_card_visa_seed",
        brand: "visa",
        last4: "4242",
        expMonth: 12,
        expYear: 2034,
        makeDefault: true,
      },
      payer,
    ),
  );
  if (!kit) return true;
  // A kit order for the first payer: paid at the desk, fulfilled, then a return and a refund.
  const order = await step("order", () =>
    commerce.createOrderEndpoint(
      {
        idempotencyKey: key(tenantId, "order-kit"),
        payerUserId: payers[0]!,
        scopeId: first.scopeId as string,
        lines: [
          {
            productId: kit.id,
            variant: "M",
            athleteId: (first.athleteId as string | null) ?? null,
            quantity: 1,
          },
        ],
        submit: true,
      } as never,
      as,
    ),
  );
  if (!order) return true;
  await step("desk payment", () =>
    commerce.recordDeskPayment(
      {
        id: order.id,
        idempotencyKey: key(tenantId, "order-kit-pay"),
        method: "cash",
        reference: "R-1001",
      },
      as,
    ),
  );
  await step("fulfil", () =>
    commerce.transitionOrders(
      { idempotencyKey: key(tenantId, "order-kit-ship"), orderIds: [order.id], to: "fulfilled" },
      as,
    ),
  );
  await step("return", () =>
    commerce.requestReturn(
      {
        idempotencyKey: key(tenantId, "order-kit-return"),
        orderId: order.id,
        lineId: order.lines[0]!.id,
        quantity: 1,
        reason: "wrong_size",
        resolution: "exchange",
        exchangeVariant: "L",
        note: "Too small — L please.",
      },
      payer,
    ),
  );
  await step("refund", () =>
    commerce.requestRefund(
      {
        idempotencyKey: key(tenantId, "order-kit-refund"),
        orderId: order.id,
        amountMinor: 2_000,
        destination: "wallet",
        reason: "service_quality",
        note: "Delivered late.",
      },
      payer,
    ),
  );
  return true;
}

interface SeedCommerceResult {
  tenants: number;
  skipped: number;
  errors: string[];
}

async function seedCommerceFor(tenantIds: readonly string[]): Promise<SeedCommerceResult> {
  let tenants = 0;
  let skipped = 0;
  const errors: string[] = [];
  for (const t of tenantIds)
    try {
      if (await seedTenant(t, errors)) tenants++;
      else skipped++;
    } catch (e) {
      error("seed-commerce failed for a tenant", {
        tenant: t,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  for (const e of errors) warn("seed-commerce step failed", { error: e });
  return { tenants, skipped, errors };
}

export const seedCommerce = api(
  { expose: true, sensitive: true, auth: false, method: "POST", path: "/dev/seed-commerce" },
  async (): Promise<SeedCommerceResult> => {
    // Open seed: local / development only (services/platform/service-kit/seed/policy.ts); a 404 elsewhere.
    if (!openDevSeedAllowed(appMeta().environment))
      throw coded.notFound("commerce_not_found", "not found");
    return seedCommerceFor(await knownTenants());
  },
);

/** Private: the demo-world run's commerce step for the demo tenants it names. */
export const seedCommerceDemo = api(
  { expose: false, method: "POST", path: "/internal/commerce/demo/seed" },
  async (req: { tenantIds: string[] }): Promise<SeedCommerceResult> => {
    assertDemoSeedAllowed();
    return seedCommerceFor(req.tenantIds);
  },
);
