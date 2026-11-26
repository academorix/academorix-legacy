import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// WEB-T15: after a send the form starts empty again; what was sent is kept only for the thank-you.
// (Source pins: the two forms that post through submitForm. A "notify me" press after a send used to
// bring the sent name and address back into the form.)
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

for (const file of [
  "components/land/sections/apps/beta-form.tsx",
  "components/land/sections/trust/dpa-form.tsx",
]) {
  test(`${file.split("/").pop()}: success keeps the sent values for the thank-you and empties the form`, () => {
    const src = read(file);
    const after = src.slice(src.indexOf("setDone(values);"));
    assert.ok(
      after.startsWith("setDone(values);"),
      "the success branch sets done to the sent values",
    );
    const branch = after.slice(0, after.indexOf("requestAnimationFrame"));
    assert.match(branch, /setValues\(EMPTY\)/);
    assert.match(branch, /setErrors\(\{\}\)/);
    assert.match(branch, /setSubmitted\(false\)/);
  });
}
