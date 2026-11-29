import { withTenant } from "@academorix/db";
import { coded } from "../../../../../lib/errors";
import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { error, warn } from "encore.dev/log";
import { commerce } from "~encore/clients";

import { openDevSeedAllowed } from "../../../../../lib/seed/policy";
import { assertDemoSeedAllowed } from "../../../../../lib/seed/tenant-data";
import { authAs, grant } from "../../../../../lib/synthetic-auth";
import { InvoiceRow, ProductRow } from "../entities/entities";
import { getOrm } from "../orm";
import { knownTenants } from "../../modules/commerce/actions/outbox";

/*
 * `POST /dev/seed-commerce` — open, local / development only (not_found elsewhere, staging
 * included); `seedCommerceDemo` — the same, private, for the demo-world run (tenancy/demo-run.ts,
 * staging through the key-protected `POST /ops/seed-demo`).
 * After `/dev/seed` (memberships + first invoices), give every seeded academy a small shop and
 * some money history so the console's money screens and the contract recordings have rows:
 * products, a promo code, wallet credit, a paid kit order with a return and a refund, a saved
 * test card. Idempotent: an academy that already has products is left alone, and every step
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
    const products = await em.count(ProductRow, {}, { filters: { scope: false } });
    return { invoices, root: root[0]?.root_path ?? null, products };
  });
  if (!state.root || state.invoices.length === 0 || state.products > 0) return false;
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

  const product = (
    what: string,
    kind: string,
    name: string,
    priceMinor: number,
    extra: { returnWindowDays?: number; variants?: string[]; sessions?: number } = {},
  ) =>
    step(`product ${what}`, () =>
      commerce.upsertProduct(
        {
          idempotencyKey: key(tenantId, `prd2-${what}`),
          kind,
          name,
          description: name,
          priceMinor,
          currency,
          returnWindowDays: extra.returnWindowDays ?? null,
          variants: extra.variants ?? [],
          sessions: extra.sessions ?? null,
          active: true,
        },
        as,
      ),
    );
  const kit = await product("kit", "kit", "Home kit (shirt + shorts)", 18_000, {
    returnWindowDays: 30,
    variants: ["S", "M", "L"],
  });
  await product("pack", "session_pack", "Private sessions · 5-pack", 75_000, { sessions: 5 });
  await product("event", "event", "Autumn tournament entry", 15_000);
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
        name: "Welcome 10%",
        code: "WELCOME10",
        kind: "percent",
        value: 1000,
        currency: null,
        appliesTo: ["kit", "session_pack", "camp", "event"],
        validFrom: null,
        validUntil: null,
        maxRedemptions: 100,
        perPayerLimit: 1,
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
  { expose: true, auth: false, method: "POST", path: "/dev/seed-commerce" },
  async (): Promise<SeedCommerceResult> => {
    // Open seed: local / development only (services/lib/seed/policy.ts); a 404 elsewhere.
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
