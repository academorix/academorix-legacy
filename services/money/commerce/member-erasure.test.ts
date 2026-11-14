import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { audit } from "~encore/clients";

import { onAccountErased } from "./member-erasure";
import { getOrm } from "./orm";
import { makeWorld, type World } from "./test-world";

/*
 * A member's account erasure clears their saved-card details and the provider customer ref in
 * every academy where they paid, and leaves every financial record (invoices, payment intents,
 * ledger) byte for byte as it was. Other payers, and the same academy's other rows, are untouched;
 * a redelivery changes nothing; the audit carries counts only.
 */

let A: World;
let B: World;
const erased = newPublicId("user");
const other = newPublicId("user");

const u = (id: string) => fromPublicId("user", id);
const run = async <T>(w: World, sql: string, params: unknown[] = []) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) => em.execute<T[]>(sql, params));

async function seed(w: World, payer: string, ref: string) {
  const t = fromPublicId("tenant", w.tenantId);
  const method = fromPublicId("paymentMethod", newPublicId("paymentMethod"));
  const invoice = fromPublicId("invoice", newPublicId("invoice"));
  const orm = await getOrm();
  await orm.em
    .fork()
    .getConnection()
    .execute(
      `INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?::uuid, now()) ON CONFLICT DO NOTHING`,
      [t],
    );
  await run(
    w,
    `INSERT INTO invoices (id, tenant_id, scope_id, scope_path, number, payer_user_id, status, currency, lines, subtotal_minor, discount_minor, tax_minor, total_minor, rate_bps, issued_on, due_on, created_at, updated_at)
     VALUES (?::uuid, ?::uuid, ?::uuid, 'root', ?, ?::uuid, 'paid', 'AED', '[]', 1000, 0, 50, 1050, 500, '2026-01-01', '2026-01-15', now(), now())`,
    [invoice, t, fromPublicId("scope", newPublicId("scope")), `INV-${ref}`, u(payer)],
  );
  await run(
    w,
    `INSERT INTO payment_methods (id, tenant_id, user_id, provider, provider_ref, brand, last4, exp_month, exp_year, is_default, autopay, added_at)
     VALUES (?::uuid, ?::uuid, ?::uuid, 'stripe', ?, 'visa', '4242', 12, 2030, true, true, now())`,
    [method, t, u(payer), `pm_${ref}`],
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
     VALUES (?::uuid, ?::uuid, '', ?, now())`,
    [t, u(payer), `cus_${ref}`],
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

beforeAll(async () => {
  A = await makeWorld("mea");
  B = await makeWorld("meb");
  const tag = Math.random().toString(36).slice(2, 8);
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

  it("a redelivery changes nothing", async () => {
    const snap = async () => ({
      a: await methods(A, erased),
      b: await methods(B, erased),
      s: { A: await state(A), B: await state(B) },
    });
    const before = await snap();
    expect((await onAccountErased({ version: 1, userId: erased })).tenants).toBe(0);
    expect(await snap()).toEqual(before);
  });

  it("a user with nothing here changes nothing", async () => {
    expect((await onAccountErased({ version: 1, userId: newPublicId("user") })).tenants).toBe(0);
  });

  it("audits once per academy with counts only", async () => {
    for (const w of [A, B]) {
      const page = await audit.auditLog(
        { action: "commerce_member.erased" },
        { authData: w.owner },
      );
      const mine = page.items.filter((e) => e.target.id === erased);
      expect(mine).toHaveLength(1);
      const text = JSON.stringify(mine[0]);
      for (const v of ["visa", "4242", "pm_", "cus_"]) expect(text).not.toContain(v);
      expect(mine[0]!.changes.map((c) => (c as { after?: unknown }).after)).toEqual([1, 1]);
    }
  });
});
