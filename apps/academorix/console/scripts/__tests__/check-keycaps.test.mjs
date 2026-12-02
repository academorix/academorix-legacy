#!/usr/bin/env node
/* ui.md "Keyboard keys": a key cap is never printed on a button face (it lives in the tooltip). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { ALLOWED, findKeycapProblems, treeProblems } from "../check-keycaps.mjs";

const read = (rel) => readFileSync(new URL(`../../src/components/${rel}`, import.meta.url), "utf8");

test("a key cap inside a button face is reported", () => {
  const src = `
<Button aria-keyshortcuts={keys} onPress={() => void save()}>
  {t("console.drawer.save")}
  <ShortcutKbd className="ms-1" shortcut={SHORTCUTS.primary} />
</Button>`;
  const problems = findKeycapProblems(src);
  assert.equal(problems.length, 1);
  assert.equal(problems[0].line, 4);
  assert.match(problems[0].why, /ShortcutKbd> on a button face/);
});

test("HeroUI Kbd and a plain kbd count too, in every button kind", () => {
  for (const [open, close] of [
    ['<ShortcutButton shortcut="pageExport" label="Export">', "</ShortcutButton>"],
    ['<ConfirmPressButton label="Send">', "</ConfirmPressButton>"],
    ['<button type="button">', "</button>"],
  ]) {
    assert.equal(
      findKeycapProblems(`${open}<Kbd><Kbd.Content>E</Kbd.Content></Kbd>${close}`).length,
      1,
    );
    assert.equal(findKeycapProblems(`${open}<kbd>E</kbd>${close}`).length, 1);
  }
});

test("the key in the tooltip beside the button passes", () => {
  const src = `
<ShortcutTip label={label} shortcut={SHORTCUTS.primary}>
  <Button aria-keyshortcuts={keys} onPress={() => onPress()}>{label}</Button>
</ShortcutTip>
<Tooltip delay={300}>
  <Button isIconOnly aria-label={label} />
  <Tooltip.Content><span>{label}<ShortcutKbd shortcut={shortcut} /></span></Tooltip.Content>
</Tooltip>
<Dropdown.Item id="x">{label}<ShortcutKbd shortcut={SHORTCUTS.pageCreate} /></Dropdown.Item>`;
  assert.deepEqual(findKeycapProblems(src), []);
});

test("the shared buttons that a key presses carry no key cap on their face", () => {
  for (const rel of [
    "dashboard/crud/shortcut-button.tsx",
    "dashboard/crud/page-header.tsx",
    "dashboard/crud/filter-bar.tsx",
    "dashboard/crud/confirm-dialog.tsx",
    "dashboard/drawer/resource-drawer.tsx",
    "platform/inline-confirm.tsx",
    "website/publish-confirm.tsx",
    "onboarding/desktop-welcome.tsx",
  ]) {
    const src = read(rel);
    assert.deepEqual(findKeycapProblems(src), [], rel);
    assert.match(src, /<ShortcutTip/, `${rel} shows its key in a ShortcutTip`);
  }
});

test("the console prints no key cap on a button face", () => {
  assert.deepEqual(treeProblems(new URL("../..", import.meta.url).pathname), []);
});

test("the allowed files only shrink, and each says why", () => {
  assert.ok(
    ALLOWED.length <= 2,
    `${ALLOWED.length} allowed files (ceiling 2): the list only shrinks`,
  );
  for (const a of ALLOWED) assert.ok(a.reason.length > 20, `${a.path} has no reason`);
});
