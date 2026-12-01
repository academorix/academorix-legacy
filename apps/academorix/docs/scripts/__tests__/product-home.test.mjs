// `pnpm --filter @academorix/docs test`: a product tab's own page (Help canvas v3, HelpProductLanding
// board; ACA-2681) states only what its articles' frontmatter and flags.ts say.
//   - the newest `updated` day, the apps in the frontmatter's order and the article count
//   - a section card counts its pages and is "Off until your academy asks" only when every page is
//   - "Not in this tab?" names the next tabs with pages (Academorix → App, Pay), never Start here
//   - every product folder's tab page has a section card per section folder, in the real content
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { neighbourTabs, productLanding } from "../../src/functions/product-home.ts";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const content = join(app, "src", "content", "docs");
const facts = JSON.parse(
  readFileSync(join(app, "src", "functions", "product-facts.generated.json"), "utf8"),
);
const modules = Object.entries(facts.modules);
const offModule = modules.find(([, m]) => m.pilot === false)?.[0];
const onModule = modules.find(([, m]) => m.pilot === true)?.[0];

const page = (slugs, over = {}) => ({
  slugs,
  product: slugs[0],
  status: "none",
  appliesTo: ["console"],
  updated: "2026-11-01",
  ...over,
});

test("the tab's page reads its updated day, apps and count from the articles", () => {
  const landing = productLanding("academorix", [
    page(["academorix", "people", "add"], { updated: "2026-11-20", appliesTo: ["app"] }),
    page(["academorix", "people", "edit"], { updated: "2026-11-27" }),
    page(["academorix", "reports", "export"], { appliesTo: ["desktop", "console"] }),
    page(["pay", "invoices", "send"], { updated: "2026-12-30", appliesTo: ["site"] }),
  ]);
  assert.equal(landing.pages, 3, "another product's article is not counted");
  assert.equal(landing.updated, "2026-11-27", "the newest of its own articles");
  assert.deepEqual(
    landing.surfaces,
    ["console", "app", "desktop"],
    "frontmatter order, no repeats",
  );
  assert.deepEqual(
    landing.sections.map((s) => [s.slug, s.pages]),
    [
      ["people", 2],
      ["reports", 1],
    ],
  );
  assert.equal(productLanding("shop", []).updated, null, "no articles, no Updated badge");
});

test("a section is off until the academy asks only when every page in it is", () => {
  assert.ok(offModule, "flags.ts has a module off by default in production");
  assert.ok(onModule, "flags.ts has a module on for the pilot");
  const landing = productLanding("academorix", [
    page(["academorix", "marketing", "a"], { status: offModule }),
    page(["academorix", "marketing", "b"], { status: offModule }),
    page(["academorix", "enrolment", "a"], { status: offModule }),
    page(["academorix", "enrolment", "b"], { status: onModule }),
    page(["academorix", "people", "a"], { status: "none" }),
  ]);
  const off = Object.fromEntries(landing.sections.map((s) => [s.slug, s.offByDefault]));
  assert.deepEqual(off, { marketing: true, enrolment: false, people: false });
  // A Beta product's page is Beta whatever its module says: no "off" chip on its sections.
  const beta = productLanding("studio", [page(["studio", "boards", "a"], { status: offModule })]);
  assert.equal(beta.sections[0]?.offByDefault, false);
});

test("Not in this tab? names the next tabs that have pages, never Start here", () => {
  const all = ["start", "academorix", "app", "pay", "shop", "studio", "desk", "care"];
  assert.deepEqual(neighbourTabs("academorix", all), ["app", "pay"], "as the board shows");
  // Sites has no pages yet, so Shop points past it.
  assert.deepEqual(neighbourTabs("shop", all), ["studio", "desk"]);
  // The last More product comes round to the tab row, skipping Start here.
  assert.deepEqual(neighbourTabs("care", ["start", "academorix", "care"]), ["academorix"]);
  assert.ok(!neighbourTabs("pay", all).includes("pay"));
  assert.ok(!neighbourTabs("app", all, 20).includes("start"));
});

test("every product tab in the content gets a card per section folder", () => {
  const dirs = (dir) => readdirSync(dir).filter((n) => statSync(join(dir, n)).isDirectory());
  for (const product of dirs(content).filter((p) => p !== "developers")) {
    const pages = dirs(join(content, product)).flatMap((section) =>
      readdirSync(join(content, product, section))
        .filter((f) => /^[a-z-]+\.mdx$/.test(f))
        .map((f) => page([product, section, f.replace(/\.mdx$/, "")])),
    );
    const landing = productLanding(product, pages);
    assert.ok(landing.pages > 0, `${product} has articles`);
    assert.deepEqual(
      landing.sections.map((s) => s.slug).sort(),
      dirs(join(content, product))
        .filter((s) => pages.some((p) => p.slugs[1] === s))
        .sort(),
      `${product}: one card per section`,
    );
  }
});
