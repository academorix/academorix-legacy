import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { validateAllow } from "../device-qa-allow.function.mjs";

const ok = {
  platform: "ios",
  check: "contrast",
  element: "home.hero",
  issue: "ACA-75",
  reason: "brand lime on white, design review pending",
};

describe("device QA allowlist", () => {
  it("the committed allow.json is valid", () => {
    const file = fileURLToPath(new URL("../../device-qa/allow.json", import.meta.url));
    expect(validateAllow(JSON.parse(readFileSync(file, "utf8")))).toEqual([]);
  });

  it("accepts a reviewed entry for each platform", () => {
    expect(
      validateAllow([ok, { ...ok, platform: "android", check: "TouchTargetSizeCheck" }]),
    ).toEqual([]);
  });

  it("refuses an entry without an issue or a reason", () => {
    const problems = validateAllow([{ ...ok, issue: "", reason: "" }]);
    expect(problems).toContain("entry 0: issue must be a Linear id (ACA-<n>)");
    expect(problems).toContain("entry 0: reason must say why (10+ characters)");
  });

  it("refuses unknown platforms and checks", () => {
    expect(validateAllow([{ ...ok, platform: "web" }])[0]).toMatch(/platform/);
    expect(validateAllow([{ ...ok, check: "colour" }])).toEqual([
      "entry 0: unknown iOS audit type colour",
    ]);
    expect(validateAllow([{ ...ok, platform: "android", check: "contrast" }])).toEqual([
      "entry 0: an Android check is an ATF check class name (…Check)",
    ]);
    expect(validateAllow({})).toEqual(["allow.json must be an array"]);
  });
});
