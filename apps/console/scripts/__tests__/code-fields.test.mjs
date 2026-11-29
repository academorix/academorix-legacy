/*
 * Owner rule 15 Nov night: every code field moves, one shared code field per platform. HeroUI's
 * `InputOTP` is written in exactly one file per app (the app's CodeField); every screen reads codes
 * through it (the console's `OtpField` renders it). The Ops copy and the console's keep the same
 * logic and sheet, and take their durations from the brand's motion tokens.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const root = new URL("../../../", import.meta.url).pathname;
const walk = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
const source = (app) => walk(join(root, app, "src")).filter((f) => /\.tsx?$/.test(f));

test("InputOTP is written only inside each app's CodeField", () => {
  for (const [app, only] of [
    ["console", "components/platform/code-field.tsx"],
    ["operator", "components/code-field.tsx"],
  ]) {
    const users = source(app).filter((f) => /<InputOTP[\s.>]/.test(readFileSync(f, "utf8")));
    assert.deepEqual(
      users.map((f) => f.slice(join(root, app, "src").length + 1)),
      [only],
      `${app}: a code is read through CodeField`,
    );
  }
});

test("the console's OtpField and the Ops screens render CodeField", () => {
  assert.match(
    readFileSync(join(root, "console/src/components/auth/otp-field.tsx"), "utf8"),
    /<CodeField/,
  );
  for (const f of [
    "screens/sign-in.tsx",
    "components/two-step-setup.tsx",
    "components/confirm-factor.tsx",
  ])
    assert.match(readFileSync(join(root, "operator/src", f), "utf8"), /<CodeField/, f);
});

test("the two CodeField copies keep one logic and one sheet, on the motion tokens", () => {
  const body = (f) =>
    readFileSync(f, "utf8")
      .replace(/^import[^\n]*\n/gm, "")
      .replace(/\/\*[\s\S]*?\*\//, "");
  assert.equal(
    body(join(root, "console/src/components/platform/code-field.tsx")),
    body(join(root, "operator/src/components/code-field.tsx")),
  );
  const css = readFileSync(join(root, "console/src/components/platform/code-field.css"), "utf8");
  assert.equal(css, readFileSync(join(root, "operator/src/components/code-field.css"), "utf8"));
  assert.match(css, /var\(--motion-sweep, 420ms\)/);
  assert.doesNotMatch(css, /animation: code-field-(wave|shake) \d/);
});
