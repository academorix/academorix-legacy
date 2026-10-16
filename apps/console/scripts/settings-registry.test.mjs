import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

/*
 * Settings registry help metadata coverage test (spec 056): every id in registry.ts
 * has an entry in registry-help.ts with a known domain (and, when set, a valid help link), and every
 * item block in the registry text contains a non-empty description.
 */

const REGISTRY_PATH = resolve(
  import.meta.dirname,
  "../src/components/dashboard/settings/registry.ts",
);
const HELP_PATH = resolve(
  import.meta.dirname,
  "../src/components/dashboard/settings/registry-help.ts",
);

const DOMAINS = new Set(["account", "people", "money", "communication", "safety", "data"]);

describe("settings registry help", () => {
  it("every registry id has a help entry", async () => {
    // Read registry.ts as TEXT (can't import: pulls icon packages)
    const registryText = readFileSync(REGISTRY_PATH, "utf-8");

    // Extract all id: "x" values via regex
    const idRegex = /id:\s*"([^"]+)"/g;
    const ids = [];
    let match;
    while ((match = idRegex.exec(registryText)) !== null) {
      ids.push(match[1]);
    }

    assert(ids.length > 0, "No ids found in registry.ts");

    // Import SETTINGS_HELP (ESM, TS file compiled on-the-fly by Node)
    const { SETTINGS_HELP } = await import(HELP_PATH);

    // Check every id has an entry
    for (const id of ids) {
      assert(SETTINGS_HELP[id], `Missing SETTINGS_HELP entry for id "${id}"`);
      assert(
        DOMAINS.has(SETTINGS_HELP[id].domain),
        `Unknown domain "${SETTINGS_HELP[id].domain}" for id "${id}"`,
      );
      // A help link is optional, but when set it must be a real target: an absolute URL or a route.
      const path = SETTINGS_HELP[id].helpPath;
      assert(
        path === undefined || /^(https:\/\/|\/)/.test(path),
        `helpPath for "${id}" must be an https URL or a route, got "${path}"`,
      );
    }
  });

  it("every registry item has a description", () => {
    const registryText = readFileSync(REGISTRY_PATH, "utf-8");

    // Extract item blocks: { id: "...", ... }
    // Simplified: find each id, then scan forward to the next id (or end) for description: "..."
    const idRegex = /id:\s*"([^"]+)"/g;
    const matchAll = registryText.matchAll(/id:\s*"([^"]+)"/g);
    const ids = Array.from(matchAll, (m) => ({ id: m[1], index: m.index }));

    for (let i = 0; i < ids.length; i++) {
      const { id, index } = ids[i];
      const nextIndex = ids[i + 1]?.index ?? registryText.length;
      const block = registryText.slice(index, nextIndex);

      // Extract description from this block
      const descMatch = block.match(/description:\s*"([^"]+)"/);
      assert(descMatch, `Missing description for id "${id}"`);
      assert(descMatch[1].trim().length > 0, `Empty description for id "${id}"`);
    }
  });
});
