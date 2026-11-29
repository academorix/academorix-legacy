import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import { makeWorld, type World } from "./test-world";

/*
 * `GET /commerce/admin/payers?ids=…` (backlog M17): a screen that already holds a few payer ids asks for exactly
 * them. Only payers of this academy come back; an id that is not a payer here is left out; no `ids` lists everyone.
 */

let W: World;

beforeAll(async () => {
  W = await makeWorld("apid");
  const kit = (
    await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "Training kit",
        description: "Shirt + shorts",
        priceMinor: 18_000,
        currency: "AED",
        returnWindowDays: 30,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: W.owner },
    )
  ).id;
  await commerce.createOrderEndpoint(
    {
      idempotencyKey: idem(),
      payerUserId: W.family.userID,
      scopeId: W.dubai.id,
      lines: [{ productId: kit, quantity: 1 }],
      submit: true,
    },
    { authData: W.owner },
  );
});

describe("adminPayers by ids", () => {
  it("returns exactly the payers asked for, leaves out an id that is not a payer, and lists everyone without ids", async () => {
    const all = (await commerce.adminPayers({}, { authData: W.owner })).payers;
    expect(all.map((p) => p.userId)).toContain(W.family.userID);
    const stranger = newPublicId("user");
    const only = await commerce.adminPayers(
      { ids: `${W.family.userID},${stranger}` },
      { authData: W.owner },
    );
    expect(only.payers.map((p) => p.userId)).toEqual([W.family.userID]);
    const none = await commerce.adminPayers({ ids: stranger }, { authData: W.owner });
    expect(none.payers).toEqual([]);
  });

  it("refuses an id that is not a user id", async () => {
    await expect(
      commerce.adminPayers({ ids: "not-an-id" }, { authData: W.owner }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("a caller without orders.manage gets the permission refusal, not an id error, even with a bad id", async () => {
    const asFamily = { authData: W.family };
    await expect(commerce.adminPayers({ ids: "not-an-id" }, asFamily)).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(commerce.adminPayers({ ids: W.family.userID }, asFamily)).rejects.toMatchObject({
      code: "permission_denied",
    });
  });
});
