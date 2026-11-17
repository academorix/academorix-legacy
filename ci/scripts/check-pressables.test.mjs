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
const script = join(here, "check-pressables.mjs");
const repo = resolve(here, "../..");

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
    "apps/console/src",
    "apps/operator/src",
    "apps/web/app",
    "apps/web/components",
    "apps/sites/app",
    "apps/sites/components",
  ].map((d) => join(repo, d));
  const r = spawnSync(process.execPath, [script, ...dirs], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr + r.stdout);
});
