import { randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * Backlog J4: a membership started without its first invoice (a member migrating from another
 * system), and the desk endpoint's guards. The default start still issues the first invoice
 * (billing.test.ts). No secrets.
 */

let W: World;
let planId: string;

const day = (offsetDays: number) =>
  new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

const start = (over: Record<string, unknown>) =>
  commerce.startMembership(
    {
      athleteId: W.athleteId,
      payerUserId: W.family.userID,
      scopeId: W.dubai.id,
      planId,
      planName: "Monthly squad",
      priceMinor: 45_000,
      cadence: "monthly" as const,
      startsOn: day(0),
      sourceKey: `skip-${randomBytes(6).toString("hex")}`,
      ...over,
    },
    { authData: W.owner },
  );

beforeAll(async () => {
  W = await makeWorld("mskip");
  planId = (
    await commerce.upsertPlan(
      {
        idempotencyKey: idem(),
        name: "Monthly squad",
        cadence: "monthly",
        priceMinor: 45_000,
        currency: "AED",
        teamId: null,
        description: "",
        active: true,
      },
      { authData: W.owner },
    )
  ).id;
});

describe("startMembership without the first invoice", () => {
  it("issues no invoice and bills at the next renewal", async () => {
    const m = await start({ skipFirstInvoice: true, startsOn: day(0), note: "Paid up to date" });
    expect(m.status).toBe("active");
    expect(m.currentPeriodStart).toBe(day(0));
    const { invoices } = await commerce.adminInvoices({}, { authData: W.finance });
    expect(invoices.some((i) => i.membershipId === m.id)).toBe(false);
    expect(m.nextBillOn! > day(0)).toBe(true);
  });

  it("a start in the past moves to the cycle that contains today: no backlog is billed", async () => {
    const m = await start({ skipFirstInvoice: true, startsOn: day(-100) });
    const today = day(0);
    expect(m.currentPeriodStart <= today && today <= m.currentPeriodEnd).toBe(true);
    expect(m.nextBillOn! > today).toBe(true);
    const { invoices } = await commerce.adminInvoices({}, { authData: W.finance });
    expect(invoices.some((i) => i.membershipId === m.id)).toBe(false);
  });

  it("without the option the first invoice is still issued", async () => {
    const m = await start({});
    const { invoices } = await commerce.adminInvoices({}, { authData: W.finance });
    expect(invoices.some((i) => i.membershipId === m.id)).toBe(true);
  });

  it("is idempotent on its source key", async () => {
    const sourceKey = `skip-${randomBytes(6).toString("hex")}`;
    const a = await start({ skipFirstInvoice: true, sourceKey });
    const b = await start({ skipFirstInvoice: true, sourceKey });
    expect(b.id).toBe(a.id);
  });
});

describe("POST /commerce/admin/memberships", () => {
  it("is refused to a family account and to a bad date", async () => {
    const req = {
      idempotencyKey: idem(),
      athleteId: W.athleteId,
      planId,
      startsOn: day(0),
      skipFirstInvoice: true,
    };
    await expect(
      commerce.startAthleteMembership(req, { authData: W.family }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      commerce.startAthleteMembership({ ...req, startsOn: "03/03/2026" }, { authData: W.owner }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
