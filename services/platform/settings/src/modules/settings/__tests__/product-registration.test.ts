import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { buildRegistry } from "@academorix/settings";
import { describe, expect, it } from "vitest";

import {
  DEFINITION_FILES,
  PRODUCT_DEFINITIONS,
  SETTINGS_PRODUCTS,
  type SettingsProduct,
} from "../functions/definitions.function";

/*
 * PL-8j / ACA-1024 (lead ruling 19 Nov 2026): how products register their own settings. A
 * product's keys come from a Definitions File in its own unit, listed once in `definitions.ts`
 * under the product the placement table gives that unit, and a key prefix belongs to one product.
 * When the move window moves a unit to another product, this test names the entry to move.
 */

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../../../../..");

interface Placement {
  products: string[];
  units: Record<string, { product?: string }>;
}

const placement = JSON.parse(
  readFileSync(
    resolve(root, "packages/academorix/cli/src/config/structure/product-units.json"),
    "utf8",
  ),
) as Placement;

/**
 * Units with a Definitions File that the placement table has not placed yet. Exact: placing one
 * there means removing it here, and a new unplaced unit fails until it is placed.
 */
const UNPLACED_UNITS: Readonly<Record<string, SettingsProduct>> = {
  "services/academorix/operations/shifts": "workforce",
};

/**
 * Key prefixes two products declare today, recorded when the rule was set (19 Nov ruling,
 * built 27 Nov). Exact, so the list can only shrink: a new product never declares a key under
 * another product's prefix.
 */
const SHARED_PREFIXES: Readonly<Record<string, readonly SettingsProduct[]>> = {
  // the platform AI service's academy switch (platform) and the assistant's AI permissions
  // (academorix).
  ai: ["academorix", "platform"],
  // tenancy's plan / billing keys (platform) and commerce's family billing keys (academorix).
  billing: ["academorix", "platform"],
  // identity's own-profile privacy (platform); marketing's and people's privacy keys (academorix).
  privacy: ["academorix", "platform"],
};

describe("products register their own settings (PL-8j)", () => {
  it("uses the placement table's product list", () => {
    expect([...SETTINGS_PRODUCTS]).toEqual(placement.products);
  });

  it("lists each unit once and keeps the registration order", () => {
    const units = PRODUCT_DEFINITIONS.map((e) => e.unit);
    expect(new Set(units).size).toBe(units.length);
    expect(DEFINITION_FILES).toEqual(PRODUCT_DEFINITIONS.map((e) => e.file));
  });

  it("files each Definitions File under the product its unit is placed in", () => {
    const wrong: string[] = [];
    for (const { unit, product } of PRODUCT_DEFINITIONS) {
      const placed = placement.units[unit]?.product ?? UNPLACED_UNITS[unit];
      if (placed !== product) wrong.push(`${unit}: listed under ${product}, placed in ${placed}`);
    }
    expect(wrong).toEqual([]);
  });

  it("keeps the unplaced list exact", () => {
    for (const unit of Object.keys(UNPLACED_UNITS)) {
      expect(placement.units[unit], `${unit} is placed now: drop it from UNPLACED_UNITS`).toBe(
        undefined,
      );
      expect(PRODUCT_DEFINITIONS.some((e) => e.unit === unit)).toBe(true);
    }
  });

  it("imports each file from its own unit", () => {
    const src = readFileSync(resolve(here, "../functions/definitions.function.ts"), "utf8");
    const imports = new Map<string, string>();
    for (const m of src.matchAll(/^import (\w+) from "(\.[^"]+)";$/gm))
      imports.set(m[1]!, resolve(here, m[2]!));
    const entries = [...src.matchAll(/unit: "([^"]+)", file: (\w+) \}/g)];
    expect(entries.length).toBe(PRODUCT_DEFINITIONS.length);
    for (const [, unit, binding] of entries) {
      const from = imports.get(binding!);
      expect(from, `${binding} is not imported`).toBeDefined();
      expect(from!.startsWith(`${resolve(root, unit!)}/`), `${binding} comes from ${unit}`).toBe(
        true,
      );
    }
  });

  it("gives each key prefix to one product, apart from the recorded shared ones", () => {
    buildRegistry(DEFINITION_FILES); // a duplicate key still fails here first
    const owners = new Map<string, Set<SettingsProduct>>();
    for (const { product, file } of PRODUCT_DEFINITIONS)
      for (const def of Object.values(file)) {
        const prefix = def.key.split(".")[0]!;
        const set = owners.get(prefix) ?? new Set<SettingsProduct>();
        set.add(product);
        owners.set(prefix, set);
      }
    const shared = Object.fromEntries(
      [...owners]
        .filter(([, products]) => products.size > 1)
        .map(([prefix, products]) => [prefix, [...products].sort()]),
    );
    expect(shared).toEqual(SHARED_PREFIXES);
  });
});
