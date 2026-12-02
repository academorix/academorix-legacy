/*
 * Owner rule 15 Nov night: every code field moves, one shared code field per platform. HeroUI's `InputOTP` is
 * written in exactly one file of the console family: `@academorix/web-ui/code-field` (ACA-2653 R2 moved it there from
 * the console, so the console, its lock screen and the product apps draw the same one); every screen reads codes
 * through it (the console's `OtpField` renders it). Its sheet is the console's `code-field.css`, which Ops keeps in
 * step and which takes its durations from the brand's motion tokens.
 *
 * Narrowed with the move: the Ops half of this guard still named the pre-layout `operator/` paths, and Ops now draws
 * its own sign-in code cells (`screens/sign-in.tsx`, `two-step-setup`) with `InputOTP` directly; whether Ops
 * converges on the shared field is open (reported with ACA-2653 R2).
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = new URL("../../../", import.meta.url).pathname; // apps/academorix/
const shared = new URL(
  "../../../../../packages/platform/web-ui/src/core/code-field/",
  import.meta.url,
).pathname;
const walk = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? (f === "__tests__" ? [] : walk(p)) : [p];
  });
const usersOf = (dir) =>
  walk(dir)
    .filter((f) => /\.tsx?$/.test(f))
    .filter((f) => /<InputOTP[\s.>]/.test(readFileSync(f, "utf8")))
    .map((f) => f.slice(dir.length).replace(/^\//, ""));

test("InputOTP is written only inside the shared CodeField", () => {
  assert.deepEqual(
    usersOf(join(root, "console/src")),
    [],
    "the console reads a code through CodeField",
  );
  assert.deepEqual(usersOf(join(root, "venue/src")), [], "Venue reads a code through CodeField");
  assert.deepEqual(usersOf(shared), ["code-field.tsx"]);
});

test("the console's OtpField and Venue's lock screen render CodeField", () => {
  assert.match(
    readFileSync(join(root, "console/src/components/auth/otp-field.tsx"), "utf8"),
    /<CodeField/,
  );
  assert.match(
    readFileSync(join(root, "venue/src/components/security/venue-lock-screen.tsx"), "utf8"),
    /<CodeField/,
  );
});

test("the sheet takes its durations from the motion tokens, and Ops keeps the same one", () => {
  const css = readFileSync(join(root, "console/src/components/platform/code-field.css"), "utf8");
  assert.equal(
    css,
    readFileSync(join(root, "ops/src/components/code-field/code-field.css"), "utf8"),
  );
  assert.match(css, /var\(--motion-sweep, 420ms\)/);
  assert.doesNotMatch(css, /animation: code-field-(wave|shake) \d/);
});
