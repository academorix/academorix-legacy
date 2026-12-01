import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

/*
 * Settings registry coverage (spec 056): every id in registry.ts has a known domain in
 * registry-help.ts (the hero accent), and every registry item has a description.
 * registry.ts is read as text: importing it pulls the icon packages.
 */

const REGISTRY_PATH = resolve(
  import.meta.dirname,
  "..",
  "..",
  "src",
  "components",
  "dashboard",
  "settings",
  "registry.ts",
);
const HELP_PATH = resolve(
  import.meta.dirname,
  "..",
  "..",
  "src",
  "components",
  "dashboard",
  "settings",
  "registry-help.ts",
);

const DOMAINS = new Set(["account", "people", "money", "communication", "safety", "data"]);

const registryText = readFileSync(REGISTRY_PATH, "utf-8");
const ids = Array.from(registryText.matchAll(/id:\s*"([^"]+)"/g), (m) => ({
  id: m[1],
  index: m.index,
}));

describe("settings registry help", () => {
  it("every registry id has a known domain", async () => {
    assert(ids.length > 0, "No ids found in registry.ts");
    const { SETTINGS_DOMAIN } = await import(HELP_PATH);
    for (const { id } of ids) {
      assert(DOMAINS.has(SETTINGS_DOMAIN[id]), `Missing or unknown domain for id "${id}"`);
    }
  });

  it("every registry item has a description", () => {
    for (let i = 0; i < ids.length; i++) {
      const { id, index } = ids[i];
      const block = registryText.slice(index, ids[i + 1]?.index ?? registryText.length);
      const desc = block.match(/description:\s*"([^"]+)"/);
      assert(desc && desc[1].trim().length > 0, `Missing description for id "${id}"`);
    }
  });
});
