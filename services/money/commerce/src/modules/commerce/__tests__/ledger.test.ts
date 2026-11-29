import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * Ledger invariants, checked against what the services actually posted:
 *   1. every transaction sums to zero (one currency, ≥ 2 entries) — and the database refuses one
 *      that doesn't, at COMMIT;
 *   2. the trial balance nets to zero per currency;
 *   3. the ledger is append-only;
 *   4. refunds never exceed what was paid, per order;
 *   5. no table stores a balance (balances are SUMs).
 */

let W: World;

beforeAll(async () => {
  W = await makeWorld("led");
  const product = await commerce.upsertProduct(
    {
      idempotencyKey: idem(),
      kind: "kit",
      name: "Bag",
      description: "Backpack",
      priceMinor: 12_000,
      currency: "AED",
      returnWindowDays: 30,
      variants: [],
      sessions: null,
      active: true,
    },
    { authData: W.owner },
  );
  for (let i = 0; i < 3; i++) {
    const o = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: W.family.userID,
        scopeId: W.dubai.id,
        lines: [{ productId: product.id, quantity: i + 1 }],
        submit: true,
      },
      { authData: W.owner },
    );
    await commerce.recordDeskPayment(
      { idempotencyKey: idem(), id: o.id, method: "cash", reference: `C-${i}` },
      { authData: W.frontDesk },
    );
    await commerce.issueRefund(
      {
        idempotencyKey: idem(),
        orderId: o.id,
        amountMinor: 3_333 * (i + 1),
        destination: i % 2 ? "original" : "wallet", // original = the desk payment's own way back
        reason: "goodwill",
        note: "",
      },
      { authData: W.finance },
    );
  }
  await commerce.adjustWallet(
    {
      idempotencyKey: idem(),
      payerUserId: W.family.userID,
      amountMinor: 777,
      source: "promo",
      reason: "Promo credit lot",
    },
    { authData: W.finance },
  );
});

const inTenant = async <T>(fn: (em: EntityManager) => Promise<T>) =>
  withTenant(await getOrm(), W.owner, fn);

describe("ledger invariants", () => {
  it("every transaction balances: Σ entries = 0, one currency, ≥ 2 entries", async () => {
    const rows = await inTenant((em) =>
      em.execute<{ id: string; s: string; n: string; c: string }[]>(
        `SELECT t.id::text AS id, SUM(e.amount_minor)::text AS s, COUNT(*)::text AS n, COUNT(DISTINCT e.currency)::text AS c
           FROM ledger_transactions t JOIN ledger_entries e ON e.txn_id = t.id GROUP BY t.id`,
      ),
    );
    expect(rows.length).toBeGreaterThan(8);
    for (const r of rows) {
      expect(r.s).toBe("0");
      expect(Number(r.n)).toBeGreaterThanOrEqual(2);
      expect(r.c).toBe("1");
    }
  });

  it("the trial balance nets to zero per currency", async () => {
    const s = await commerce.adminLedgerSummary({ authData: W.finance });
    for (const x of s.summaries) expect(x.net.amountMinor).toBe(0);
  });

  it("refunds never exceed what was paid, per order", async () => {
    const rows = await inTenant((em) =>
      em.execute<{ order_id: string; refunded: string; paid: string }[]>(
        `SELECT r.order_id::text AS order_id, SUM(r.amount_minor)::text AS refunded,
                (SELECT COALESCE(SUM(-e.amount_minor), 0) FROM ledger_transactions t JOIN ledger_entries e ON e.txn_id = t.id
                  WHERE t.order_id = r.order_id AND e.account LIKE 'receivable:%'
                    AND t.kind IN ('card_payment','wallet_payment','desk_payment'))::text AS paid
           FROM refunds r WHERE r.status <> 'rejected' AND r.order_id IS NOT NULL GROUP BY r.order_id`,
      ),
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(Number(r.refunded)).toBeLessThanOrEqual(Number(r.paid));
  });

  it("the database refuses an unbalanced transaction at commit", async () => {
    const id = fromPublicId("ledgerTxn", newPublicId("ledgerTxn"));
    await expect(
      inTenant(async (em) => {
        await em.execute(
          `INSERT INTO ledger_transactions (id, tenant_id, kind, memo, at, currency, idempotency_key)
           VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, 'wallet_adjustment', 'bad', now(), 'AED', ?)`,
          [id, `bad:${id}`],
        );
        for (const [acct, amt] of [
          ["cash", 100],
          ["revenue", -99],
        ] as const)
          await em.execute(
            `INSERT INTO ledger_entries (tenant_id, txn_id, account, amount_minor, currency)
             VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, 'AED')`,
            [id, acct, amt],
          );
      }),
    ).rejects.toThrow(/unbalanced/);
  });

  it("the ledger is append-only", async () => {
    await expect(
      inTenant((em) => em.execute(`UPDATE ledger_entries SET amount_minor = amount_minor + 1`)),
    ).rejects.toThrow(/append-only/);
    await expect(inTenant((em) => em.execute(`DELETE FROM ledger_transactions`))).rejects.toThrow(
      /append-only/,
    );
  });

  it("no column stores a balance or an amount paid", async () => {
    const cols = await inTenant((em) =>
      em.execute<{ table_name: string; column_name: string }[]>(
        `SELECT table_name, column_name FROM information_schema.columns
          WHERE table_schema = 'public' AND (column_name LIKE '%balance%' OR column_name IN ('amount_due_minor', 'amount_paid_minor', 'refunded_minor'))`,
      ),
    );
    expect(cols).toEqual([]);
  });
});
