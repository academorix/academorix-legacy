import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// WEB-T15: after a send the form starts empty again; what was sent is kept only for the thank-you.
// (Source pins. A "notify me" press after a send used to bring the sent name and address back into the
// form.) Both forms now post through `useLandForm`, so the pin is on the form machine's sent branch and on
// each form handing the machine its empty values.
const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("the form machine's sent branch keeps the sent values for the thank-you and empties the form", () => {
  const machine = read("src/components/land/kit/land-form-machine.ts");
  const start = machine.indexOf('if (result.kind === "sent") {');
  assert.ok(start > 0, "the post-result case has a sent branch");
  const branch = machine.slice(start, machine.indexOf('if (result.kind === "limit")', start));
  assert.match(branch, /values: action\.empty \?\? state\.values/);
  assert.match(branch, /errors: \{\}/);
  assert.match(branch, /submitted: false/);
  assert.match(branch, /done: \{ values: action\.values/);
  const hook = read("src/components/land/kit/use-land-form.ts");
  assert.match(hook, /dispatch\(\{ type: "post-result", result, values, empty \}\)/);
});

for (const file of [
  "src/components/land/sections/apps/beta-form.tsx",
  "src/components/land/sections/trust/dpa-form.tsx",
]) {
  test(`${file.split("/").pop()}: posts through useLandForm with its empty values`, () => {
    const src = read(file);
    assert.match(src, /useLandForm<Values, keyof FormServerCopy>\(\{\n\s+empty: EMPTY,/);
  });
}
