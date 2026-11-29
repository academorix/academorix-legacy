// `pnpm --filter @academorix/docs test`: frontmatter v2 (ACA-2683; docs/standards/docs-frontmatter.md).
//   - every article, in every language, carries every v2 field with a valid value
//   - a page that misses a field fails, naming the field (the same check `next build` runs)
//   - the production build refuses a new or changed Care or money page with `review: pending`, and
//     only those; a staging build publishes it (with the review-pending banner)
//   - an excused page passes while its last commit day is on or before its excusedOn; an edit after
//     it, an uncommitted edit, a rename or a move fails (CTO ruling (c), lib/publish-gate.ts)
//   - every excused entry is one git proves was live on the production ref before 29 Nov
//   - a Coming product holds no how-to page
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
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
import {
  blocksProduction,
  EXCUSED,
  gateIssues,
  LIVE_BEFORE,
  PRODUCTION_REF,
} from "../lib/publish-gate.ts";
import { lastCommitDay, provesLive, standingExcuses } from "../lib/publish-git.mjs";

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

test("the production build refuses a new or changed Care or money page with review: pending, and only those", () => {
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
  const run = (env) =>
    spawnSync(process.execPath, [join(app, "scripts", "check-publish.mjs"), tree], {
      encoding: "utf8",
      env: { ...process.env, NEXT_PUBLIC_APP_ENV: env },
    });
  const pagePath = join(tree, "care", "overview", "who-can-see-what.mdx");
  // A new Care page (on no excused list) that is still pending.
  writeFileSync(pagePath, page("pending"));
  const refused = run("production");
  assert.equal(refused.status, 1, refused.stdout);
  assert.match(refused.stderr, /care page with review: pending, new or changed/);
  // Staging and preview builds publish it; the page shows the review-pending banner there.
  const staged = run("staging");
  assert.equal(staged.status, 0, staged.stderr);
  assert.match(staged.stdout, /1 waiting for review show the review-pending banner/);
  assert.equal(run("").status, 0, "a local build is a preview");
  writeFileSync(pagePath, page("done"));
  const published = run("production");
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

/** A throwaway git repository laid out like this one; `commit` dates the commit as `day`. */
function fixtureRepo() {
  const root = mkdtempSync(join(tmpdir(), "help-excused-"));
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: "Fixture",
    GIT_AUTHOR_EMAIL: "fixture@example.invalid",
    GIT_COMMITTER_NAME: "Fixture",
    GIT_COMMITTER_EMAIL: "fixture@example.invalid",
  };
  const git = (args, day) => {
    const when = day
      ? { GIT_AUTHOR_DATE: `${day}T12:00:00Z`, GIT_COMMITTER_DATE: `${day}T12:00:00Z` }
      : {};
    const r = spawnSync("git", args, { cwd: root, encoding: "utf8", env: { ...env, ...when } });
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  git(["init", "-q", "-b", "main"]);
  const docs = join(root, "apps", "docs", "content", "docs");
  const write = (rel, text) => {
    mkdirSync(dirname(join(docs, rel)), { recursive: true });
    writeFileSync(join(docs, rel), text);
  };
  const commit = (message, day) => {
    git(["add", "-A"]);
    git(["commit", "-q", "--no-gpg-sign", "-m", message], day);
  };
  return { root, content: docs, git, write, commit };
}

const pendingCare = { product: "care", review: "pending" };

test("an excused page passes while untouched since excusedOn; an edit, a rename or a move drops it", () => {
  const repo = fixtureRepo();
  const rel = "care/overview/who-can-see-what.mdx";
  const list = [{ path: rel, excusedOn: "2026-11-28", reason: "fixture" }];
  repo.write(rel, "Live text.\n");
  repo.commit("live page", "2026-11-20");
  const abs = join(repo.content, rel);

  // Untouched since excusedOn: the excuse stands, in the gate and for the banner.
  assert.equal(lastCommitDay(abs), "2026-11-20");
  assert.deepEqual(gateIssues(pendingCare, rel, lastCommitDay(abs), list), []);
  assert.deepEqual(standingExcuses(repo.content, list), [rel]);
  assert.equal(blocksProduction(pendingCare, rel, standingExcuses(repo.content, list)), false);
  // A commit on excusedOn itself still stands; the page's own `updated` field is never read.
  repo.write(rel, "---\nupdated: 2026-11-01\n---\nLive text, fixed on the day.\n");
  repo.commit("same day", "2026-11-28");
  assert.deepEqual(gateIssues(pendingCare, rel, lastCommitDay(abs), list), []);

  // An edit not committed yet counts as a change.
  repo.write(rel, "Live text, edited.\n");
  assert.equal(lastCommitDay(abs), undefined);
  assert.equal(gateIssues(pendingCare, rel, lastCommitDay(abs), list).length, 1);

  // Edited after excusedOn: refused, even when the page claims an older `updated` day.
  repo.write(rel, "---\nupdated: 2026-11-01\n---\nLive text, edited.\n");
  repo.commit("edit", "2026-11-30");
  assert.equal(lastCommitDay(abs), "2026-11-30");
  const edited = gateIssues(pendingCare, rel, lastCommitDay(abs), list);
  assert.equal(edited.length, 1);
  assert.match(edited[0], /no longer stands/);
  assert.deepEqual(standingExcuses(repo.content, list), []);
  assert.equal(blocksProduction(pendingCare, rel, standingExcuses(repo.content, list)), true);
  // Reviewed: it goes, excuse or not.
  assert.deepEqual(gateIssues({ product: "care", review: "done" }, rel, "2026-11-30", list), []);
});

test("a renamed or moved excused page is refused, even with an early commit date", () => {
  for (const to of ["care/overview/who-sees-what.mdx", "care/consents/who-can-see-what.mdx"]) {
    const repo = fixtureRepo();
    const rel = "care/overview/who-can-see-what.mdx";
    const list = [{ path: rel, excusedOn: "2026-11-28", reason: "fixture" }];
    repo.write(rel, "Live text.\n");
    repo.commit("live page", "2026-11-20");
    mkdirSync(dirname(join(repo.content, to)), { recursive: true });
    repo.git(["mv", join(repo.content, rel), join(repo.content, to)]);
    repo.commit("move", "2026-11-21");
    assert.equal(existsSync(join(repo.content, rel)), false);
    const moved = join(repo.content, to);
    assert.equal(
      gateIssues(pendingCare, to, lastCommitDay(moved), list).length,
      1,
      `${to} refused`,
    );
    assert.deepEqual(standingExcuses(repo.content, list), [], "the old path excuses nothing");
  }
});

test("git proves a page live only from the production ref before the ruling", () => {
  const repo = fixtureRepo();
  const live = "pay/invoices/invoices.mdx";
  const late = "pay/refunds/refunds.mdx";
  const branchOnly = "shop/orders/orders-discounts-and-returns.mdx";
  const opts = { cwd: repo.root, ref: "main", liveBefore: "2026-11-29" };
  repo.write(live, "Live.\n");
  repo.commit("live", "2026-11-20");
  repo.git(["checkout", "-q", "-b", "feature"]);
  repo.write(branchOnly, "Never deployed.\n");
  repo.commit("feature page", "2026-11-22");
  repo.git(["checkout", "-q", "main"]);
  repo.write(late, "Written on the ruling's day.\n");
  repo.commit("late", "2026-11-29");
  assert.equal(provesLive(live, opts), true, "on main before the ruling");
  assert.equal(provesLive(late, opts), false, "landed on the ruling's day");
  assert.equal(provesLive(branchOnly, opts), false, "never on the production ref");
  assert.equal(
    provesLive(live, { ...opts, ref: "production" }),
    false,
    "a missing ref proves nothing",
  );
  assert.equal(provesLive(live, { ...opts, liveBefore: "2026-11-01" }), false, "not there yet");
});

test("every excused entry is one git proves was live in production before the ruling", () => {
  assert.equal(PRODUCTION_REF, "main", "frontends.yml deploys production from main only");
  assert.equal(LIVE_BEFORE, "2026-11-29", "the ruling's day");
  for (const entry of EXCUSED) {
    assert.ok(entry.excusedOn < LIVE_BEFORE, `${entry.path}: excusedOn before the ruling`);
    assert.ok(entry.reason.trim().length > 0, `${entry.path}: a reason`);
    assert.ok(
      provesLive(entry.path, { cwd: app, ref: PRODUCTION_REF, liveBefore: LIVE_BEFORE }),
      `${entry.path}: git cannot prove it was live on ${PRODUCTION_REF} before ${LIVE_BEFORE}`,
    );
  }
  // The pages pending on 29 Nov were never live: none of them is excused (CTO ruling 1).
  for (const f of articles) {
    const fm = parseFrontmatter(readFileSync(join(content, f), "utf8"));
    if (fm.review === "pending" && ["care", "pay", "shop"].includes(fm.product)) {
      const key = f.replaceAll("\\", "/");
      assert.ok(
        !EXCUSED.some((e) => e.path === key) ||
          provesLive(key, { cwd: app, ref: PRODUCTION_REF, liveBefore: LIVE_BEFORE }),
        `${key} is excused without proof`,
      );
    }
  }
  const json = JSON.parse(readFileSync(join(app, "lib", "publish-excused.json"), "utf8"));
  for (const entry of json.pages) {
    assert.deepEqual(Object.keys(entry).sort(), ["excusedOn", "path", "reason"], "no content hash");
  }
});
