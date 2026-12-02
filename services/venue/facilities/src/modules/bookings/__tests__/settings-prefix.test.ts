import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";

import { describe, expect, it } from "vitest";

import { isModulePrefix } from "../../../../../../platform/settings/src/modules/settings/functions/module-prefix.function";
import { FACILITIES_SETTINGS_PREFIX } from "../functions/settings-definitions.function";

/*
 * ACA-1501 r2: facilities read its quote ceiling with the prefix `facilities.hire.`, which the settings service refuses
 * (one-segment module prefixes only), so every hire quote failed. Pure: the prefixes facilities passes are held to the
 * same rule `tenantValuesInternal` enforces, without Encore.
 */

describe("facilities' settings reads", () => {
  it("use a module prefix the settings service accepts", () => {
    expect(isModulePrefix(FACILITIES_SETTINGS_PREFIX)).toBe(true);
    expect(isModulePrefix("facilities.hire.")).toBe(false);
    expect("facilities.hire.quoteValidMaxDays".startsWith(FACILITIES_SETTINGS_PREFIX)).toBe(true);
  });

  it("pass only module prefixes to tenantValuesInternal in every facilities file", () => {
    // Every folder of the service (encore.service.ts and src/), four levels above __tests__.
    const service = join(__dirname, "../../../..");
    const files = readdirSync(service, { recursive: true, encoding: "utf8" }).filter(
      (f) =>
        f.endsWith(".ts") &&
        !f.endsWith(".test.ts") &&
        !f.split(sep).some((d) => d === "__tests__" || d === "node_modules"),
    );
    const passed = files.flatMap((f) =>
      [
        ...readFileSync(join(service, f), "utf8").matchAll(
          /tenantValuesInternal\(\{[^}]*?prefix:\s*([^,}\s]+)/g,
        ),
      ].map((m) => m[1] ?? ""),
    );
    expect(passed).toContain("FACILITIES_SETTINGS_PREFIX");
    const values = passed.map((p) =>
      p === "FACILITIES_SETTINGS_PREFIX"
        ? FACILITIES_SETTINGS_PREFIX
        : (/^"([^"]*)"$/.exec(p)?.[1] ?? p),
    );
    expect(values.filter((v) => !isModulePrefix(v))).toEqual([]);
  });
});
