#!/usr/bin/env node
/* Tests for check-illustrations.mjs using node:test, temp dirs and a temp allow-list. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "check-illustrations.mjs");
const repo = resolve(here, "../..");

function setup(files, allowed = []) {
  const dir = mkdtempSync(join(tmpdir(), "illustrations-"));
  const src = join(dir, "src");
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(src, name)), { recursive: true });
    writeFileSync(join(src, name), body);
  }
  const allowPath = join(dir, "allow.json");
  const key = (name) => relative(repo, join(src, name)).split("\\").join("/");
  writeFileSync(allowPath, JSON.stringify(Object.fromEntries(allowed.map((n) => [key(n), "x"]))));
  return { src, allowPath };
}

function run({ src, allowPath }) {
  const r = spawnSync(process.execPath, [script, src], {
    encoding: "utf8",
    env: { ...process.env, ILLUSTRATION_ALLOWLIST: allowPath },
  });
  return { code: r.status, out: r.stderr + r.stdout };
}

test("passes when screens show the set and draw nothing themselves", () => {
  const r = run(
    setup({ "screen.tsx": `export const A = () => <SpotIllustration name="error" />;` }),
  );
  assert.equal(r.code, 0, r.out);
});

test("fails when a screen writes its own svg or imports react-native-svg", () => {
  const web = run(setup({ "hero.tsx": `export const A = () => <svg viewBox="0 0 1 1" />;` }));
  assert.equal(web.code, 1);
  assert.match(web.out, /hero\.tsx draws its own SVG/);
  const native = run(setup({ "hero.tsx": `import Svg, { Path } from "react-native-svg";` }));
  assert.equal(native.code, 1);
});

test("a listed file passes; tests and generated code are exempt", () => {
  const r = run(
    setup(
      {
        "chart.tsx": `export const A = () => <svg />;`,
        "chart.test.tsx": `const a = "<svg />";`,
        "generated/x.ts": `export const a = "<svg></svg>";`,
      },
      ["chart.tsx"],
    ),
  );
  assert.equal(r.code, 0, r.out);
});

test("fails on a listed file that no longer draws", () => {
  const r = run(setup({ "chart.tsx": `export const A = () => null;` }, ["chart.tsx"]));
  assert.equal(r.code, 1);
  assert.match(r.out, /no longer draws an SVG/);
});

test("the repository's apps pass with the committed allow-list", () => {
  const dirs = [
    "apps/web/app",
    "apps/web/components",
    "apps/web/lib",
    "apps/console/src",
    "apps/mobile/app",
    "apps/mobile/components",
    "apps/mobile/lib",
    "apps/operator/src",
    "apps/sites/app",
    "apps/sites/components",
    "apps/sites/lib",
  ].map((d) => join(repo, d));
  const r = spawnSync(process.execPath, [script, ...dirs], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr + r.stdout);
});
