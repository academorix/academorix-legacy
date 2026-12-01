import { randomBytes } from "node:crypto";

import { errorCodeOf } from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../../../platform/service-kit/testing";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * The usage check of an athlete import's undo (ACA-688, lead ruling 1c), commerce's half: which athletes had money paid on one of
 * their invoices since a time. Ids only; an owner or admin only; an invoice with no payment, or paid before the time, is not use.
 */

let W: World;
let invoiceId: string;

const outcome = async (p: Promise<unknown>): Promise<[string, string]> => {
  try {
    await p;
    return ["ok", ""];
  } catch (e) {
    if (e instanceof APIError) return [e.code, errorCodeOf(e.details) ?? ""];
    return [String(e), ""];
  }
};

beforeAll(async () => {
  W = await makeWorld("paidsince");
  const plan = await commerce.upsertPlan(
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
  );
  const m = await commerce.startMembership(
    {
      athleteId: W.athleteId,
      payerUserId: W.family.userID,
      scopeId: W.dubai.id,
      planId: plan.id,
      planName: "Monthly squad",
      priceMinor: 45_000,
      cadence: "monthly",
      startsOn: new Date().toISOString().slice(0, 10),
      sourceKey: `paid-${randomBytes(6).toString("hex")}`,
    },
    { authData: W.owner },
  );
  const inv = await commerce.adminInvoices({}, { authData: W.finance });
  const first = inv.invoices.find((i) => i.membershipId === m.id);
  if (!first) throw new Error("the membership raised its first invoice");
  invoiceId = first.id;
});

describe("athletes paid since a time (ACA-688)", () => {
  it("names nobody before a payment, then the athlete whose invoice was paid, never another", async () => {
    const before = new Date(Date.now() - 1_000).toISOString();
    const none = await commerce.athletesPaidSince(
      { athleteIds: [W.athleteId, W.athlete2Id], since: before },
      { authData: W.owner },
    );
    expect(none.athleteIds).toEqual([]);
    await commerce.recordInvoicePayment(
      {
        idempotencyKey: idem(),
        id: invoiceId,
        method: "transfer",
        amountMinor: 5_000,
        reference: "TRF",
      },
      { authData: W.finance },
    );
    const paid = await commerce.athletesPaidSince(
      { athleteIds: [W.athleteId, W.athlete2Id], since: before },
      { authData: W.owner },
    );
    expect(paid.athleteIds).toEqual([W.athleteId]);
    // A payment before the time asked about is not use.
    const later = await commerce.athletesPaidSince(
      { athleteIds: [W.athleteId], since: new Date(Date.now() + 60_000).toISOString() },
      { authData: W.owner },
    );
    expect(later.athleteIds).toEqual([]);
  });

  it("is for an owner or admin only, and checks what it is sent", async () => {
    const since = new Date().toISOString();
    expect(
      await outcome(
        commerce.athletesPaidSince({ athleteIds: [W.athleteId], since }, { authData: W.finance }),
      ),
    ).toEqual(["permission_denied", "people_import_owner_or_admin_only"]);
    expect(
      await outcome(
        commerce.athletesPaidSince({ athleteIds: ["nope"], since }, { authData: W.owner }),
      ),
    ).toEqual(["invalid_argument", "commerce_athlete_not_found"]);
    expect(
      await outcome(
        commerce.athletesPaidSince(
          { athleteIds: [W.athleteId], since: "not a time" },
          { authData: W.owner },
        ),
      ),
    ).toEqual(["invalid_argument", "commerce_bad_since"]);
    expect(
      await commerce.athletesPaidSince({ athleteIds: [], since }, { authData: W.admin }),
    ).toEqual({ athleteIds: [] });
  });
});
