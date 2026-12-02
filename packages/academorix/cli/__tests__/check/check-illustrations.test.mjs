#!/usr/bin/env node
/* Tests for check-illustrations.mjs using node:test, temp dirs and a temp allow-list. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "../../src/core/scripts/check/check-illustrations.script.mjs");
const repo = resolve(here, "../../../../..");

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

test("catches the other ways a drawing starts", () => {
  const cases = {
    "self-closing.tsx": `export const A = () => <svg/>;`,
    "create-element.ts": `const el = React.createElement("svg", { viewBox: "0 0 1 1" });`,
    "create-element-ns.ts": `const el = document.createElementNS(NS, 'svg');`,
    "imported-file.tsx": `import Hero from "../assets/hero.svg";`,
    "imported-url.ts": `import heroUrl from "./hero.svg?url";`,
    "required-file.ts": `const hero = require("./hero.svg");`,
    "lazy-file.ts": `const Hero = lazy(() => import("./hero.svg"));`,
    "deep-native.tsx": `import { Path } from "react-native-svg/lib/module/elements";`,
    "re-export.ts": `export { default as Svg } from "react-native-svg";`,
    "lazy-native.ts": `const svg = await import("react-native-svg");`,
  };
  for (const [name, body] of Object.entries(cases)) {
    const r = run(setup({ [name]: body }));
    assert.equal(r.code, 1, `${name}: ${r.out}`);
    assert.match(r.out, new RegExp(`${name.replace(".", "\\.")} draws its own SVG`));
  }
});

test("does not flag words that only look like a drawing", () => {
  const r = run(
    setup({
      "words.tsx": [
        `const label = "svg export";`,
        `const kind = { svg: true };`,
        `const el = document.createElement("div");`,
        `import { svgPath } from "./paths";`,
        `const file = "logo.svg.txt";`,
      ].join("\n"),
    }),
  );
  assert.equal(r.code, 0, r.out);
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

test("the repository's apps and shared packages pass with the committed allow-list", async () => {
  // The folders each app's `lint` reads (`check illustrations <dirs>` in its package.json) and the shared packages
  // the repository check reads (`sharedSourceDirs`: the CLI and the brand set's own package stay out).
  const { sharedSourceDirs } =
    await import("../../src/core/commands/check/illustrations.command.mjs");
  const dirs = [
    "apps/academorix/console/src",
    "apps/academorix/docs/src",
    "apps/academorix/landing/src",
    ...["app", "components", "constants", "functions", "hooks", "types"].map(
      (d) => `apps/academorix/mobile/src/${d}`,
    ),
    "apps/academorix/ops/src",
    "apps/oversight/oversight/src",
    ...["app", "components", "constants", "functions", "types"].map(
      (d) => `apps/sites/sites/src/${d}`,
    ),
  ]
    .map((d) => join(repo, d))
    .concat(sharedSourceDirs(repo));
  const r = spawnSync(process.execPath, [script, ...dirs], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr + r.stdout);
});

test("the repository check reads the shared packages' src/, not the CLI or the brand set's own package", async () => {
  const { sharedSourceDirs } =
    await import("../../src/core/commands/check/illustrations.command.mjs");
  const root = mkdtempSync(join(tmpdir(), "illustrations-shared-"));
  try {
    for (const d of [
      "packages/academorix/api/src",
      "packages/academorix/brand/src",
      "packages/academorix/cli/src",
      "packages/academorix/docs-only",
      "packages/figentra/db/src",
      "packages/platform/ui/src",
      "packages/integrations/shopify/src",
    ])
      mkdirSync(join(root, d), { recursive: true });
    assert.deepEqual(
      sharedSourceDirs(root).map((d) => d.slice(root.length + 1)),
      ["packages/academorix/api/src", "packages/figentra/db/src", "packages/platform/ui/src"],
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
