import { expect, test } from "@playwright/test";

import { asRecord } from "../api/support/api-client";
import { expectRefused, list, MOBILE, mobileSignIn, read } from "./support";

/*
 * Spec 050 task 10.3 (Requirement 8.2): a family reads only its own children and bills. A miss
 * on another family's record is `not_found` (no existence leak); an athlete has no invoices.
 */
test.describe("mobile isolation negatives", () => {
  test("Sara cannot read Zain's athlete or pickup overview", async () => {
    const zain = await mobileSignIn(MOBILE.zain);
    const zainId = String((await read(zain.client, "GET /identity/me")).athleteId);
    const sara = await mobileSignIn(MOBILE.sara);

    expectRefused(await sara.client.get(`/people/athletes/${zainId}/profile`));
    expectRefused(await sara.client.get(`/safety/pickup-overview/${zainId}`));
  });

  test("Sara cannot read another family's invoice", async () => {
    const omar = await mobileSignIn(MOBILE.omar);
    const theirs = list((await read(omar.client, "GET /commerce/family/invoices")).invoices);
    test.skip(theirs.length === 0, "seed: Omar's family has no invoice to probe with");
    const sara = await mobileSignIn(MOBILE.sara);
    const own = list((await read(sara.client, "GET /commerce/family/invoices")).invoices);
    const foreign = theirs.find((i) => !own.some((o) => o.id === i.id));
    test.skip(!foreign, "seed: every invoice of Omar's is also Sara's");

    expectRefused(await sara.client.get(`/commerce/family/invoices/${String(foreign?.id)}`));
  });

  test("Zain cannot read any invoice", async () => {
    const sara = await mobileSignIn(MOBILE.sara);
    const invoice = list((await read(sara.client, "GET /commerce/family/invoices")).invoices)[0];
    test.skip(!invoice, "seed: Sara has no invoice to probe with");
    const zain = await mobileSignIn(MOBILE.zain);

    expectRefused(await zain.client.get(`/commerce/family/invoices/${String(invoice?.id)}`), [
      "not_found",
      "permission_denied",
    ]);
    const mine = await zain.client.get("/commerce/family/invoices");
    if (mine.ok)
      expect(list(asRecord(mine.json).invoices), "an athlete pays no invoice").toHaveLength(0);
    else expectRefused(mine, ["not_found", "permission_denied"]);
  });
});
