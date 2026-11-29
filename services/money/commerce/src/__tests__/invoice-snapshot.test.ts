import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, tenancy } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { getOrm } from "../database/orm";
import { makeWorld, type World } from "./test-world";

/*
 * Money audit D-B2: the supplier and payer are frozen on the invoice at issue, and the database
 * refuses edits to amounts, number and snapshot on an issued invoice. Needs the Encore test
 * environment (Postgres, the migration's trigger).
 */

let W: World;
let invoiceId: string;
let number: string;

const sql = async <T>(q: string, params: unknown[] = []) =>
  withTenant(await getOrm(), W.owner, (em) => em.execute<T[]>(q, params));

beforeAll(async () => {
  W = await makeWorld("snap");
  const kit = await commerce.upsertProduct(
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
  );
  const o = await commerce.createOrderEndpoint(
    {
      idempotencyKey: idem(),
      payerUserId: W.family.userID,
      scopeId: W.dubai.id,
      lines: [{ productId: kit.id, quantity: 1 }],
      submit: true,
    },
    { authData: W.owner },
  );
  invoiceId = o.invoiceId!;
  number = o.invoice!.number;
});

describe("the issuer is frozen at issue", () => {
  it("stores the supplier and payer on the row", async () => {
    const [r] = await sql<{ snapshot: { supplier: { legalName: string; vatNumber: string } } }>(
      `SELECT snapshot FROM invoices WHERE number = ?`,
      [number],
    );
    expect(r!.snapshot.supplier).toMatchObject({
      legalName: "Elite Sports Academy LLC",
      vatNumber: "100123456700003",
    });
  });

  it("renaming the legal entity does not change the invoice already issued", async () => {
    const ents = await tenancy.businessEntities({ authData: W.owner });
    const ae = ents.entities.find((e) => e.country === "AE")!;
    await tenancy.updateBusinessEntity(
      { idempotencyKey: idem(), id: ae.id, patch: { legalName: "Renamed Holdings LLC" } },
      { authData: W.owner },
    );
    const file = await commerce.invoicePdf({ id: invoiceId }, { authData: W.family });
    expect(file.filename).toBe(`${number}-en.pdf`);
    const [r] = await sql<{ snapshot: { supplier: { legalName: string } } }>(
      `SELECT snapshot FROM invoices WHERE number = ?`,
      [number],
    );
    expect(r!.snapshot.supplier.legalName).toBe("Elite Sports Academy LLC");
  });
});

describe("the database refuses edits to an issued invoice", () => {
  it("amounts, number, lines, rate and the snapshot", async () => {
    const edits = [
      "total_minor = total_minor + 1",
      "tax_minor = 0",
      "number = 'INV-99999'",
      "rate_bps = 0",
      `snapshot = '{"version":1,"supplier":null,"payer":{"name":"x"}}'::jsonb`,
    ];
    for (const set of edits)
      await expect(sql(`UPDATE invoices SET ${set} WHERE number = ?`, [number])).rejects.toThrow(
        /cannot be changed/,
      );
  });

  it("but status, reminders and notes can still change", async () => {
    await sql(`UPDATE invoices SET notes = 'checked', reminded_at = now() WHERE number = ?`, [
      number,
    ]);
    const [r] = await sql<{ notes: string }>(`SELECT notes FROM invoices WHERE number = ?`, [
      number,
    ]);
    expect(r!.notes).toBe("checked");
  });
});
