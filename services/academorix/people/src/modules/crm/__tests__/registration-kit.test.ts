/**
 * Kit handed out from stock at registration (ACA-1912), the registration side end to end (Encore
 * suite, run on ci-box): staff hand kit out for a request through people, which writes it to the
 * one stock ledger in commerce through its service client; a retried hand-out takes stock once; a
 * shelf that cannot cover a line moves nothing; declining or withdrawing the request puts the kit
 * back with compensating movements (never a delete) once the put-back outbox's relay runs (the
 * decision itself never calls commerce; `registration-kit-outbox.test.ts` covers commerce being
 * down, retries, replays and the dead letter); a closed request gets nothing; another academy, a
 * family and an out-of-scope reviewer get nothing either.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { commerce, people } from "~encore/clients";

import { authAs, grant } from "../../../../../../platform/service-kit/testing";
import { buildTestWorld, draft, idem, letters, type TestWorld } from "../../../__tests__/testing";
import { relayTenantKitReversals } from "../actions/registration-kit-outbox";

let W: TestWorld;
let other: TestWorld;
let shirt: string;
let socks: string;

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
  );

const kitProduct = async (name: string, variants: string[]) =>
  (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name,
        description: "",
        priceMinor: 4_500,
        currency: "AED",
        returnWindowDays: 30,
        variants,
        sessions: null,
        active: true,
      },
      { authData: W.owner },
    )
  ).id;

const shelf = async (productId: string, variant: string | null) =>
  (
    await commerce.adminShopStock({ scopeId: W.branch.id, productId }, { authData: W.owner })
  ).levels.find((l) => l.variant === variant)?.onHand ?? 0;

/** A family's open request (family app). */
async function openRequest() {
  const made = await people.createAthlete(draft(W.teams.u10.id), { authData: W.frontDesk });
  const userId = made.guardians[0]?.userId ?? "";
  await W.claim(userId);
  const family = W.guardianAuth(userId, "Mona Nasser");
  const reg = await people.submitRegistration(
    {
      idempotencyKey: idem(),
      child: {
        firstName: "Lina",
        lastName: `Kit${letters(4)}`,
        dateOfBirth: "2017-02-02",
        gender: "female",
      },
      guardian: {
        firstName: "Mona",
        lastName: "Nasser",
        email: `mona.${letters(6)}@example.com`,
        phone: null,
      },
      sportKey: "football",
      preferredTeamId: W.teams.u10.id,
      marketingConsent: false,
    },
    { authData: family },
  );
  return { reg, family };
}

const handOut = (id: string, quantity = 1, key = idem()) =>
  people.handOutRegistrationKit(
    {
      idempotencyKey: key,
      id,
      scopeId: W.branch.id,
      items: [
        { productId: shirt, variant: "M", quantity },
        { productId: socks, quantity: 1 },
      ],
    },
    { authData: W.frontDesk },
  );

beforeAll(async () => {
  W = await buildTestWorld("regkit");
  other = await buildTestWorld("regkit2");
  shirt = await kitProduct("Home shirt", ["S", "M"]);
  socks = await kitProduct("Socks", []);
  for (const [productId, variant, quantity] of [
    [shirt, "M", 6],
    [socks, null, 6],
  ] satisfies [string, string | null, number][])
    await commerce.moveShopStock(
      {
        idempotencyKey: idem(),
        productId,
        variant,
        scopeId: W.branch.id,
        reason: "received",
        quantity,
      },
      { authData: W.owner },
    );
});

describe("kit handed out at registration", () => {
  it("hands kit out from the ledger and records it against the accepted member", async () => {
    const { reg } = await openRequest();
    const accepted = await people.decideRegistration(
      { idempotencyKey: idem(), id: reg.id, decision: "accept", teamId: W.teams.u10.id },
      { authData: W.frontDesk },
    );
    const athleteId = accepted.result?.athleteId ?? null;
    expect(athleteId).toMatch(/^ath_/);
    const shirts = await shelf(shirt, "M");
    const { kit } = await handOut(reg.id, 2);
    expect(kit).toHaveLength(2);
    for (const line of kit)
      expect(line).toMatchObject({ registrationId: reg.id, athleteId, reversalMovementId: null });
    expect(await shelf(shirt, "M")).toBe(shirts - 2);

    const ledger = await commerce.adminShopStockMovements(
      { productId: shirt, scopeId: W.branch.id },
      { authData: W.owner },
    );
    expect(ledger.movements[0]).toMatchObject({
      reason: "issued",
      delta: -2,
      registrationId: reg.id,
      athleteId,
    });
    const read = await people.getRegistrationKit({ id: reg.id }, { authData: W.frontDesk });
    expect(read.kit.map((l) => l.movementId).sort()).toEqual(kit.map((l) => l.movementId).sort());
  });

  it("a retried hand-out takes stock once", async () => {
    const { reg } = await openRequest();
    const shirts = await shelf(shirt, "M");
    const key = idem();
    const first = await handOut(reg.id, 1, key);
    const again = await handOut(reg.id, 1, key);
    expect(again.kit.map((l) => l.movementId)).toEqual(first.kit.map((l) => l.movementId));
    expect(await shelf(shirt, "M")).toBe(shirts - 1);
    expect(
      (await people.getRegistrationKit({ id: reg.id }, { authData: W.owner })).kit,
    ).toHaveLength(2);
  });

  it("refuses a hand-out the shelf cannot cover, moving nothing", async () => {
    const { reg } = await openRequest();
    const shirts = await shelf(shirt, "M");
    const socksBefore = await shelf(socks, null);
    expect(await code(handOut(reg.id, shirts + 1))).toBe("failed_precondition");
    expect(await shelf(shirt, "M")).toBe(shirts);
    expect(await shelf(socks, null)).toBe(socksBefore);
    expect((await people.getRegistrationKit({ id: reg.id }, { authData: W.owner })).kit).toEqual(
      [],
    );
  });

  it("declining the request puts its kit back with compensating movements", async () => {
    const { reg } = await openRequest();
    const shirts = await shelf(shirt, "M");
    await handOut(reg.id, 1);
    expect(await shelf(shirt, "M")).toBe(shirts - 1);
    const declined = await people.decideRegistration(
      { idempotencyKey: idem(), id: reg.id, decision: "decline", reason: "No places this term" },
      { authData: W.frontDesk },
    );
    expect(declined.status).toBe("declined");
    // The decision only staged the put-back: the kit is still out until the relay runs.
    expect(await shelf(shirt, "M")).toBe(shirts - 1);
    expect(await relayTenantKitReversals(W.tenantId)).toEqual({
      done: 1,
      retrying: 0,
      deadLettered: 0,
    });
    expect(await shelf(shirt, "M")).toBe(shirts);
    const kit = (await people.getRegistrationKit({ id: reg.id }, { authData: W.owner })).kit;
    expect(kit).toHaveLength(2);
    expect(kit.every((l) => l.reversalMovementId !== null)).toBe(true);
    const ledger = await commerce.adminShopStockMovements(
      { productId: shirt, scopeId: W.branch.id },
      { authData: W.owner },
    );
    const mine = ledger.movements.filter((m) => m.registrationId === reg.id);
    expect(mine.map((m) => [m.reason, m.delta])).toEqual([
      ["issue_reversed", 1],
      ["issued", -1],
    ]);
    expect(mine[0]?.reversesId).toBe(mine[1]?.id);
    // A closed request gets no more kit.
    expect(await code(handOut(reg.id))).toBe("failed_precondition");
  });

  it("the family withdrawing their request puts its kit back too", async () => {
    const { reg, family } = await openRequest();
    const socksBefore = await shelf(socks, null);
    await handOut(reg.id, 1);
    const withdrawn = await people.decideRegistration(
      { idempotencyKey: idem(), id: reg.id, decision: "withdraw" },
      { authData: family },
    );
    expect(withdrawn.status).toBe("withdrawn");
    expect(await shelf(socks, null)).toBe(socksBefore - 1);
    expect((await relayTenantKitReversals(W.tenantId)).done).toBe(1);
    expect(await shelf(socks, null)).toBe(socksBefore);
  });

  it("a refused decline keeps the accepted member's kit", async () => {
    const { reg } = await openRequest();
    await people.decideRegistration(
      { idempotencyKey: idem(), id: reg.id, decision: "accept", teamId: W.teams.u10.id },
      { authData: W.frontDesk },
    );
    await handOut(reg.id, 1);
    const shirts = await shelf(shirt, "M");
    expect(
      await code(
        people.decideRegistration(
          { idempotencyKey: idem(), id: reg.id, decision: "decline", reason: "Changed our mind" },
          { authData: W.frontDesk },
        ),
      ),
    ).toBe("failed_precondition");
    // The refused decision staged nothing, so the relay has nothing to put back.
    expect((await relayTenantKitReversals(W.tenantId)).done).toBe(0);
    expect(await shelf(shirt, "M")).toBe(shirts);
    const kit = (await people.getRegistrationKit({ id: reg.id }, { authData: W.owner })).kit;
    expect(kit.every((l) => l.reversalMovementId === null)).toBe(true);
  });

  it("keeps families, out-of-scope reviewers and other academies out", async () => {
    const { reg, family } = await openRequest();
    const shirts = await shelf(shirt, "M");
    expect(
      await code(
        people.handOutRegistrationKit(
          {
            idempotencyKey: idem(),
            id: reg.id,
            scopeId: W.branch.id,
            items: [{ productId: shirt, variant: "M", quantity: 1 }],
          },
          { authData: family },
        ),
      ),
    ).toBe("permission_denied");
    expect(await code(people.getRegistrationKit({ id: reg.id }, { authData: family }))).toBe(
      "permission_denied",
    );
    const elsewhere = authAs({
      tenantID: W.tenantId,
      grants: [grant("front_desk", W.branch2.path)],
      name: "Other Desk",
    });
    expect(
      await code(
        people.handOutRegistrationKit(
          {
            idempotencyKey: idem(),
            id: reg.id,
            scopeId: W.branch2.id,
            items: [{ productId: shirt, variant: "M", quantity: 1 }],
          },
          { authData: elsewhere },
        ),
      ),
    ).toBe("permission_denied");
    // Another academy: the request does not exist there (not_found, never a hint).
    expect(
      await code(
        people.handOutRegistrationKit(
          {
            idempotencyKey: idem(),
            id: reg.id,
            scopeId: other.branch.id,
            items: [{ productId: shirt, variant: "M", quantity: 1 }],
          },
          { authData: other.owner },
        ),
      ),
    ).toBe("not_found");
    expect(await code(people.getRegistrationKit({ id: reg.id }, { authData: other.owner }))).toBe(
      "not_found",
    );
    expect(await shelf(shirt, "M")).toBe(shirts);
  });
});
