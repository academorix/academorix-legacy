#!/usr/bin/env node
/* ACA-2863: the console takes nothing from @stackra/* (scripts/check-no-stackra.mjs). */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { findStackra, stackraDependencies, stackraImports } from "../check-no-stackra.mjs";

test("a Stackra package in any dependency field is found", () => {
  const json = JSON.stringify({
    dependencies: { react: "1", "@stackra/ui": "catalog:stackra" },
    devDependencies: { "@stackra/tokens": "1" },
    peerDependencies: { "@stackra/icons": "1" },
  });
  assert.deepEqual(
    stackraDependencies(json).map((d) => `${d.field}:${d.name}`),
    [
      "dependencies:@stackra/ui",
      "devDependencies:@stackra/tokens",
      "peerDependencies:@stackra/icons",
    ],
  );
  assert.deepEqual(stackraDependencies(JSON.stringify({ dependencies: { react: "1" } })), []);
});

test("imports, re-exports, dynamic imports, requires and CSS rules are found", () => {
  const src = [
    'import { Text } from "@stackra/ui/react";',
    'export { x } from "@stackra/state";',
    'const m = await import("@stackra/icons");',
    'const r = require("@stackra/config");',
    'import "@stackra/tokens/themes/stackra/web.css";',
    '@import "@stackra/tokens/themes/stackra/web.css";',
    '@source "../../node_modules/@stackra/ui/src/react";',
  ].join("\n");
  assert.deepEqual(
    stackraImports(src).map((f) => f.line),
    [1, 2, 3, 4, 5, 6, 7],
  );
});

test("a comment or a string that only names Stackra is not an import", () => {
  const src = [
    "/* copied from @stackra/ui under ADR 0052 */",
    "// nothing from @stackra/* here",
    'const note = "the @stackra/ui parts are gone";',
    'import { Text } from "./card-parts";',
  ].join("\n");
  assert.deepEqual(stackraImports(src), []);
});

test("a console folder is clean when nothing imports or lists Stackra", () => {
  const dir = mkdtempSync(join(tmpdir(), "no-stackra-"));
  mkdirSync(join(dir, "src"));
  mkdirSync(join(dir, "scripts"));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ dependencies: { react: "1" } }));
  writeFileSync(join(dir, "src", "a.tsx"), 'import { Text } from "./card-parts";\n');
  assert.deepEqual(findStackra(dir), []);
  writeFileSync(join(dir, "src", "b.tsx"), '\nimport { Text } from "@stackra/ui/react";\n');
  assert.deepEqual(findStackra(dir), ["src/b.tsx:2: @stackra/ui/react"]);
});
