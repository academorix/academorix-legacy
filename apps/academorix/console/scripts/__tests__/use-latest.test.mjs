import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * react/refs: twelve "latest value" refs were written while rendering (`ref.current = value`), which
 * is impure and can keep a value from a render React threw away. They use useLatest
 * (packages/platform/web-ui/src/core/use-latest.ts), which writes the ref after each commit; their readers are handlers,
 * timers and subscriptions, which run after commit, so they see the same value as before.
 */
// "@ui/..." is a file of @academorix/web-ui (the shared part), anything else is under the console's src.
const read = (p) =>
  readFileSync(
    new URL(
      p.startsWith("@ui/")
        ? `../../../../../packages/platform/web-ui/src/core/${p.slice(4)}`
        : `../../src/${p}`,
      import.meta.url,
    ),
    "utf8",
  );

test("useLatest writes the ref in a layout effect, never during render", () => {
  const src = read("@ui/use-latest.ts");
  assert.match(src, /useLayoutEffect\(\(\) => \{\s*ref\.current = value;\s*\}\);/);
  assert.doesNotMatch(src.replace(/useLayoutEffect\([\s\S]*?\}\);/, ""), /ref\.current =/);
});

const CASES = [
  ["@ui/overlays/leave-guard.tsx", "dirtyRef"],
  ["components/dashboard/drawer/layer.tsx", "closeRef"],
  ["components/dashboard/drawer/stacked-context.tsx", "addressRef"],
  ["components/dashboard/pickers/entity-combobox.tsx", "loadRef"],
  ["components/dashboard/drawer/overlay-sheet.tsx", "onExitedRef"],
  ["components/platform/import-drawer.tsx", "checkRef"],
  ["components/website/use-shared-website-draft.ts", "editableRef"],
  ["components/website/use-shared-website-draft.ts", "sessionRef"],
  ["components/dashboard/care/messages-view.tsx", "setTypingRef"],
  ["components/studio/live/use-live-board.ts", "onRemoteRef"],
  ["components/studio/live/use-live-board.ts", "presentRef"],
  ["components/website/brand-draft.tsx", "saveRef"],
  ["components/platform/ui-tools/runner.tsx", "loc"],
  ["components/platform/ui-tools/runner.tsx", "latest"],
];

for (const [file, ref] of CASES)
  test(`${file}: ${ref} is a useLatest ref, not written while rendering`, () => {
    const src = read(file);
    assert.match(src, new RegExp(`const ${ref} = useLatest\\(`));
    assert.doesNotMatch(src, new RegExp(`^\\s*${ref}\\.current = `, "m"));
  });
