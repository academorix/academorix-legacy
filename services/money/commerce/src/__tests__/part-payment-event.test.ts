import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { getOrm } from "../database/orm";
import { makeWorld, type World } from "./test-world";

/*
 * Money audit J-L5: every payment is an `invoice-changed` event, not only the one that brings the
 * amount due to zero — so the finance dashboard's collections match the ledger, and the payer gets a
 * receipt for a part payment. Read from the event outbox (Pub/Sub is not delivered under `encore test`).
 */

let W: World;
let kit: string;

beforeAll(async () => {
  W = await makeWorld("ppe");
  kit = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Term fee",
        description: "x",
        priceMinor: 20_000,
        currency: "AED",
        returnWindowDays: null,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: W.owner },
    )
  ).id;
});

const events = async (invoiceId: string) =>
  withTenant(await getOrm(), W.owner, (em) =>
    em.execute<
      {
        payload: {
          kind: string;
          dedupeKey: string;
          paid?: { amountMinor: number };
          amountDue: { amountMinor: number };
        };
      }[]
    >(
      `SELECT payload FROM event_outbox WHERE topic = 'invoice-changed' AND payload->>'invoiceId' = ? ORDER BY seq`,
      [invoiceId],
    ),
  );

describe("a part payment is announced", () => {
  it("21,000.00 → 5,000.00 then the rest: one event each, the first carries the amount paid and the balance", async () => {
    const o = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: W.family.userID,
        scopeId: W.dubai.id,
        lines: [{ productId: kit, quantity: 1 }],
        submit: true,
      },
      { authData: W.owner },
    );
    const pay = (amountMinor: number) =>
      commerce.recordInvoicePayment(
        {
          idempotencyKey: idem(),
          id: o.invoiceId!,
          method: "transfer",
          amountMinor,
          reference: "TRF",
        },
        { authData: W.finance },
      );
    await pay(5_000);
    let rows = (await events(o.invoiceId!)).map((r) => r.payload);
    const part = rows.find((r) => r.kind === "payment_received")!;
    expect(part.paid?.amountMinor).toBe(5_000);
    expect(part.amountDue.amountMinor).toBe(o.total.amountMinor - 5_000);
    await pay(o.total.amountMinor - 5_000);
    rows = (await events(o.invoiceId!)).map((r) => r.payload);
    expect(rows.filter((r) => r.kind === "payment_received")).toHaveLength(1);
    expect(rows.filter((r) => r.kind === "paid")).toHaveLength(1);
    // The last payment names its own amount too (ACA-2010), so the payments add up to the invoice
    // whatever the order the consumers hear them in.
    const last = rows.find((r) => r.kind === "paid")!;
    expect(last.paid?.amountMinor).toBe(o.total.amountMinor - 5_000);
    expect(rows.reduce((n, r) => n + (r.paid?.amountMinor ?? 0), 0)).toBe(o.total.amountMinor);
    // Distinct dedupe keys: the consumers count each payment once.
    expect(new Set(rows.map((r) => r.dedupeKey)).size).toBe(rows.length);
  });
});
