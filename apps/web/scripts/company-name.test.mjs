/**
 * Guardrail (ACA-2108): the registered company is "Figentra Technologies FZ-LLC" (RAKEZ free zone;
 * the owner's decision, and the name the legal text v1.0 uses). Nothing the website ships, and no
 * document of the Sanity change set, names it another way ("Figentra Technologies LLC",
 * "… L.L.C.", "… FZE"):
 *
 *   1. every text file of `apps/web` (content, dictionaries, the twelve JSON languages, components,
 *      tests, public files);
 *   2. `apps/studio/seed/change-legal-v1.ndjson` when the seed has written it (it is not committed;
 *      `seed.ts --check` holds the same rule for every document it builds).
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CHANGE_SET = resolve(WEB, "../studio/seed/change-legal-v1.ndjson");
const OLD_NAME = /Figentra Technologies(?! FZ-LLC)/;
const TEXT = /\.(ts|tsx|mts|mjs|js|cjs|json|md|mdx|txt|css|html|xml|svg|yml|yaml|webmanifest)$/;
const SKIP = new Set(["node_modules", ".next", ".open-next", ".turbo", ".wrangler", "out", "dist"]);
const SELF = fileURLToPath(import.meta.url);

const files = (dir) =>
  readdirSync(dir).flatMap((f) => {
    if (SKIP.has(f)) return [];
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : TEXT.test(f) && p !== SELF ? [p] : [];
  });

const hits = (text, where) =>
  text.split("\n").flatMap((line, i) => (OLD_NAME.test(line) ? [`${where}:${i + 1}`] : []));

test("the pattern tells the old name from the registered one", () => {
  assert.match("Figentra Technologies LLC", OLD_NAME);
  assert.match("Figentra Technologies L.L.C.", OLD_NAME);
  assert.match("Figentra Technologies FZE", OLD_NAME);
  assert.doesNotMatch("Figentra Technologies FZ-LLC", OLD_NAME);
});

test("apps/web names the company only as Figentra Technologies FZ-LLC", () => {
  const found = files(WEB).flatMap((f) => hits(readFileSync(f, "utf8"), f.slice(WEB.length + 1)));
  assert.deepEqual(found, []);
});

test("the change set names the company only as Figentra Technologies FZ-LLC", (t) => {
  if (!existsSync(CHANGE_SET)) return t.skip("not written (run the Studio seed)");
  const text = readFileSync(CHANGE_SET, "utf8");
  assert.ok(text.includes("Figentra Technologies FZ-LLC"));
  assert.deepEqual(hits(text, "change-legal-v1.ndjson"), []);
});
