// `pnpm --filter @academorix/docs test`: a restructure never changes what is public (Window B, ACA-2841).
//   - public-pages.baseline.txt lists everything the Help Centre served before the docs move: every article and its
//     translations (content/), every route (app/) and every public file (public/), taken from the tree of that commit;
//     none of them may be missing now (a new page may be added, a page may never be lost); an article
//     the URL move relocated (src/functions/url-map.mjs, ACA-2682) counts at its new address, where
//     scripts/__tests__/redirects.test.mjs keeps its old address working
//   - the map of the docs move (.generated/structure/docs.json) sends no document into a public folder, and every file
//     it keeps from the deleted plans goes to the internal collection, as do the architecture decision records
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { MOVED_ARTICLES, MOVED_SECTIONS } from "../src/functions/url-map.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = resolve(here, "..");
const repo = resolve(app, "../../..");
const baseline = readFileSync(join(here, "public-pages.baseline.txt"), "utf8")
  .split("\n")
  .filter(Boolean);
const plan = JSON.parse(readFileSync(join(repo, ".generated/structure/docs.json"), "utf8"));

test("the baseline holds the Help Centre's articles, routes and public files", () => {
  assert.ok(baseline.filter((f) => /^src\/content\/docs\/.+\.mdx$/.test(f)).length >= 100);
  assert.ok(baseline.includes("src/content/docs/index.mdx"));
  assert.ok(baseline.includes("src/app/[lang]/[[...slug]]/page.tsx"));
  assert.ok(baseline.includes("public/favicon.ico"));
  assert.deepEqual(
    baseline,
    [...baseline].sort((a, b) => (a < b ? -1 : 1)),
  );
  assert.ok(baseline.every((f) => /^(src\/content|src\/app|public)\//.test(f)));
});

/**
 * Whether a baseline file is still there: at its own path, or at the path the URL move gave its
 * article (`/getting-started/owners` → `/start/choose-your-role/owner`) or its section's folder
 * (`/academy-setup` → `/academorix/set-up`), in the same language file.
 */
function stillPublic(f) {
  if (existsSync(join(app, f))) return true;
  const m = /^src\/content\/docs\/(.+?)((?:\.(?:ar|ru))?\.(?:mdx|json))$/.exec(f);
  if (!m) return false;
  const [, path, tail] = m;
  const to = path.endsWith("/meta")
    ? MOVED_SECTIONS[`/${path.slice(0, -"/meta".length)}`]
    : MOVED_ARTICLES[`/${path}`];
  if (to === undefined) return false;
  const moved = path.endsWith("/meta") ? `${to}/meta` : to;
  return existsSync(join(app, "src/content/docs", `${moved}${tail}`));
}

test("no page, route or public file that is public today is lost", () => {
  const lost = baseline.filter((f) => !stillPublic(f));
  assert.deepEqual(lost, []);
});

test("the docs map puts no document into a public folder", () => {
  const publicHomes = [
    "apps/academorix/docs/src/content/",
    "apps/academorix/docs/src/app/",
    "apps/academorix/docs/public/",
  ];
  for (const [from, e] of Object.entries(plan.files)) {
    if (!e.to) continue;
    assert.ok(
      !publicHomes.some((p) => e.to.startsWith(p)),
      `${from} moves to a public folder: ${e.to}`,
    );
    assert.ok(
      e.to.startsWith(`${plan.internalRoot}/`),
      `${from} leaves the internal collection: ${e.to}`,
    );
  }
});

test("the child-safety FAQ and the guides, which are not public today, stay internal", () => {
  assert.equal(
    plan.files["docs/product/sales/child-safety-faq.md"].to,
    `${plan.internalRoot}/product/sales/child-safety-faq.md`,
  );
  for (const f of Object.keys(plan.files).filter((x) => x.startsWith("docs/guides/")))
    assert.ok(plan.files[f].to.startsWith(`${plan.internalRoot}/guides/`), f);
  assert.ok(
    !baseline.some((f) => /child-safety-faq/.test(f)),
    "the FAQ was never a Help Centre file",
  );
});

test("the architecture decision records move into the internal collection: nothing stays at the root", () => {
  const adrs = Object.keys(plan.files).filter((f) => f.startsWith("docs/adr/"));
  assert.ok(adrs.length >= 70);
  for (const f of adrs)
    assert.equal(plan.files[f].to, `${plan.internalRoot}/adr/${f.slice("docs/adr/".length)}`, f);
  assert.equal(plan.stays, undefined);
});
