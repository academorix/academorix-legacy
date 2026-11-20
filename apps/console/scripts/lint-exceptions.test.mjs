import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * Where the React lint misreads correct code, the exception names its reason on the line (the
 * lint order: never a blanket disable, never a rule switched off). Each one here is a ref or a
 * clock read inside a callback that only runs on a person's action, or a deliberate trigger.
 */
const read = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

test("the studio's command callbacks read the latest options when picked", () => {
  const src = read("components/studio/use-studio-commands.ts");
  const reason =
    "oxlint-disable-next-line react/refs -- `run` reads the latest callbacks when a command is picked, never while rendering";
  // One per pushed command, each right above its push.
  assert.equal(src.split(reason).length - 1, 14);
  for (const m of src.matchAll(/\n( *)list\.push\(\{/g))
    assert.ok(src.slice(0, m.index).trimEnd().endsWith(reason), `push at ${m.index}`);
  // The mode commands are the same in every mode: the list no longer rebuilds per mode.
  assert.match(src, /\}, \[o\.toolGroups, o\.readOnly, tr\]\);/);
});

test("the actions registry rebuilds on what the palette shows, and reads defs when run", () => {
  const src = read("components/platform/actions/registry.tsx");
  assert.ok(src.includes("react/refs -- the callback reads the newest defs when a command runs"));
  assert.ok(src.includes("-- `signature` stands for `page`"));
  assert.ok(src.includes("-- `signature` is the trigger: a changed list declares again"));
});

test("the journey's duration is read in the completion handler", () => {
  assert.ok(
    read("components/onboarding/journey-runner.tsx").includes(
      "react/purity -- advance() runs from a step's completion handler, never while rendering",
    ),
  );
});
