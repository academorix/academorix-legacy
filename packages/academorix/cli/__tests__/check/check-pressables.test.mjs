#!/usr/bin/env node
/* Tests for check-pressables.mjs using node:test, temp dirs and a temp baseline. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "../../src/core/scripts/check/check-pressables.script.mjs");
const repo = resolve(here, "../../../../..");

function setup(files, baseline) {
  const dir = mkdtempSync(join(tmpdir(), "pressables-"));
  const src = join(dir, "src");
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(src, name)), { recursive: true });
    writeFileSync(join(src, name), body);
  }
  const baselinePath = join(dir, "baseline.json");
  const key = (name) => relative(repo, join(src, name));
  if (baseline) {
    const mapped = Object.fromEntries(
      Object.entries(baseline).map(([rule, sites]) => [
        rule,
        Object.fromEntries(Object.entries(sites).map(([n, c]) => [key(n), c])),
      ]),
    );
    writeFileSync(baselinePath, JSON.stringify(mapped));
  }
  return { src, baselinePath };
}

function run({ src, baselinePath }, ...extra) {
  const r = spawnSync(process.execPath, [script, src, ...extra], {
    encoding: "utf8",
    env: { ...process.env, PRESSABLES_BASELINE: baselinePath },
  });
  return { code: r.status, out: r.stderr + r.stdout };
}

test("passes when everything is a kit component", () => {
  const r = run(
    setup({ "a.tsx": "<Button onPress={go}>Go</Button>;\n<Link href='/x'>x</Link>;\n" }),
  );
  assert.equal(r.code, 0, r.out);
});

test("fails on a raw button, anchor, onClick, hand-made role and router link", () => {
  const r = run(
    setup({
      "a.tsx":
        '<button type="button">x</button>\n<a href="/x">x</a>\n<div onClick={f} />\n<div role="button" />\n<Link to="/x">x</Link>\n',
    }),
  );
  assert.equal(r.code, 1, r.out);
  for (const rule of ["button", "anchor", "on-click", "role", "router-link"])
    assert.match(r.out, new RegExp(`1 ${rule} site`));
});

test("does not mistake <article>, <abbr>, <Button> or HeroUI's Link href for a raw control", () => {
  const r = run(
    setup({ "a.tsx": "<article /><abbr /><Button onPress={f} /><Link href='/x' />\n<aside />\n" }),
  );
  assert.equal(r.code, 0, r.out);
});

test("ignores comments and tests", () => {
  const r = run(
    setup({
      "a.tsx": "// <button> and onClick={x}\n/* <a href='/'> */\nconst x = 1;\n",
      "a.test.tsx": "<button onClick={f} />\n",
      "test/b.tsx": "<button />\n",
    }),
  );
  assert.equal(r.code, 0, r.out);
});

test("baselined sites pass; growth fails; a shrunk file asks for a lower baseline", () => {
  const files = { "a.tsx": "<button />\n" };
  assert.equal(run(setup(files, { button: { "a.tsx": 1 } })).code, 0);
  assert.equal(
    run(setup({ "a.tsx": "<button />\n<button />\n" }, { button: { "a.tsx": 1 } })).code,
    1,
  );
  const shrunk = setup({ "a.tsx": "<Button />\n" }, { button: { "a.tsx": 2 } });
  const r = run(shrunk);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /lower the baseline/);
  assert.equal(run(shrunk, "--write").code, 0);
  const written = JSON.parse(readFileSync(shrunk.baselinePath, "utf8"));
  assert.deepEqual(written.button, {});
});

test("the repository's own baseline matches the tree", () => {
  const dirs = [
    "apps/academorix/console/src",
    "apps/academorix/ops/src",
    "apps/academorix/landing/src/app",
    "apps/academorix/landing/src/components",
    "apps/sites/renderer/src/app",
    "apps/sites/renderer/src/components",
  ].map((d) => join(repo, d));
  const r = spawnSync(process.execPath, [script, ...dirs], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr + r.stdout);
});

/** A temp repository root with the sites' folder, so the primitives' repo paths are real. */
function sitesRoot(files) {
  const root = mkdtempSync(join(tmpdir(), "pressables-sites-"));
  const site = join(root, "apps/sites/renderer/src/components/site");
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(site, name)), { recursive: true });
    writeFileSync(join(site, name), body);
  }
  const r = spawnSync(process.execPath, [script, join(root, "apps/sites/renderer/src/components")], {
    encoding: "utf8",
    env: {
      ...process.env,
      PRESSABLES_ROOT: root,
      PRESSABLES_BASELINE: join(root, "baseline.json"),
    },
  });
  return { code: r.status, out: r.stderr + r.stdout };
}

const RAW_LINK = '<a className="st-link" href="tel:+97100">Call</a>\n';

test("sites: a raw <a> in a site component fails; the same markup in a primitive file passes", () => {
  const inComponent = sitesRoot({ "sections/contact.tsx": RAW_LINK });
  assert.equal(inComponent.code, 1, inComponent.out);
  assert.match(
    inComponent.out,
    /apps\/sites\/sites\/src\/components\/site\/sections\/contact\.tsx: 1 anchor site/,
  );
  for (const primitive of ["nav-link.tsx", "ext.tsx"]) {
    const r = sitesRoot({ [primitive]: RAW_LINK });
    assert.equal(r.code, 0, r.out);
  }
});

test("sites: SiteButton's file holds the raw <button> and onClick; nowhere else does", () => {
  const button = '<button onClick={() => onPress?.()} type="button">{children}</button>\n';
  assert.equal(sitesRoot({ "site-button.tsx": button }).code, 0);
  const elsewhere = sitesRoot({ "theme-switch.tsx": button });
  assert.equal(elsewhere.code, 1, elsewhere.out);
  assert.match(elsewhere.out, /1 button site/);
  assert.match(elsewhere.out, /1 on-click site/);
});

test("sites: a primitive file is exempt only for its own element", () => {
  // A link primitive with a raw <button>, or the button primitive with a raw <a>, still fails.
  const linkWithButton = sitesRoot({ "ext.tsx": '<button type="button">x</button>\n' });
  assert.equal(linkWithButton.code, 1, linkWithButton.out);
  const buttonWithLink = sitesRoot({ "site-button.tsx": RAW_LINK });
  assert.equal(buttonWithLink.code, 1, buttonWithLink.out);
  // A file of the same name outside the sites' folder is not a primitive.
  const r = run(setup({ "nav-link.tsx": RAW_LINK }));
  assert.equal(r.code, 1, r.out);
});

/** A temp repository root holding the console's platform folder, for the render targets. */
function consoleRoot(files) {
  const root = mkdtempSync(join(tmpdir(), "pressables-console-"));
  const platform = join(root, "apps/academorix/console/src/components/platform");
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(platform, name)), { recursive: true });
    writeFileSync(join(platform, name), body);
  }
  const r = spawnSync(process.execPath, [script, join(root, "apps/academorix/console/src")], {
    encoding: "utf8",
    env: {
      ...process.env,
      PRESSABLES_ROOT: root,
      PRESSABLES_BASELINE: join(root, "baseline.json"),
    },
  });
  return { code: r.status, out: r.stderr + r.stdout };
}

const TAB_ANCHOR = '<a {...props} aria-current={isCurrent ? "page" : undefined} />\n';

test("render targets: the link tab's anchor file passes; the same anchor elsewhere fails", () => {
  const target = consoleRoot({ "link-tab-anchor.tsx": TAB_ANCHOR });
  assert.equal(target.code, 0, target.out);
  const elsewhere = consoleRoot({ "tab-link.tsx": TAB_ANCHOR });
  assert.equal(elsewhere.code, 1, elsewhere.out);
  assert.match(elsewhere.out, /tab-link\.tsx: 1 anchor site/);
  // A file of the same name outside the console's platform folder is not a render target.
  const r = run(setup({ "link-tab-anchor.tsx": TAB_ANCHOR }));
  assert.equal(r.code, 1, r.out);
});

test("render targets: a target file is exempt only for its own element", () => {
  const withButton = consoleRoot({
    "link-tab-anchor.tsx": TAB_ANCHOR + '<button type="button">x</button>\n<div onClick={f} />\n',
  });
  assert.equal(withButton.code, 1, withButton.out);
  assert.match(withButton.out, /1 button site/);
  assert.match(withButton.out, /1 on-click site/);
});

test("an anchor drawn with React's createElement counts; the DOM's document.createElement does not", () => {
  const bare = run(
    setup({
      "a.tsx": 'import { createElement } from "react";\ncreateElement("a", { ...props, href });\n',
    }),
  );
  assert.equal(bare.code, 1, bare.out);
  assert.match(bare.out, /1 anchor site/);
  const named = run(setup({ "a.tsx": "React.createElement('a', props);\n" }));
  assert.equal(named.code, 1, named.out);
  assert.match(named.out, /1 anchor site/);
  // The render target's exemption covers the JSX anchor only in its own file, not createElement elsewhere.
  const elsewhere = consoleRoot({ "tab-link.tsx": 'createElement("a", { ...props });\n' });
  assert.equal(elsewhere.code, 1, elsewhere.out);
  const download = run(
    setup({
      "a.tsx":
        'const a = document.createElement("a");\nconst b = doc.createElement("a");\na.click();\n',
    }),
  );
  assert.equal(download.code, 0, download.out);
});
