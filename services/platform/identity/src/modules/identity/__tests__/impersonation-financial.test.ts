import { beforeAll, describe, expect, it } from "vitest";
import { commerce, support, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { idem } from "../../../../../../lib/testing";
import {
  supportWorld,
  type SupportWorld,
} from "../../../../../support/src/contracts/testing/test-world";
import { resolveAuth } from "../services/auth";

/*
 * Review item 6: an operator inside a support session cannot change the entity's VAT status, tax number
 * or legal details, nor refund / void: refused AT RUNTIME by the impersonation guard (a call, not a
 * source-text check), and the refusal is recorded in the session's activity.
 */
describe("support session: financial endpoints are refused at runtime", () => {
  let W: SupportWorld;
  let inside: AuthData;
  let grantId: string;

  beforeAll(async () => {
    W = await supportWorld("impfin");
    const g = await support.createGrant(
      { idempotencyKey: idem(), scope: "academy", hours: 4, reason: "Check the VAT setting" },
      { authData: W.owner },
    );
    grantId = g.id;
    const r = await support.enterGrant(
      { id: grantId, idempotencyKey: idem() },
      { authData: W.operator },
    );
    inside = await resolveAuth({ authorization: `Bearer ${r.token}` });
  });

  it("the session is an Acting-For one", () => {
    expect(inside.actingFor).toBeTruthy();
  });

  it("VAT status, entity edit and entity create are refused", async () => {
    await expect(
      tenancy.setEntityVatStatus(
        { idempotencyKey: idem(), id: "ent_x", status: "not_registered" },
        { authData: inside },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(
      tenancy.updateBusinessEntity(
        { idempotencyKey: idem(), id: "ent_x", patch: { vatNumber: "100123456700003" } },
        { authData: inside },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    await expect(
      tenancy.createBusinessEntity(
        {
          idempotencyKey: idem(),
          legalName: "Operator LLC",
          country: "AE",
          type: "company",
          vatNumber: null,
          crNumber: null,
          address: "x",
        },
        { authData: inside },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("a money endpoint is refused too, and the refusals are in the session's activity", async () => {
    await expect(
      commerce.issueRefund(
        {
          idempotencyKey: idem(),
          orderId: "ord_x",
          amountMinor: 100,
          destination: "wallet",
          reason: "goodwill",
          note: "",
        },
        { authData: inside },
      ),
    ).rejects.toMatchObject({ code: "failed_precondition" });
    const act = await support.grantActivity({ id: grantId }, { authData: W.owner });
    expect(
      act.entries.filter((e) => e.outcome === "refused:financial").length,
    ).toBeGreaterThanOrEqual(4);
  });

  it("an untagged read still works inside the session", async () => {
    expect(await tenancy.academyPlan({ authData: inside })).toBeTruthy();
  });
});
