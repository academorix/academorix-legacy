import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const src = new URL("../..", import.meta.url).pathname;

function* files(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (name.endsWith(".tsx")) yield path;
  }
}

/*
 * Every Ops confirm dialog draws its shell through OpsDialogFrame. Three dialogs keep their own
 * AlertDialog on purpose, with one each: the founding-offer grant, the invite release (a warning
 * icon and a footer that turns into a single close button once answered) and "Add operator"
 * (ACA-2432: its own person icon, a form, and a done state that becomes a single close button).
 * A new one is a new copy: use the frame, or give the reason here.
 */
const OWN_SHELL: Record<string, number> = {
  "components/founding-offer/founding-offer.tsx": 1,
  "screens/invites.tsx": 1,
  "screens/operators.tsx": 1,
};

test("no screen draws its own AlertDialog shell except the three listed", () => {
  const found: Record<string, number> = {};
  for (const file of files(src)) {
    const rel = file.slice(src.length);
    if (rel === "components/ops-dialog/ops-dialog.tsx") continue;
    const n = readFileSync(file, "utf8").match(/<AlertDialog\.Backdrop\b/g)?.length ?? 0;
    if (n) found[rel] = n;
  }
  assert.deepEqual(found, OWN_SHELL);
});

test("the frame is the one place that sets the status icon, heading, cancel and confirm buttons", () => {
  const frame = readFileSync(join(src, "components", "ops-dialog", "ops-dialog.tsx"), "utf8");
  for (const part of [
    "<AlertDialog.Icon",
    "<AlertDialog.Heading>",
    'slot="close"',
    "onPress={onConfirm}",
  ])
    assert.ok(frame.includes(part), part);
});

test("a confirm step is never enabled by a forgotten prop: canConfirm is required, no default, and every use names it", () => {
  const frame = readFileSync(join(src, "components", "ops-dialog", "ops-dialog.tsx"), "utf8");
  assert.ok(/\bcanConfirm: boolean;/.test(frame), "canConfirm is a required boolean in the type");
  assert.ok(!/canConfirm\s*=\s*true/.test(frame), "canConfirm has no default of true");
  assert.ok(frame.includes("isDisabled={!canConfirm}"));
  const missing: string[] = [];
  for (const file of files(src)) {
    const rel = file.slice(src.length);
    if (rel === "components/ops-dialog/ops-dialog.tsx") continue;
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/<OpsDialogFrame\b([^>]*?(?:=>[^>]*)*)>/gs))
      if (!/\bcanConfirm\b/.test(m[1])) missing.push(rel);
  }
  assert.deepEqual(missing, []);
});
