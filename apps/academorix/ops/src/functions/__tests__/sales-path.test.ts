import assert from "node:assert/strict";
import { test } from "node:test";

import type { OperatorLead } from "@academorix/api";

import { NAV_ITEMS } from "../nav.function.ts";
import {
  SALES_PATH,
  stepFigure,
  stepPlace,
  stepsOf,
  type SalesStep,
} from "../sales-path.function.ts";

const step = (id: SalesStep["id"]): SalesStep => SALES_PATH.find((s) => s.id === id)!;

const lead = (over: Partial<OperatorLead>): OperatorLead => ({
  tenantId: "ten_x",
  name: "Falcons",
  slug: "falcons",
  country: "AE",
  createdAt: "2026-11-01T10:00:00.000Z",
  stage: "setup",
  planStatus: null,
  trialEndsAt: null,
  athletes: null,
  staffLogins: null,
  ...over,
});

test("nine steps numbered 1 to 9: selling is 1 to 5, starting is 6 to 9", () => {
  assert.deepEqual(
    SALES_PATH.map((s) => s.n),
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
  );
  assert.deepEqual(
    stepsOf("selling").map((s) => s.n),
    [1, 2, 3, 4, 5],
  );
  assert.deepEqual(
    stepsOf("starting").map((s) => s.n),
    [6, 7, 8, 9],
  );
  assert.equal(new Set(SALES_PATH.map((s) => s.id)).size, 9);
});

test("a step on a shipped page for every operator links to it", () => {
  assert.deepEqual(stepPlace(step("leadForm"), []), { state: "open", to: "/leads" });
  assert.deepEqual(stepPlace(step("onboarding"), undefined), { state: "open", to: "/tenants" });
});

test("a step whose page needs a capability the operator lacks is named without a link", () => {
  assert.deepEqual(stepPlace(step("createAcademy"), []), { state: "locked", cap: "support" });
  assert.deepEqual(stepPlace(step("createAcademy"), ["support"]), {
    state: "open",
    to: "/invites",
  });
  assert.deepEqual(stepPlace(step("support"), ["roster"]), { state: "locked", cap: "support" });
});

test("a step whose page has not shipped says so, and links once its item is in the nav", () => {
  for (const id of ["qualify", "calculator", "proposal", "demo", "won"] as const) {
    const s = step(id);
    const shipped = NAV_ITEMS.find((i) => i.id === s.navId);
    if (shipped) assert.equal(stepPlace(s, ["support"]).state === "notYet", false, id);
    else assert.deepEqual(stepPlace(s, ["support"]), { state: "notYet" }, id);
  }
});

test("figures: every lead on the lead form, the academies setting up on onboarding, none elsewhere", () => {
  const leads = [
    lead({ tenantId: "1", stage: "setup" }),
    lead({ tenantId: "2", stage: "activated" }),
    lead({ tenantId: "3", stage: "setup" }),
    lead({ tenantId: "4", stage: "lapsed" }),
  ];
  assert.equal(stepFigure(step("leadForm"), leads), 4);
  assert.equal(stepFigure(step("onboarding"), leads), 2);
  assert.equal(stepFigure(step("proposal"), leads), null);
  assert.equal(stepFigure(step("leadForm"), undefined), null);
  assert.equal(stepFigure(step("leadForm"), []), 0);
});
