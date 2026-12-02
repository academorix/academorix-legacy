// `pnpm --filter @academorix/docs test`: docs:check, the nightly Help Centre drift report
// (ACA-2686; apps/academorix/docs/src/internal/standards/docs.md, "Keeping pages true").
//   - each kind of drift is found on the page that has it: a gone source, module, permission, label,
//     app place, shot route, in-app heading or help route (broken), and moved code or a badge or
//     "Needs:" that would read differently (review)
//   - the site-wide checks: a stale guide manifest, undefined anchors, stale facts, unmapped help ids
//   - one entry per drifted page, and one ledger "new issue" line per entry, deduped by its drift-key
//   - the script runs on today's tree, appends to the ledger it is given and never twice
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  driftKey,
  findDrift,
  headingSlugs,
  ledgerLine,
  newLedgerLines,
  routeMatches,
} from "../../src/functions/drift.ts";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const root = resolve(app, "../../..");

/** A page source with the frontmatter fields drift reads. */
function page(
  { updated = "2026-11-20", sources = [], status = "none", permission = "none" },
  body,
) {
  const list = sources.length ? `\n${sources.map((s) => `  - "${s}"`).join("\n")}` : " []";
  return `---\ntitle: T\nupdated: ${updated}\nsources:${list}\nstatus: ${status}\npermission: ${permission}\n---\n\n${body}\n`;
}

const facts = {
  modules: { athletes: { label: "Athletes", pilot: true }, shop: { label: "Shop", pilot: false } },
  permissions: {
    "athletes.edit": { label: "Edit athletes", group: "People", restricted: false },
    "invoices.view": { label: "View invoices", group: "Money", restricted: false },
  },
};

/** Inputs where nothing drifts; each test changes one thing. */
function inputs(over = {}) {
  return {
    pages: [],
    live: facts,
    generated: facts,
    labels: {
      en: new Set(["Athletes", "Import CSV", "Settings", "Security"]),
      ar: new Set(["الرياضيون"]),
      ru: new Set(),
    },
    labelKeys: new Map([
      ["Athletes", ["nav.athletes"]],
      ["Import CSV", ["athletes.import"]],
      ["Settings", ["nav.settings"]],
      ["Security", ["settings.security"]],
    ]),
    manifest: {
      "athletes.import": {
        route: "/people/athletes",
        label: "athletes.import",
        permission: "athletes.edit",
        write: true,
        apps: ["console"],
      },
      "nav.athletes": {
        route: "/people/athletes",
        label: "nav.athletes",
        write: false,
        apps: ["console"],
      },
    },
    anchorLabelKeys: new Set(["athletes.import", "nav.athletes", "settings.security"]),
    guides: { current: true, undefinedAnchors: [] },
    consoleRoutes: ["people", "athletes", ":id", "academy/seasons", "settings/*"],
    articleIds: {},
    helpRoutes: {},
    shots: { "console-athletes": { app: "console", path: "/people/athletes" } },
    sourceDays: new Map(),
    factsCurrent: true,
    labelDebt: new Map(),
    ...over,
  };
}

const kinds = (entry) => entry.findings.map((f) => `${f.severity}:${f.kind}`);

test("a page that matches the code has no entry", () => {
  const src = page(
    { sources: ["a.ts"], status: "athletes", permission: "athletes.edit" },
    'Open **Athletes**, then **Import CSV**.\n\n<Screenshot id="console-athletes" />',
  );
  const entries = findDrift(
    inputs({
      pages: [{ page: "academorix/people/athletes", lang: "en", source: src }],
      sourceDays: new Map([["a.ts", "2026-11-19"]]),
    }),
  );
  assert.deepEqual(entries, []);
});

test("sources: a gone file is broken, a file changed after `updated` is to review", () => {
  const src = page({ sources: ["gone.ts", "moved.ts", "same.ts"] }, "Text.");
  const [entry] = findDrift(
    inputs({
      pages: [{ page: "p/s/a", lang: "en", source: src }],
      sourceDays: new Map([
        ["gone.ts", null],
        ["moved.ts", "2026-11-28"],
        ["same.ts", "2026-11-20"],
      ]),
    }),
  );
  assert.deepEqual(kinds(entry), ["broken:source-missing", "review:source-changed"]);
  assert.equal(entry.page, "p/s/a");
  assert.equal(entry.updated, "2026-11-20");
});

test("status and permission: gone from the code is broken, a changed badge or label is to review", () => {
  const gone = page({ status: "nope", permission: "nope.view" }, "Text.");
  const [a] = findDrift(inputs({ pages: [{ page: "p/s/a", lang: "en", source: gone }] }));
  assert.deepEqual(kinds(a), ["broken:status-gone", "broken:permission-gone"]);

  const moved = page({ status: "shop", permission: "invoices.view" }, "Text.");
  const live = {
    modules: { ...facts.modules, shop: { label: "Shop", pilot: true } },
    permissions: {
      ...facts.permissions,
      "invoices.view": { label: "See invoices", group: "Money", restricted: false },
    },
  };
  const [b] = findDrift(inputs({ live, pages: [{ page: "p/s/b", lang: "en", source: moved }] }));
  assert.deepEqual(kinds(b), ["review:status-badge", "review:permission-label"]);
  assert.match(b.findings[1].message, /"See invoices"/);
});

test("bold labels: missing from that language's catalogue, beyond the lint baseline's debt", () => {
  const en = page({}, "Choose **Athletes** and **Nope**.");
  const ar = page({}, "اختر **غير موجود**.");
  const pages = [
    { page: "p/s/a", lang: "en", source: en },
    { page: "p/s/a", lang: "ar", source: ar },
  ];
  const [entry] = findDrift(inputs({ pages }));
  assert.deepEqual(
    entry.findings.map((f) => f.subject),
    ["en:Nope", "ar:غير موجود"],
  );
  // The articles written before the style guide carry known debt (lib/style-lint.baseline.json).
  const debt = new Map([
    ["p/s/a.mdx", 1],
    ["p/s/a.ar.mdx", 1],
  ]);
  assert.deepEqual(findDrift(inputs({ pages, labelDebt: debt })), []);
});

test("a bold label naming an app place no screen carries any more is broken", () => {
  const src = page({}, "Open **Settings → Security**.");
  const [entry] = findDrift(inputs({ pages: [{ page: "p/s/a", lang: "en", source: src }] }));
  assert.deepEqual(kinds(entry), ["broken:anchor-gone"]);
  assert.match(entry.findings[0].message, /settings\.security/);
});

test("a page with no permission that sends the reader to a gated place is to review", () => {
  const src = page({ permission: "none" }, "Choose **Import CSV**.");
  const [entry] = findDrift(inputs({ pages: [{ page: "p/s/a", lang: "en", source: src }] }));
  assert.deepEqual(kinds(entry), ["review:anchor-permission"]);
});

test("shots: missing from the catalogue, or capturing an address no console route serves", () => {
  const src = page({}, '<Screenshot id="nope" />\n\n<Screenshot id="console-old" />');
  const shots = {
    "console-athletes": { app: "console", path: "/people/athletes" },
    "console-old": { app: "console", path: "/old/place" },
  };
  const [entry] = findDrift(inputs({ shots, pages: [{ page: "p/s/a", lang: "en", source: src }] }));
  assert.deepEqual(kinds(entry), ["broken:shot-missing", "broken:shot-route"]);
});

test("in-app help: a heading that is gone, a route that is gone, ids and targets site-wide", () => {
  const src = page({}, "## Add athletes\n\nText.");
  const entries = findDrift(
    inputs({
      pages: [{ page: "academorix/people/athletes", lang: "en", source: src }],
      articleIds: {
        "add-athletes": "/academorix/people/athletes#add-athletes",
        "athlete-status": "/academorix/people/athletes#suspend",
        lost: "/no/such/page",
      },
      helpRoutes: {
        "/people/athletes": ["add-athletes"],
        "/old/route": ["athlete-status"],
        "/": ["unmapped"],
      },
    }),
  );
  assert.deepEqual(
    entries.map((e) => e.page),
    ["academorix/people/athletes", "site"],
  );
  assert.deepEqual(kinds(entries[0]), ["broken:help-heading", "broken:help-route"]);
  assert.deepEqual(kinds(entries[1]), ["broken:help-unmapped", "broken:help-target"]);
});

test("site-wide: a stale manifest, undefined anchors and stale facts", () => {
  const [site] = findDrift(
    inputs({ guides: { current: false, undefinedAnchors: ["x.y"] }, factsCurrent: false }),
  );
  assert.equal(site.page, "site");
  assert.deepEqual(kinds(site), [
    "broken:guides-stale",
    "broken:anchor-undefined",
    "review:facts-stale",
  ]);
});

test("routes and headings as the router and Fumadocs see them", () => {
  const routes = ["people", "athletes", ":id", "academy/seasons", "settings/*"];
  assert.ok(routeMatches("/people/athletes", routes), "nested routes join their parents");
  assert.ok(routeMatches("/people/athletes/ath_1?tab=x", routes), ":id matches one segment");
  assert.ok(routeMatches("/settings/a/b/c", routes), "* matches the rest");
  assert.ok(!routeMatches("/old/place", routes), "a parameter never starts an address");
  assert.ok(!routeMatches("/people/a/b", routes), "nor follows another parameter");
  assert.ok(!routeMatches("/academy", routes), "a part of an address is not served");
  assert.ok(routeMatches("/academy", routes, { prefix: true }), "but begins one (help routes)");
  assert.ok(!routeMatches("/old", routes, { prefix: true }));
  assert.deepEqual(headingSlugs("## Suspend, reactivate or archive\n### Who's it for?"), [
    "suspend-reactivate-or-archive",
    "whos-it-for",
  ]);
});

test("one key per page and worst severity: a second finding adds no second issue", () => {
  const review = [{ severity: "review", kind: "source-changed", subject: "a.ts", message: "" }];
  const more = [
    ...review,
    { severity: "review", kind: "source-changed", subject: "b.ts", message: "" },
  ];
  const broken = [
    ...review,
    { severity: "broken", kind: "source-missing", subject: "c.ts", message: "" },
  ];
  assert.equal(driftKey("p", "2026-11-20", review), driftKey("p", "2026-11-20", more));
  assert.notEqual(driftKey("p", "2026-11-20", review), driftKey("p", "2026-11-20", broken));
  assert.notEqual(driftKey("p", "2026-11-20", review), driftKey("p", "2026-11-28", review));
});

test("ledger lines: one new issue per entry, broken only unless review is asked, never twice", () => {
  const entry = (name, severity) => {
    const findings = [{ severity, kind: "k", subject: name, message: `${name} drifted` }];
    return {
      page: name,
      updated: "2026-11-20",
      findings,
      key: driftKey(name, "2026-11-20", findings),
    };
  };
  const entries = [entry("a/b/c", "broken"), entry("a/b/d", "review")];
  const run = { day: "2026-11-29", sha: "abc1234567", review: false };
  const lines = newLedgerLines(entries, "", run);
  assert.equal(lines.length, 1);
  assert.equal(lines[0]["id-hint"], "new issue: Help Centre drift: a/b/c");
  assert.equal(lines[0].team, "ACA");
  assert.match(
    lines[0].comment,
    /^docs:check 2026-11-29 at abc1234567: apps\/academorix\/docs\/src\/content\/docs\/a\/b\/c\.mdx/,
  );
  assert.match(lines[0].comment, /1 broken and 0 to review/);
  assert.match(lines[0].comment, /drift-key: [0-9a-f]{16}$/);
  assert.equal(newLedgerLines(entries, "", { ...run, review: true }).length, 2);
  const ledger = `${JSON.stringify(lines[0])}\n`;
  assert.deepEqual(newLedgerLines(entries, ledger, run), [], "already in the ledger");
  assert.match(ledgerLine({ ...entries[0], page: "site" }, run).comment, /site-wide checks/);
});

test("the script reports today's tree, appends new-issue lines once and never fails without --strict", () => {
  const dir = mkdtempSync(join(tmpdir(), "docs-check-"));
  const ledger = join(dir, "ledger.jsonl");
  writeFileSync(ledger, '{"id":"ACA-1","state":"Done"}');
  const run = () =>
    spawnSync(
      process.execPath,
      [
        "--no-warnings",
        "--experimental-transform-types",
        "--import",
        join(
          root,
          "packages",
          "academorix",
          "cli",
          "src",
          "core",
          "scripts",
          "structure",
          "ts-resolve.script.mjs",
        ),
        join(app, "scripts", "docs-check.mjs"),
        "--review",
      ],
      { cwd: app, encoding: "utf8", env: { ...process.env, DOCS_CHECK_LEDGER: ledger } },
    );
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /docs:check: \d+ pages, \d+ drifted/);
  const lines = readFileSync(ledger, "utf8").split("\n").filter(Boolean);
  assert.equal(JSON.parse(lines[0]).id, "ACA-1", "the ledger's last line kept, a newline added");
  for (const line of lines.slice(1)) {
    const parsed = JSON.parse(line);
    assert.match(parsed["id-hint"], /^new issue: Help Centre drift: /);
    assert.match(parsed.comment, /drift-key: [0-9a-f]{16}$/);
  }
  const second = run();
  assert.equal(second.status, 0, second.stderr);
  assert.match(second.stdout, /0 new-issue line\(s\) appended/);
  assert.equal(readFileSync(ledger, "utf8").split("\n").filter(Boolean).length, lines.length);
});
