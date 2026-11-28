import assert from "node:assert/strict";
import { test } from "node:test";

import { paymentsAccountLine } from "./payments-scope-model.ts";

/* ACA-2645: Payments names whose Stripe account it shows, for the scope the header shows. */

test("at the academy: the academy's account", () => {
  assert.deepEqual(paymentsAccountLine({ academy: "Elite", node: null, connected: true }), {
    key: "console.pay.account.ofAcademy",
    values: { academy: "Elite" },
  });
});

test("at a branch: the branch takes payments through the academy's account", () => {
  assert.deepEqual(
    paymentsAccountLine({ academy: "Elite", node: { name: "Marina" }, connected: true }),
    { key: "console.pay.account.ofAcademyAtNode", values: { academy: "Elite", name: "Marina" } },
  );
});

test("no connected account: an empty state for the academy, and for the branch in scope", () => {
  assert.equal(
    paymentsAccountLine({ academy: "Elite", node: null, connected: false }).key,
    "console.pay.account.noneYet",
  );
  assert.deepEqual(
    paymentsAccountLine({ academy: "Elite", node: { name: "Marina" }, connected: false }),
    { key: "console.pay.account.noneYetAtNode", values: { academy: "Elite", name: "Marina" } },
  );
});
