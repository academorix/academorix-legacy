import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { fakeStripe } from "../../../__tests__/fake-stripe";
import { erasureAuditChanges, onAccountErased } from "../listeners/member-erasure.listener";
import { getOrm } from "../../../database/orm";
import { fakeStripeState } from "../services/stripe.service";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * A member's account erasure first detaches their saved cards and deletes their Customer at the
 * payment provider (the fake, on each academy's connected account), then clears their saved-card
 * details and the provider customer ref in every academy where they paid, and leaves every
 * financial record (invoices, payment intents, ledger) byte for byte as it was. Other payers, and
 * the same academy's other rows, are untouched; "already gone" at the provider counts as done; any
 * other provider failure keeps the refs and throws; a redelivery changes and calls nothing; the
 * audit carries counts only.
 */

let A: World;
let B: World;
let stripe: ReturnType<typeof fakeStripe>;
const erased = newPublicId("user");
const other = newPublicId("user");
const tag = Math.random().toString(36).slice(2, 8);
const acct = (w: World) => `acct_${w === A ? "a" : "b"}${tag}`;

const u = (id: string) => fromPublicId("user", id);
const run = async <T>(w: World, sql: string, params: unknown[] = []) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) => em.execute<T[]>(sql, params));

async function seed(w: World, payer: string, ref: string) {
  const account = acct(w);
  const t = fromPublicId("tenant", w.tenantId);
  const method = fromPublicId("paymentMethod", newPublicId("paymentMethod"));
  const invoice = fromPublicId("invoice", newPublicId("invoice"));
  const orm = await getOrm();
  await orm.em
    .fork()
    .getConnection()
    .execute(
      `INSERT INTO known_tenants (tenant_id, root_path, first_seen_at) VALUES (?::uuid, ?::ltree, now())
       ON CONFLICT (tenant_id) DO UPDATE SET root_path = EXCLUDED.root_path`,
      [t, w.rootPath],
    );
  await run(
    w,
    `INSERT INTO invoices (id, tenant_id, scope_id, scope_path, number, payer_user_id, status, currency, lines, subtotal_minor, discount_minor, tax_minor, total_minor, rate_bps, issued_on, due_on, created_at, updated_at)
     VALUES (?::uuid, ?::uuid, ?::uuid, 'root', ?, ?::uuid, 'paid', 'AED', '[]', 1000, 0, 50, 1050, 500, '2026-01-01', '2026-01-15', now(), now())`,
    [invoice, t, fromPublicId("scope", newPublicId("scope")), `INV-${ref}`, u(payer)],
  );
  await run(
    w,
    `INSERT INTO payment_methods (id, tenant_id, user_id, provider, provider_ref, account_ref, brand, last4, exp_month, exp_year, is_default, autopay, added_at)
     VALUES (?::uuid, ?::uuid, ?::uuid, 'stripe', ?, ?, 'visa', '4242', 12, 2030, true, true, now())`,
    [method, t, u(payer), `pm_${ref}`, account],
  );
  await run(
    w,
    `INSERT INTO payment_intents (id, tenant_id, invoice_id, payer_user_id, provider_ref, amount_minor, currency, status, payment_method_id, created_at, updated_at)
     VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?, 1050, 'AED', 'succeeded', ?::uuid, now(), now())`,
    [
      fromPublicId("paymentIntent", newPublicId("paymentIntent")),
      t,
      invoice,
      u(payer),
      `pi_${ref}`,
      method,
    ],
  );
  await run(
    w,
    `INSERT INTO stripe_customers (tenant_id, user_id, account_ref, customer_ref, created_at)
     VALUES (?::uuid, ?::uuid, ?, ?, now())`,
    [t, u(payer), account, `cus_${ref}`],
  );
}

const state = async (w: World) => ({
  invoices: await run(w, `SELECT * FROM invoices ORDER BY id`),
  intents: await run(w, `SELECT * FROM payment_intents ORDER BY id`),
  ledger: await run(w, `SELECT count(*)::int AS n FROM ledger_transactions`),
});
const methods = (w: World, userId: string) =>
  run<{
    provider_ref: string;
    brand: string;
    last4: string | null;
    exp_month: number | null;
    exp_year: number | null;
    is_default: boolean;
    autopay: boolean;
    removed_at: Date | null;
  }>(w, `SELECT * FROM payment_methods WHERE user_id = ?::uuid`, [u(userId)]);
const customers = (w: World, userId: string) =>
  run<{ customer_ref: string }>(w, `SELECT * FROM stripe_customers WHERE user_id = ?::uuid`, [
    u(userId),
  ]);

/** What one academy's erasure step answered (counts only), from its idempotency record. */
const answer = async (w: World, userId: string) =>
  (
    await run<{ response: unknown }>(
      w,
      `SELECT response FROM financial_idempotency WHERE op = 'memberErasure' AND key = ?`,
      [`member-erasure:${userId}`],
    )
  )[0]?.response;

beforeAll(async () => {
  stripe = fakeStripe();
  A = await makeWorld("mea");
  B = await makeWorld("meb");
  await seed(A, erased, `ea${tag}`);
  await seed(A, other, `oa${tag}`);
  await seed(B, erased, `eb${tag}`);
  await seed(B, other, `ob${tag}`);
});

describe("commerce: account erased", () => {
  it("clears saved-card details and the provider customer in every academy, keeps the financial records", async () => {
    const before = { A: await state(A), B: await state(B) };
    const otherBefore = {
      mA: await methods(A, other),
      cA: await customers(A, other),
      mB: await methods(B, other),
    };
    expect(await onAccountErased({ version: 1, userId: erased })).toMatchObject({});
    for (const w of [A, B]) {
      const [m] = await methods(w, erased);
      expect(m).toMatchObject({
        brand: "",
        last4: null,
        exp_month: null,
        exp_year: null,
        is_default: false,
        autopay: false,
      });
      expect(m!.provider_ref.startsWith("erased:")).toBe(true);
      expect(m!.removed_at).not.toBeNull();
      expect(await customers(w, erased)).toEqual([]);
    }
    // Invoices, payment intents (they keep the method id) and the ledger: unchanged.
    expect({ A: await state(A), B: await state(B) }).toEqual(before);
    // Another payer's card and customer, in both academies: untouched.
    expect(await methods(A, other)).toEqual(otherBefore.mA);
    expect(await customers(A, other)).toEqual(otherBefore.cA);
    expect(await methods(B, other)).toEqual(otherBefore.mB);
    expect((await methods(A, other))[0]).toMatchObject({
      brand: "visa",
      last4: "4242",
      autopay: true,
    });
  });

  it("detached the cards and deleted the Customers at the provider first, on each academy's account", () => {
    // The calls carry the real `pm_…` / `cus_…` refs: they ran before the refs were cleared.
    const detached = stripe.calls("detachPaymentMethod");
    const deleted = stripe.calls("deleteCustomer");
    for (const [w, ref] of [
      [A, `ea${tag}`],
      [B, `eb${tag}`],
    ] as const) {
      expect(detached).toContainEqual(
        expect.objectContaining({ paymentMethodRef: `pm_${ref}`, accountRef: acct(w) }),
      );
      expect(deleted).toContainEqual({ customerRef: `cus_${ref}`, accountRef: acct(w) });
    }
    // Cards before Customers on each account, and never another payer's.
    for (const w of [A, B])
      expect(
        stripe
          .sent()
          .filter((c) => (c.params as { accountRef?: string }).accountRef === acct(w))
          .map((c) => c.method),
      ).toEqual(["detachPaymentMethod", "deleteCustomer"]);
    expect(JSON.stringify(stripe.sent())).not.toMatch(new RegExp(`o[ab]${tag}`));
  });

  it("the academy's answer carries the provider counts", async () => {
    for (const w of [A, B])
      expect(await answer(w, erased)).toEqual({
        cards: 1,
        customers: 1,
        providerDetached: 1,
        providerCustomersDeleted: 1,
      });
  });

  it("a redelivery changes nothing and calls nothing", async () => {
    const snap = async () => ({
      a: await methods(A, erased),
      b: await methods(B, erased),
      s: { A: await state(A), B: await state(B) },
    });
    const before = await snap();
    const calls = stripe.sent().length;
    expect((await onAccountErased({ version: 1, userId: erased })).tenants).toBe(0);
    expect(await snap()).toEqual(before);
    expect(stripe.sent().length).toBe(calls);
  });

  it("a card or Customer the provider no longer has counts as done", async () => {
    const gone = newPublicId("user");
    const ref = `gb${tag}`;
    await seed(B, gone, ref);
    fakeStripeState.gone.add(`pm_${ref}`);
    fakeStripeState.gone.add(`cus_${ref}`);
    await onAccountErased({ version: 1, userId: gone });
    const [m] = await methods(B, gone);
    expect(m!.provider_ref.startsWith("erased:")).toBe(true);
    expect(m!.last4).toBeNull();
    expect(await customers(B, gone)).toEqual([]);
    expect(await answer(B, gone)).toEqual({
      cards: 1,
      customers: 1,
      providerDetached: 0,
      providerCustomersDeleted: 0,
    });
  });

  it("any other provider failure keeps the refs and throws; the redelivery finishes", async () => {
    const flaky = newPublicId("user");
    const ref = `fa${tag}`;
    await seed(A, flaky, ref);
    stripe.failNext("api_error", {
      method: "deleteCustomer",
      params: { customerRef: `cus_${ref}` },
    });
    await expect(onAccountErased({ version: 1, userId: flaky })).rejects.toThrow(
      /payment provider unavailable/,
    );
    // Rolled back: the card details and the Customer ref are still here, nothing recorded.
    expect((await methods(A, flaky))[0]).toMatchObject({
      provider_ref: `pm_${ref}`,
      brand: "visa",
      last4: "4242",
    });
    expect(await customers(A, flaky)).toEqual([
      expect.objectContaining({ customer_ref: `cus_${ref}` }),
    ]);
    expect(await answer(A, flaky)).toBeUndefined();
    // The redelivery: the card the first try detached is "gone" now (done), the Customer is deleted.
    expect((await onAccountErased({ version: 1, userId: flaky })).tenants).toBe(1);
    expect((await methods(A, flaky))[0]!.provider_ref.startsWith("erased:")).toBe(true);
    expect(await customers(A, flaky)).toEqual([]);
    expect(await answer(A, flaky)).toEqual({
      cards: 1,
      customers: 1,
      providerDetached: 0,
      providerCustomersDeleted: 1,
    });
  });

  it("a user with nothing here changes nothing", async () => {
    expect((await onAccountErased({ version: 1, userId: newPublicId("user") })).tenants).toBe(0);
  });

  it("the audit changes are counts only", () => {
    // Pub/Sub does not deliver to the audit service under `encore test`.
    const changes = erasureAuditChanges(2, 1, 2, 1);
    expect(changes.map((c) => [c.field, c.after])).toEqual([
      ["savedCardsCleared", 2],
      ["providerCustomersCleared", 1],
      ["providerDetached", 2],
      ["providerCustomersDeleted", 1],
    ]);
    expect(JSON.stringify(changes)).not.toMatch(/visa|4242|pm_|cus_|acct_/);
  });
});

afterAll(() => stripe?.restore());
