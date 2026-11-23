/**
 * Guardrail (ACA-2113, flipping ACA-2108's): the company is "Figentra Technologies LLC"
 * (`@academorix/domain` `COMPANY_FACTS`). No file we ship, and no document of the Sanity change
 * set, names it another way ("… FZ-LLC", "… FZE", "… L.L.C.") or prints the former free-zone
 * licence (RAKEZ, its numbers, its registered address). The rule, its scope and its allowlist live
 * in `company-name-rule.mjs` (the Studio seed's `--check` uses the same):
 *
 *   1. every tracked text file of the website, Studio, pitch deck, mobile store config, services,
 *      emails, the domain package (the facts source), docs, LICENSE and REMAINING-TASKS.md;
 *   2. `apps/studio/seed/change-legal-v1.ndjson` when the seed has written it (it is not committed).
 *
 * Legal text v1.0 is the one exception (it changes with v1.0.1, ACA-2138): see `ALLOWLIST`.
 *
 * Run: `pnpm --filter @academorix/web test`.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  ALLOWLIST,
  COMPANY_NAME,
  FORBIDDEN,
  SCOPE,
  documentViolations,
  isAllowlisted,
  legalTextStrings,
  violations,
} from "./company-name-rule.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const CHANGE_SET = resolve(ROOT, "apps/studio/seed/change-legal-v1.ndjson");
const TEXT =
  /(\.(ts|tsx|mts|mjs|js|cjs|json|md|mdx|txt|css|html|xml|svg|yml|yaml|webmanifest|ndjson)|^LICENSE)$/;
const SKIP = new Set([
  "node_modules",
  ".next",
  ".open-next",
  ".turbo",
  ".wrangler",
  "out",
  "dist",
  "seed",
]);
const LEGAL = legalTextStrings();

/** The tracked files in scope (git), or a walk of the same folders when git is not there. */
function scopeFiles() {
  try {
    return execFileSync("git", ["ls-files", "-z", "--", ...SCOPE], { cwd: ROOT, encoding: "utf8" })
      .split("\0")
      .filter(Boolean);
  } catch {
    const walk = (p) =>
      !existsSync(p)
        ? []
        : statSync(p).isDirectory()
          ? readdirSync(p).flatMap((f) => (SKIP.has(f) ? [] : walk(join(p, f))))
          : [relative(ROOT, p)];
    return SCOPE.flatMap((s) => walk(resolve(ROOT, s)));
  }
}

test("the pattern tells the company's name from the former forms and licence details", () => {
  for (const bad of [
    "Figentra Technologies FZ-LLC",
    "Figentra Technologies L.L.C.",
    "Figentra Technologies FZE",
    "Figentra Technologies",
    "a free zone company registered with RAKEZ",
    "licence 47034892",
    "registration 0000004092655",
    "VUNE3340, Compass Building, Al Hulaila",
    "Renamed Holdings FZ-LLC",
    "Example L.L.C",
  ])
    assert.match(bad, FORBIDDEN, bad);
  for (const good of [
    COMPANY_NAME,
    `© 2026 ${COMPANY_NAME}. All rights reserved.`,
    `Academorix is a brand of ${COMPANY_NAME}, United Arab Emirates.`,
    `${COMPANY_NAME}-এর`,
    `${COMPANY_NAME}'nin`,
    "FZE1Ab+c", // base64 text inside a word
  ])
    assert.doesNotMatch(good, FORBIDDEN, good);
});

test("legal text v1.0 is the only exception, by entry and by path", () => {
  const key = [...LEGAL].find((s) => /FZ-LLC/.test(s) && !s.includes('"'));
  assert.ok(key, "legal text v1.0 still names the former company (until v1.0.1)");
  const entry = `  ${JSON.stringify(key)}:\n    "translated ${COMPANY_NAME.replace("LLC", "FZ-LLC")}",`;
  assert.deepEqual(violations(entry, LEGAL), []);
  assert.deepEqual(
    violations(`  "Academorix is a brand of Figentra Technologies FZ-LLC.": "x",`, LEGAL),
    [1],
  );
  for (const [path, reason] of Object.entries(ALLOWLIST)) assert.ok(reason.length > 10, path);
  assert.equal(isAllowlisted("docs/legal/v1.0/CHANGES.md"), true);
  assert.equal(isAllowlisted("docs/legal/company-facts.md"), false);
  assert.equal(isAllowlisted("docs/legal/pilot-agreement.md"), false);
});

test(`the repository names the company only as ${COMPANY_NAME}`, () => {
  const files = scopeFiles().filter((f) => TEXT.test(f.split("/").pop()) && !isAllowlisted(f));
  assert.ok(files.length > 1000, `read ${files.length} files`);
  const found = files.flatMap((f) => {
    const p = resolve(ROOT, f);
    if (!existsSync(p)) return [];
    return violations(readFileSync(p, "utf8"), LEGAL).map((n) => `${f}:${n}`);
  });
  assert.deepEqual(found, []);
});

test(`the change set names the company only as ${COMPANY_NAME}`, (t) => {
  if (!existsSync(CHANGE_SET)) return t.skip("not written (run the Studio seed)");
  const text = readFileSync(CHANGE_SET, "utf8");
  assert.ok(text.includes(COMPANY_NAME));
  const found = text
    .split("\n")
    .filter(Boolean)
    .flatMap((line) => {
      const doc = JSON.parse(line);
      return documentViolations(doc, LEGAL).map((s) => `${doc._id}: ${s.slice(0, 80)}`);
    });
  assert.deepEqual(found, []);
});
