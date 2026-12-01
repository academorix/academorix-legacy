#!/usr/bin/env node
/*
 * Row 3.17 / ACA-312: the global reduced-motion rule in src/styles/styles.css stops CSS transitions and
 * animations, but not motion started from JavaScript. Every console file that scrolls smoothly,
 * calls the Web Animations API (`el.animate(…)`) or animates with `motion/react` must also read
 * the person's reduced-motion choice (`prefersReducedMotion` / `scrollBehavior` from
 * src/functions/reduced-motion.function.ts, motion's `useReducedMotion`, or its own `prefers-reduced-motion`
 * media query).
 *   node --test scripts/__tests__/motion-js.test.mjs
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("../../src", import.meta.url));

function* files(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (/\.(tsx?|mts)$/.test(name) && !/\.test\.tsx?$/.test(name)) yield p;
  }
}

/** Motion a script starts: a smooth scroll, a Web Animations call, or motion/react. */
const STARTS_MOTION = [
  /behavior:\s*["']smooth["']/,
  /\.animate\(\s*\[/,
  /from\s+["']motion\/react["']/,
  /from\s+["']framer-motion["']/,
];
/** Reading the person's choice, in any of the forms the console uses. */
const READS_CHOICE =
  /prefersReducedMotion|scrollBehavior\(\)|useReducedMotion|reducedMotion\(|prefers-reduced-motion|reduced\(\)/;

test("every file that starts motion from script reads the reduced-motion choice", () => {
  const missing = [];
  for (const f of files(src)) {
    const text = readFileSync(f, "utf8");
    if (!STARTS_MOTION.some((re) => re.test(text))) continue;
    if (!READS_CHOICE.test(text)) missing.push(relative(src, f));
  }
  assert.deepEqual(missing, [], `motion without a reduced-motion check:\n${missing.join("\n")}`);
});

test("the guard sees the patterns it is meant to catch", () => {
  assert.ok(STARTS_MOTION[0].test(`el.scrollIntoView({ behavior: "smooth" })`));
  assert.ok(STARTS_MOTION[1].test(`el.animate([{ opacity: 0 }], 200)`));
  assert.ok(STARTS_MOTION[2].test(`import { motion } from "motion/react";`));
  assert.ok(READS_CHOICE.test(`behavior: scrollBehavior()`));
  assert.ok(!READS_CHOICE.test(`behavior: "smooth"`));
});
