import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const src = new URL("..", import.meta.url).pathname;

function* files(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (name.endsWith(".tsx")) yield path;
  }
}

/*
 * Every Ops confirm dialog draws its shell through OpsDialogFrame. Two dialogs keep their own
 * AlertDialog on purpose, with one each: the founding-offer grant and the invite release (a warning
 * icon and a footer that turns into a single close button once answered). A new one is a new copy:
 * use the frame, or give the reason here.
 */
const OWN_SHELL: Record<string, number> = {
  "components/founding-offer.tsx": 1,
  "screens/invites.tsx": 1,
};

test("no screen draws its own AlertDialog shell except the two listed", () => {
  const found: Record<string, number> = {};
  for (const file of files(src)) {
    const rel = file.slice(src.length);
    if (rel === "components/ops-dialog.tsx") continue;
    const n = readFileSync(file, "utf8").match(/<AlertDialog\.Backdrop\b/g)?.length ?? 0;
    if (n) found[rel] = n;
  }
  assert.deepEqual(found, OWN_SHELL);
});

test("the frame is the one place that sets the status icon, heading, cancel and confirm buttons", () => {
  const frame = readFileSync(join(src, "components/ops-dialog.tsx"), "utf8");
  for (const part of [
    "<AlertDialog.Icon",
    "<AlertDialog.Heading>",
    'slot="close"',
    "onPress={onConfirm}",
  ])
    assert.ok(frame.includes(part), part);
});
