// `pnpm --filter @academorix/docs test`: frontmatter v2 (ACA-2683; docs/standards/docs-frontmatter.md).
//   - every article, in every language, carries every v2 field with a valid value
//   - a page that misses a field fails, naming the field (the same check `next build` runs)
//   - the publish build refuses a Care or money page with `review: pending`, and only those
//   - a Coming product holds no how-to page
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { checkFrontmatter, FIELDS, parseFrontmatter, publishIssues } from "../lib/frontmatter.ts";
import { PRODUCT_STAGES } from "../lib/products.ts";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const content = join(app, "content", "docs");

/** Every file under `dir`, relative to it. */
function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path).map((f) => join(name, f)) : [name];
  });
}

const articles = files(content).filter((f) => f.endsWith(".mdx"));

/** A complete, valid frontmatter for a page at content/docs/<product>/<section>/<page>.mdx. */
const valid = (product = "academorix", section = "people") => ({
  title: "Add an athlete",
  description: "Add one athlete by hand.",
  product,
  section,
  status: "athletes",
  appliesTo: ["console"],
  updated: "2026-11-29",
  sources: ["apps/docs/lib/frontmatter.ts"],
  permission: "athletes.create",
  shots: [],
  review: "pending",
  assistant: true,
});

/** The context of a page in the real content tree (so `sources` resolve against the repository). */
const at = (page, source = "") => ({ path: join(content, `${page}.mdx`), source });

test("every article carries frontmatter v2, in every language", () => {
  assert.ok(articles.length > 100, `only ${articles.length} files`);
  for (const f of articles) {
    const path = join(content, f);
    const source = readFileSync(path, "utf8");
    const result = checkFrontmatter(parseFrontmatter(source), { path, source });
    assert.equal(
      result.issues,
      undefined,
      `${f}: ${(result.issues ?? []).map((i) => i.message).join("; ")}`,
    );
  }
});

test("a page that misses any v2 field fails, naming the field", () => {
  assert.equal(checkFrontmatter(valid(), at("academorix/people/x")).issues, undefined);
  for (const field of FIELDS) {
    const data = valid();
    delete data[field];
    const { issues } = checkFrontmatter(data, at("academorix/people/x"));
    assert.ok(issues, `no issue without ${field}`);
    assert.ok(
      issues.some((i) => i.path?.[0] === field && i.message.includes(`missing "${field}"`)),
      `the issue names ${field}`,
    );
  }
});

test("values are checked against the code, the catalogue and the page's place", () => {
  const bad = (patch, page = "academorix/people/x", source = "") =>
    (checkFrontmatter({ ...valid(), ...patch }, at(page, source)).issues ?? []).map(
      (i) => i.path?.[0],
    );
  assert.deepEqual(bad({ product: "pay" }), ["product"], "product is the page's folder");
  assert.deepEqual(bad({ section: "families" }), ["section"], "section is the page's folder");
  assert.deepEqual(bad({ status: "notAModule" }), ["status"], "status is a flags.ts module");
  assert.deepEqual(bad({ permission: "athletes.fly" }), ["permission"], "permission is an iam key");
  assert.deepEqual(bad({ appliesTo: [] }), ["appliesTo"]);
  assert.deepEqual(bad({ appliesTo: ["fax"] }), ["appliesTo"]);
  assert.deepEqual(bad({ updated: "2026-02-30" }), ["updated"], "a real day");
  assert.deepEqual(bad({ sources: ["apps/docs/no-such-file.ts"] }), ["sources"]);
  assert.deepEqual(bad({ sources: ["../outside.ts"] }), ["sources"]);
  assert.deepEqual(bad({ shots: ["no-such-shot"] }), ["shots"], "shots are catalogue ids");
  assert.deepEqual(
    bad({}, "academorix/people/x", '<Screenshot id="console-structure" />'),
    ["shots"],
    "a shot on the page is listed",
  );
  assert.deepEqual(bad({ review: "maybe" }), ["review"]);
  assert.deepEqual(bad({ assistant: "no" }), ["assistant"]);
  assert.deepEqual(bad({ status: "none", permission: "none" }), [], "none is allowed for both");
});

test("the publish build refuses a Care or money page with review: pending, and only those", () => {
  for (const product of ["care", "pay", "shop"]) {
    const fm = { ...valid(product, "overview"), review: "pending" };
    assert.equal(publishIssues(fm).length, 1, `${product} pending is refused`);
    assert.deepEqual(publishIssues({ ...fm, review: "done" }), [], `${product} done publishes`);
  }
  assert.deepEqual(publishIssues(valid("academorix")), [], "other products publish while pending");

  // The gate as `build:cf` runs it, on a fixture tree laid out like the repository.
  const fixture = mkdtempSync(join(tmpdir(), "help-publish-"));
  const tree = join(fixture, "apps", "docs", "content", "docs");
  mkdirSync(join(tree, "care", "overview"), { recursive: true });
  mkdirSync(join(fixture, "apps", "docs", "lib"), { recursive: true });
  writeFileSync(join(fixture, "apps", "docs", "lib", "frontmatter.ts"), "");
  const page = (review) =>
    [
      "---",
      "title: Who can see what",
      "description: Who sees medical information.",
      "product: care",
      "section: overview",
      "status: none",
      "appliesTo: [console, app]",
      "updated: 2026-11-29",
      'sources: ["apps/docs/lib/frontmatter.ts"]',
      "permission: none",
      "shots: []",
      `review: ${review}`,
      "assistant: false",
      "---",
      "",
      "Body.",
      "",
    ].join("\n");
  const run = () =>
    spawnSync(process.execPath, [join(app, "scripts", "check-publish.mjs"), tree], {
      encoding: "utf8",
    });
  writeFileSync(join(tree, "care", "overview", "who-can-see-what.mdx"), page("pending"));
  const refused = run();
  assert.equal(refused.status, 1, refused.stdout);
  assert.match(refused.stderr, /care page with review: pending/);
  writeFileSync(join(tree, "care", "overview", "who-can-see-what.mdx"), page("done"));
  const published = run();
  assert.equal(published.status, 0, published.stderr);

  const pkg = JSON.parse(readFileSync(join(app, "package.json"), "utf8"));
  assert.match(pkg.scripts["build:cf"], /^node scripts\/check-publish\.mjs && /, "build:cf gates");
});

test("a Coming product holds no how-to page", () => {
  const coming = Object.entries(PRODUCT_STAGES)
    .filter(([, stage]) => stage === "coming")
    .map(([p]) => p);
  assert.ok(coming.length > 0);
  for (const product of coming) {
    const howTo = checkFrontmatter(
      { ...valid(product, "api-keys"), status: "none" },
      at(`${product}/api-keys/create-a-key`),
    );
    assert.ok(
      howTo.issues?.some((i) => /is Coming/.test(i.message)),
      `${product} how-to refused`,
    );
    const overview = checkFrontmatter(
      { ...valid(product, "overview"), status: "none" },
      at(`${product}/overview/what-is-coming`),
    );
    assert.equal(overview.issues, undefined, `${product} overview allowed`);
  }
  for (const f of articles) {
    const fm = parseFrontmatter(readFileSync(join(content, f), "utf8"));
    if (PRODUCT_STAGES[fm.product] === "coming") assert.equal(fm.section, "overview", f);
  }
});
