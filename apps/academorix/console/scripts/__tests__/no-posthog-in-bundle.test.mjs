#!/usr/bin/env node
/*
 * Console bundle diet cut 5 (ACA-2643): PostHog after consent. The post-build gate that fails a
 * console `dist` holding PostHog code (planted failures included), the pin (version and SHA-384
 * of the SDK build agree with the installed package and the catalog), the endpoints the pin is
 * fetched from, and the source wiring: the console imports no posthog-js and never identifies.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { POSTHOG_MARKERS, posthogLeaks } from "../../src/build/posthog.ts";
import {
  POSTHOG_DEFAULT_HOST,
  POSTHOG_SDK,
  posthogEndpoints,
} from "../../src/functions/posthog-sdk.ts";
import { checkPostHogDist } from "../no-posthog-in-bundle.mjs";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const quiet = () => {};

/** A throwaway `dist` holding `files` ({ relative path: text }). */
function dist(files) {
  const dir = mkdtempSync(join(tmpdir(), "console-dist-"));
  for (const [rel, text] of Object.entries(files)) {
    const p = join(dir, rel);
    mkdirSync(join(p, ".."), { recursive: true });
    writeFileSync(p, text);
  }
  return dir;
}

test("a clean dist passes, the console's own adapter and pin included", () => {
  const clean = dist({
    "assets/index.js":
      'const s="https://eu-assets.i.posthog.com/static/1.450.0/array.full.no-external.js";' +
      "x.opt_out_capturing();x.init(k,{disable_external_dependency_loading:!0});",
    "assets/index.js.map": JSON.stringify({
      sources: [
        "../../../../../packages/figentra/analytics/src/core/adapters/posthog-web.ts",
        "../../src/lib/posthog-sdk.ts",
      ],
    }),
  });
  assert.equal(checkPostHogDist(clean, quiet), 0);
});

test("every PostHog marker fails the dist, in a script or a stylesheet", () => {
  for (const marker of POSTHOG_MARKERS)
    for (const file of ["assets/chunk.js", "assets/chunk.css"]) {
      const lines = [];
      const dir = dist({ [file]: `const a=${JSON.stringify(marker)};` });
      assert.equal(
        checkPostHogDist(dir, (l) => lines.push(l)),
        1,
        `${file}: ${marker}`,
      );
      assert.ok(lines.some((l) => l.includes(marker)));
    }
});

test("a source map that lists a PostHog package fails the dist", () => {
  for (const source of [
    "../../node_modules/.pnpm/posthog-js@1.450.0_react@19.3.1/node_modules/posthog-js/dist/module.mjs",
    "../../../node_modules/posthog-js/dist/module.full.js",
    "../../node_modules/.pnpm/@posthog+core@1.0.0/node_modules/@posthog/core/dist/index.mjs",
  ]) {
    const dir = dist({ "assets/chunk.js.map": JSON.stringify({ sources: [source] }) });
    assert.equal(checkPostHogDist(dir, quiet), 1, source);
  }
  assert.deepEqual(posthogLeaks([{ path: "a.js.map", text: "not json" }]), []);
  assert.deepEqual(
    posthogLeaks([{ path: "a.js.map", text: JSON.stringify({ sources: ["src/posthog-js.ts"] }) }]),
    [],
    "an app file named after PostHog is not the package",
  );
});

test("a missing dist is an error, not a pass", () => {
  assert.equal(checkPostHogDist(join(tmpdir(), "no-such-console-dist"), quiet), 2);
});

test("the build runs the gate before the budget, web and desktop alike", () => {
  const pkg = JSON.parse(read("../../package.json"));
  assert.match(
    pkg.scripts.build,
    /vite build && .*node scripts\/no-posthog-in-bundle\.mjs && .*console-bundle-budget\.mjs/,
  );
  assert.equal(pkg.scripts["build:desktop"], "pnpm build");
});

test("the pin is the installed posthog-js, byte for byte, and the catalog's version", () => {
  const root = new URL("../../../../../", import.meta.url);
  const sdk = new URL("packages/figentra/analytics/node_modules/posthog-js/", root);
  const pkg = JSON.parse(readFileSync(new URL("package.json", sdk), "utf8"));
  assert.equal(pkg.version, POSTHOG_SDK.version, "bump the pin with posthog-js");
  const bytes = readFileSync(new URL(`dist/${POSTHOG_SDK.file}`, sdk));
  const integrity = `sha384-${createHash("sha384").update(bytes).digest("base64")}`;
  assert.equal(integrity, POSTHOG_SDK.integrity, "the SRI hash is the package file's");
  const workspace = readFileSync(new URL("pnpm-workspace.yaml", root), "utf8");
  assert.match(
    workspace,
    new RegExp(`\\n\\s+posthog-js: ${POSTHOG_SDK.version.replace(/\./g, "\\.")}\\n`),
  );
  assert.equal(
    POSTHOG_SDK.file,
    "array.full.no-external.js",
    "self-contained: loads no more scripts",
  );
});

test("the SDK comes from the region's asset host at the pinned, versioned path", () => {
  const path = `/static/${POSTHOG_SDK.version}/${POSTHOG_SDK.file}`;
  assert.deepEqual(posthogEndpoints(POSTHOG_DEFAULT_HOST), {
    api: "https://eu.i.posthog.com",
    assets: "https://eu-assets.i.posthog.com",
    script: `https://eu-assets.i.posthog.com${path}`,
  });
  assert.deepEqual(posthogEndpoints("https://us.i.posthog.com/"), {
    api: "https://us.i.posthog.com",
    assets: "https://us-assets.i.posthog.com",
    script: `https://us-assets.i.posthog.com${path}`,
  });
  assert.deepEqual(posthogEndpoints("https://e.academorix.com/ingest/"), {
    api: "https://e.academorix.com",
    assets: "https://e.academorix.com",
    script: `https://e.academorix.com/ingest${path}`,
  });
  for (const bad of [
    "",
    "eu.i.posthog.com",
    "http://eu.i.posthog.com",
    "https://user:pw@eu.i.posthog.com",
    "https://eu.i.posthog.com/?x=1",
    "javascript:alert(1)",
  ])
    assert.equal(posthogEndpoints(bad), null, bad);
});

const SRC = fileURLToPath(new URL("../../src/", import.meta.url));
const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? walk(join(dir, e.name))
      : /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
const files = walk(SRC).map((f) => ({
  rel: `src/${relative(SRC, f).split(sep).join("/")}`,
  code: readFileSync(f, "utf8"),
}));

test("no console source imports a PostHog package or the bundled loader", () => {
  for (const f of files) {
    assert.doesNotMatch(
      f.code,
      /(from\s*|import\(\s*)["'](posthog-js|@posthog\/)[^"']*["']/,
      `${f.rel} imports PostHog`,
    );
    assert.doesNotMatch(f.code, /\bloadPostHogModule\b/, `${f.rel} bundles posthog-js`);
  }
});

test("the console wires the pinned script loader, self-contained, and never identifies", () => {
  const src = read("../../src/components/analytics/analytics.tsx");
  assert.match(
    src,
    /posthogScriptLoader\(\{\s*src: posthog\.script,\s*integrity: POSTHOG_SDK\.integrity\s*\}\)/,
  );
  assert.match(src, /externalScripts: false/);
  assert.match(src, /posthogEndpoints\(host \|\| POSTHOG_DEFAULT_HOST\)/);
  for (const f of files)
    assert.doesNotMatch(f.code, /\banalytics\.identify\(/, `${f.rel} sends a person id`);
});
