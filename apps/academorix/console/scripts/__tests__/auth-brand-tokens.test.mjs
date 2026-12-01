#!/usr/bin/env node
/*
 * The auth screens (sign-in, sign-up, reset, expired, signed-out) take their brand colour from
 * the theme tokens: the Brand Panel stage is lit by `--accent` (Academorix volt with no academy,
 * the academy's colour under an academy brand), and no auth component hard-codes a brand colour
 * or a glow of its own.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const src = (p) => fileURLToPath(new URL(`../../src/${p}`, import.meta.url));
const css = readFileSync(src("styles/styles.css"), "utf8");
const stage = css.slice(css.indexOf(".auth-stage {"), css.indexOf(':root[dir="rtl"] .auth-stage'));

test("the stage glow follows the accent token, not the fixed volt", () => {
  assert.match(stage, /--stage-glow:\s*var\(--accent\);/);
  assert.doesNotMatch(stage, /--stage-glow:\s*var\(--volt\)/);
});

test("no auth component sets a glow or a hex brand colour", () => {
  const dir = src("components/auth/");
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".tsx"))) {
    if (f === "social-icons.tsx") continue; // third-party logos keep their own colours
    const code = readFileSync(dir + f, "utf8");
    assert.doesNotMatch(code, /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b/, f);
    assert.doesNotMatch(code, /--stage-glow/, f);
  }
});
