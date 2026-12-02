/**
 * Kit handed out from stock at registration (ACA-1912): the inventory side end to end through the
 * internal commerce endpoints (Encore suite, run on ci-box). Issuing writes `issued` movements on
 * the one ledger; a retried hand-out replays once; a shelf that cannot cover a line moves nothing;
 * the reversal is a compensating movement per line (the issued one stays), done at most once;
 * another academy reads and reverses none of it.
 */
import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { authAs, grant, idem } from "../../../../../../platform/service-kit/testing";
import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";

let W: World;
let other: World;
let shirt: string;
let shorts: string;
let membership: string;

const product = async (w: World, kind: "kit" | "membership", name: string, variants: string[]) =>
  (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind,
        name,
        description: "",
        priceMinor: 6_000,
        currency: "AED",
        returnWindowDays: kind === "kit" ? 30 : null,
        variants,
        sessions: null,
        active: true,
      },
      { authData: w.owner },
    )
  ).id;

const receive = (w: World, productId: string, variant: string | null, scopeId: string, n: number) =>
  commerce.moveShopStock(
    { idempotencyKey: idem(), productId, variant, scopeId, reason: "received", quantity: n },
    { authData: w.owner },
  );

const onHand = async (w: World, productId: string, variant: string | null, scopeId: string) =>
  (await commerce.adminShopStock({ scopeId, productId }, { authData: w.owner })).levels.find(
    (l) => l.variant === variant,
  )?.onHand ?? 0;

const movementsOf = async (w: World, registrationId: string) => {
  const orm = await getOrm();
  return withTenant(orm, w.owner, (em) =>
    em.execute<{ reason: string; delta: number }[]>(
      `SELECT reason, delta FROM shop_stock_movements
        WHERE registration_id = ?::uuid ORDER BY created_at, id`,
      [fromPublicId("registration", registrationId)],
    ),
  );
};

beforeAll(async () => {
  W = await makeWorld("kit");
  other = await makeWorld("kit2");
  shirt = await product(W, "kit", "Training shirt", ["S", "M"]);
  shorts = await product(W, "kit", "Training shorts", []);
  membership = await product(W, "membership", "Monthly", []);
  await receive(W, shirt, "M", W.dubai.id, 10);
  await receive(W, shorts, null, W.dubai.id, 4);
});

describe("kit handed out at registration", () => {
  it("issues every line as an issued movement on the ledger, recorded against the member", async () => {
    const registrationId = newPublicId("registration");
    const { kit } = await commerce.issueRegistrationKit(
      {
        idempotencyKey: idem(),
        registrationId,
        athleteId: W.athleteId,
        scopeId: W.dubai.id,
        items: [
          { productId: shirt, variant: "M", quantity: 2 },
          { productId: shorts, quantity: 1 },
        ],
        note: "Starter pack",
      },
      { authData: W.frontDesk },
    );
    expect(kit).toHaveLength(2);
    for (const line of kit)
      expect(line).toMatchObject({
        registrationId,
        athleteId: W.athleteId,
        scopeId: W.dubai.id,
        reversalMovementId: null,
      });
    expect(kit.map((l) => [l.productId, l.variant, l.quantity]).sort()).toEqual(
      [
        [shirt, "M", 2],
        [shorts, null, 1],
      ].sort(),
    );
    expect(await onHand(W, shirt, "M", W.dubai.id)).toBe(8);
    expect(await onHand(W, shorts, null, W.dubai.id)).toBe(3);

    const history = await commerce.adminShopStockMovements(
      { productId: shirt, scopeId: W.dubai.id },
      { authData: W.owner },
    );
    expect(history.movements[0]).toMatchObject({
      reason: "issued",
      delta: -2,
      onHandAfter: 8,
      registrationId,
      athleteId: W.athleteId,
      reversesId: null,
    });

    const read = await commerce.registrationKit({ registrationId }, { authData: W.owner });
    expect(read.kit.map((l) => l.movementId).sort()).toEqual(kit.map((l) => l.movementId).sort());
  });

  it("replays a retried hand-out once and refuses its key for a different hand-out", async () => {
    const before = await onHand(W, shirt, "M", W.dubai.id);
    const request: Parameters<typeof commerce.issueRegistrationKit>[0] = {
      idempotencyKey: idem(),
      registrationId: newPublicId("registration"),
      athleteId: null,
      scopeId: W.dubai.id,
      items: [{ productId: shirt, variant: "M", quantity: 1 }],
    };
    const first = await commerce.issueRegistrationKit(request, { authData: W.frontDesk });
    const again = await commerce.issueRegistrationKit(request, { authData: W.frontDesk });
    expect(again.kit.map((l) => l.movementId)).toEqual(first.kit.map((l) => l.movementId));
    expect(await onHand(W, shirt, "M", W.dubai.id)).toBe(before - 1);
    expect(await movementsOf(W, request.registrationId)).toHaveLength(1);
    await expect(
      commerce.issueRegistrationKit(
        { ...request, items: [{ productId: shirt, variant: "M", quantity: 2 }] },
        { authData: W.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("moves nothing when the shelf cannot cover one line (never below zero)", async () => {
    const shirtsBefore = await onHand(W, shirt, "M", W.dubai.id);
    const shortsBefore = await onHand(W, shorts, null, W.dubai.id);
    const registrationId = newPublicId("registration");
    await expect(
      commerce.issueRegistrationKit(
        {
          idempotencyKey: idem(),
          registrationId,
          athleteId: null,
          scopeId: W.dubai.id,
          items: [
            { productId: shirt, variant: "M", quantity: 1 },
            { productId: shorts, quantity: shortsBefore + 1 },
          ],
        },
        { authData: W.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    expect(await onHand(W, shirt, "M", W.dubai.id)).toBe(shirtsBefore);
    expect(await onHand(W, shorts, null, W.dubai.id)).toBe(shortsBefore);
    expect(await movementsOf(W, registrationId)).toHaveLength(0);
  });

  it("refuses bad lines: none, a repeated item, a wrong size, a non-kit product, a zero quantity", async () => {
    const base = {
      registrationId: newPublicId("registration"),
      athleteId: null,
      scopeId: W.dubai.id,
    };
    const refusal = (items: Parameters<typeof commerce.issueRegistrationKit>[0]["items"]) =>
      commerce.issueRegistrationKit(
        { ...base, idempotencyKey: idem(), items },
        { authData: W.frontDesk },
      );
    await expect(refusal([])).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      refusal([
        { productId: shirt, variant: "M", quantity: 1 },
        { productId: shirt, variant: " M ", quantity: 1 },
      ]),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(refusal([{ productId: shirt, variant: "XL", quantity: 1 }])).rejects.toMatchObject(
      {
        code: "invalid_argument",
      },
    );
    await expect(refusal([{ productId: membership, quantity: 1 }])).rejects.toMatchObject({
      code: "failed_precondition",
    });
    await expect(refusal([{ productId: shirt, variant: "M", quantity: 0 }])).rejects.toMatchObject({
      code: "invalid_argument",
    });
  });

  it("puts every line back with a compensating movement, once, keeping the issued ones", async () => {
    const registrationId = newPublicId("registration");
    await receive(W, shirt, "M", W.riyadh.id, 3);
    const shirtsDubai = await onHand(W, shirt, "M", W.dubai.id);
    for (const scopeId of [W.dubai.id, W.riyadh.id])
      await commerce.issueRegistrationKit(
        {
          idempotencyKey: idem(),
          registrationId,
          athleteId: W.athleteId,
          scopeId,
          items: [{ productId: shirt, variant: "M", quantity: 1 }],
        },
        { authData: W.owner },
      );
    expect(await onHand(W, shirt, "M", W.riyadh.id)).toBe(2);

    // A family withdrawing their own request reverses it: no stock permission is needed here.
    const back = await commerce.reverseRegistrationKit(
      { key: `kitrev.${idem()}`, registrationId },
      { authData: W.family },
    );
    expect(back.reversed).toBe(2);
    expect(back.kit.every((l) => l.reversalMovementId !== null && l.reversedAt !== null)).toBe(
      true,
    );
    expect(await onHand(W, shirt, "M", W.dubai.id)).toBe(shirtsDubai);
    expect(await onHand(W, shirt, "M", W.riyadh.id)).toBe(3);
    expect((await movementsOf(W, registrationId)).map((m) => [m.reason, Number(m.delta)])).toEqual([
      ["issued", -1],
      ["issued", -1],
      ["issue_reversed", 1],
      ["issue_reversed", 1],
    ]);

    // Again, under a new key: nothing left to put back, nothing written.
    const twice = await commerce.reverseRegistrationKit(
      { key: `kitrev.${idem()}`, registrationId },
      { authData: W.owner },
    );
    expect(twice.reversed).toBe(0);
    expect(await movementsOf(W, registrationId)).toHaveLength(4);
    expect(await onHand(W, shirt, "M", W.riyadh.id)).toBe(3);
  });

  it("keeps a branch desk to its own shelf and families off the hand-out", async () => {
    const dubaiDesk = authAs({
      tenantID: W.tenantId,
      grants: [grant("front_desk", W.dubai.path)],
      name: "Dana Desk",
    });
    const request = (scopeId: string) => ({
      idempotencyKey: idem(),
      registrationId: newPublicId("registration"),
      athleteId: null,
      scopeId,
      items: [{ productId: shirt, variant: "M", quantity: 1 }],
    });
    // ACA-1912, CTO condition 30 Nov: a front desk has no structure.view, and its context lists
    // only its own branch and the academy, so a sibling branch answers exactly like another
    // academy's branch or a made-up id: not_found. A branch manager reads the whole structure
    // (GET /tenancy/structure lists every branch), so a sibling tells them nothing new:
    // permission_denied. Nothing is written on any refused path.
    const riyadhBefore = await onHand(W, shirt, "M", W.riyadh.id);
    for (const scopeId of [W.riyadh.id, other.dubai.id, newPublicId("scope")])
      await expect(
        commerce.issueRegistrationKit(request(scopeId), { authData: dubaiDesk }),
      ).rejects.toMatchObject({ code: "not_found" });
    const dubaiManager = authAs({
      tenantID: W.tenantId,
      grants: [grant("branch_manager", W.dubai.path)],
      name: "Mona Manager",
    });
    await expect(
      commerce.issueRegistrationKit(request(W.riyadh.id), { authData: dubaiManager }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      commerce.issueRegistrationKit(request(other.dubai.id), { authData: dubaiManager }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(await onHand(W, shirt, "M", W.riyadh.id)).toBe(riyadhBefore);
    await expect(
      commerce.issueRegistrationKit(request(W.dubai.id), { authData: W.family }),
    ).rejects.toMatchObject({ code: "permission_denied" });
    const ok = await commerce.issueRegistrationKit(request(W.dubai.id), { authData: dubaiDesk });
    expect(ok.kit).toHaveLength(1);
  });

  it("keeps academies apart: another academy reads, reverses and issues none of it", async () => {
    const registrationId = newPublicId("registration");
    await commerce.issueRegistrationKit(
      {
        idempotencyKey: idem(),
        registrationId,
        athleteId: W.athleteId,
        scopeId: W.dubai.id,
        items: [{ productId: shirt, variant: "M", quantity: 1 }],
      },
      { authData: W.owner },
    );
    const level = await onHand(W, shirt, "M", W.dubai.id);
    expect(
      (await commerce.registrationKit({ registrationId }, { authData: other.owner })).kit,
    ).toEqual([]);
    const theirs = await commerce.reverseRegistrationKit(
      { key: `kitrev.${idem()}`, registrationId },
      { authData: other.owner },
    );
    expect(theirs.reversed).toBe(0);
    expect(await onHand(W, shirt, "M", W.dubai.id)).toBe(level);
    // A's branch and A's product are unknown in B's academy (not_found, never a hint).
    await expect(
      commerce.issueRegistrationKit(
        {
          idempotencyKey: idem(),
          registrationId: newPublicId("registration"),
          athleteId: null,
          scopeId: W.dubai.id,
          items: [{ productId: shirt, variant: "M", quantity: 1 }],
        },
        { authData: other.owner },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(await onHand(W, shirt, "M", W.dubai.id)).toBe(level);
  });

  it("ignores a tenant id the client slips into the request", async () => {
    const theirShirt = await product(other, "kit", "Away shirt", []);
    await receive(other, theirShirt, null, other.dubai.id, 2);
    const registrationId = newPublicId("registration");
    // Extra fields a tampered caller could send; the request type has no tenant field at all.
    const injected: Parameters<typeof commerce.issueRegistrationKit>[0] & {
      tenantId: string;
      tenantID: string;
    } = {
      idempotencyKey: idem(),
      registrationId,
      athleteId: null,
      scopeId: other.dubai.id,
      items: [{ productId: theirShirt, quantity: 1 }],
      tenantId: W.tenantId,
      tenantID: W.tenantId,
    };
    const { kit } = await commerce.issueRegistrationKit(injected, { authData: other.owner });
    expect(kit).toHaveLength(1);
    expect(await onHand(other, theirShirt, null, other.dubai.id)).toBe(1);
    expect((await commerce.registrationKit({ registrationId }, { authData: W.owner })).kit).toEqual(
      [],
    );
    expect(await movementsOf(W, registrationId)).toHaveLength(0);
    expect(await movementsOf(other, registrationId)).toHaveLength(1);
  });

  it("an unwrapped query sees no kit movement (RLS ENABLE + FORCE, fail closed)", async () => {
    const orm = await getOrm();
    const rows = await withGlobal(orm, (em) =>
      em.execute<{ n: string }[]>(
        `SELECT COUNT(*)::text AS n FROM shop_stock_movements WHERE registration_id IS NOT NULL`,
      ),
    );
    expect(Number(rows[0]?.n ?? "-1")).toBe(0);
  });
});
