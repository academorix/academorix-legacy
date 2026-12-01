import assert from "node:assert/strict";
import { test } from "node:test";
import { areaOfStep, copyOutcome, groupByArea } from "../practice-model.ts";

const s = (
  id: string,
  state: "done" | "not_started" | "in_progress" | "blocked",
  required = true,
) => ({
  id,
  state,
  required,
});

test("steps group by area in a fixed order, server order kept inside", () => {
  const groups = groupByArea([
    s("families", "not_started"),
    s("companyInfo", "done"),
    s("payments", "in_progress"),
    s("profile", "not_started"),
  ]);
  assert.deepEqual(
    groups.map((g) => g.area),
    ["academy", "billing", "people"],
  );
  assert.deepEqual(
    groups[0]!.steps.map((x) => x.id),
    ["companyInfo", "profile"],
  );
  assert.equal(groups[0]!.done, 1);
  assert.equal(groups[0]!.requiredOpen, 1);
});

test("optional open steps do not count as blocking; unknown ids go to other", () => {
  const groups = groupByArea([s("domain", "not_started", false), s("brandNew", "done")]);
  assert.equal(groups[0]!.requiredOpen, 0);
  assert.equal(areaOfStep("brandNew"), "other");
  assert.equal(groups[1]!.area, "other");
});

test("no steps, no areas", () => assert.deepEqual(groupByArea([]), []));

test("copy outcome keeps display order", () => {
  const o = copyOutcome({ copied: ["plans", "sports"], skipped: ["branding"] });
  assert.deepEqual(o.copied, ["sports", "plans"]);
  assert.deepEqual(o.skipped, ["branding"]);
});
