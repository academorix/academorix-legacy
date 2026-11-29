import { newPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";
import { commerce, identity } from "~encore/clients";

import { testSlug } from "../../../../../../lib/testing";
import { makeWorld } from "../../../__tests__/test-world";

/*
 * F-17 (ACA-2220): the walk-in payer adopts a proposed id only when it is not an identity user
 * and not a member of the academy; otherwise a fresh synthetic id is minted.
 */

describe("walk-in payer proposal (F-17)", () => {
  it("refuses a real identity user's id and mints a fresh payer instead", async () => {
    const W = await makeWorld("wif");
    const u = await identity.createUser({
      email: `${testSlug("wif")}@example.test`,
      name: "Real Person",
      password: null,
      givenName: "Real",
      familyName: "Person",
    });
    const r = await commerce.walkInPayer({ proposedUserId: u.userId }, { authData: W.frontDesk });
    expect(r.userId).not.toBe(u.userId);
    expect(r.label).toBe("Walk-in customer");
    // Once set, later proposals are ignored.
    const again = await commerce.walkInPayer(
      { proposedUserId: newPublicId("user") },
      { authData: W.owner },
    );
    expect(again.userId).toBe(r.userId);
  });

  it("adopts an id that is no identity user and no member", async () => {
    const W = await makeWorld("wia");
    const proposed = newPublicId("user");
    const r = await commerce.walkInPayer({ proposedUserId: proposed }, { authData: W.frontDesk });
    expect(r.userId).toBe(proposed);
  });
});
