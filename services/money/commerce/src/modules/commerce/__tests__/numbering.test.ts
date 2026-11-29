import { newPublicId } from "@academorix/db";
import { localDateIn, timezoneForCountry } from "@academorix/domain";
import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, settings } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * Settings audit 2026-10-18, slice 2: invoice numbers and due days come from the Settings
 * Registry (academy and branch), the former settings form writes there, the academy series
 * continues across sequence changes and issued numbers are never renumbered.
 */

let W: World;
let planId: string;

const put = (key: string, value: unknown, scope = "tenant") =>
  settings.putValue({ idempotencyKey: idem(), scope, key, value }, { authData: W.owner });

// Due dates count from the issuer's local day (the AE issuer: Asia/Dubai), not UTC's: from 20:00
// UTC the two differ, which made this test fail every evening.
const plusDays = (n: number) =>
  new Date(
    Date.parse(`${localDateIn(new Date(), timezoneForCountry("AE"))}T00:00:00Z`) + n * 86_400_000,
  )
    .toISOString()
    .slice(0, 10);

/** Start a membership at `scopeId`; its first invoice is issued now. */
async function invoiceAt(scopeId: string) {
  const m = await commerce.startMembership(
    {
      athleteId: newPublicId("athlete"),
      payerUserId: W.family.userID,
      scopeId,
      planId,
      planName: "Monthly squad",
      priceMinor: 45_000,
      cadence: "monthly",
      startsOn: new Date().toISOString().slice(0, 10),
      sourceKey: `num-${randomBytes(6).toString("hex")}`,
    },
    { authData: W.owner },
  );
  const { invoices } = await commerce.adminInvoices({}, { authData: W.finance });
  return invoices.find((i) => i.membershipId === m.id)!;
}

beforeAll(async () => {
  W = await makeWorld("num");
  planId = (
    await commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        name: "Monthly squad",
        cadence: "monthly",
        priceMinor: 45_000,
        currency: "AED",
        teamId: null,
        description: "Monthly squad",
        active: true,
      },
      { authData: W.owner },
    )
  ).id;
});

describe("document numbering on the Settings Registry", () => {
  it("the former settings form writes the academy prefix to the Registry", async () => {
    await commerce.updateCommerceSettings(
      {
        idempotencyKey: idem(),
        patch: { numbering: { invoicePrefix: "ACA", creditNotePrefix: "CN", orderPrefix: "ORD" } },
      },
      { authData: W.owner },
    );
    const set = await settings.effective({ scope: "tenant" }, { authData: W.owner });
    const e = set.entries.find((x) => x.key === "invoicing.numbering.invoicePrefix")!;
    expect(e).toMatchObject({ value: "ACA", source: "tenant" });
    expect((await commerce.commerceSettings({ authData: W.finance })).numbering.invoicePrefix).toBe(
      "ACA",
    );

    const inv = await invoiceAt(W.dubai.id);
    expect(inv.number).toBe("ACA-00001");
    expect(inv.dueOn).toBe(plusDays(7));
  });

  it("a branch's due days apply; its prefix waits for the node sequence", async () => {
    await put("invoicing.dueDays", 14, `node:${W.dubai.id}`);
    await put("invoicing.numbering.invoicePrefix", "DXB", `node:${W.dubai.id}`);
    const inv = await invoiceAt(W.dubai.id);
    expect(inv.number).toBe("ACA-00002");
    expect(inv.dueOn).toBe(plusDays(14));
  });

  it("the node sequence opens a branch series; the academy series continues", async () => {
    await put("invoicing.numbering.sequence", "node");
    expect((await invoiceAt(W.dubai.id)).number).toBe("DXB-00001");
    expect((await invoiceAt(W.riyadh.id)).number).toBe("ACA-00003");
    expect((await invoiceAt(W.dubai.id)).number).toBe("DXB-00002");
  });

  it("switching back never renumbers issued invoices", async () => {
    await put("invoicing.numbering.sequence", "tenant");
    expect((await invoiceAt(W.dubai.id)).number).toBe("ACA-00004");
    const { invoices } = await commerce.adminInvoices({}, { authData: W.finance });
    expect(invoices.map((i) => i.number).sort()).toEqual([
      "ACA-00001",
      "ACA-00002",
      "ACA-00003",
      "ACA-00004",
      "DXB-00001",
      "DXB-00002",
    ]);
  });
});
