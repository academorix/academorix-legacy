#!/usr/bin/env node
/*
 * Key caps (ui.md "Keyboard keys"): a key cap is shown in menus, tooltips, the search field and the
 * shortcuts sheet, never printed on a button face. A button that a key also presses keeps its
 * `aria-keyshortcuts` and shows the key in its tooltip (`ShortcutTip`,
 * components/platform/command-center/shortcut-tip.tsx; `ShortcutButton` does it for you):
 *
 *   <ShortcutTip label={label} shortcut={SHORTCUTS.primary}>
 *     <Button aria-keyshortcuts={keys} onPress={save}>{label}</Button>
 *   </ShortcutTip>
 *
 * This fails on a `<ShortcutKbd>`, `<Kbd>` or `<kbd>` written inside a button element.
 *
 *   node scripts/check-keycaps.mjs          (also part of `pnpm lint`)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const TAG =
  /<(\/?)([A-Za-z][\w.]*)(?=[\s/>])((?:[^>"'{}]|"[^"]*"|'[^']*'|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*?)(\/?)>/g;

/** Elements that draw a button face. */
const BUTTONS = new Set([
  "Button",
  "button",
  "ShortcutButton",
  "ConfirmPressButton",
  "ToggleButton",
]);
/** Elements that draw a key cap. */
const KEYCAPS = new Set(["ShortcutKbd", "Kbd", "kbd"]);

/**
 * Files the rule does not apply to, each with its reason. The list only shrinks (the test pins its
 * length); a new screen never joins it.
 */
export const ALLOWED = [
  {
    path: "src/components/platform/shell/rail/rail-head.tsx",
    reason: "the rail's search field is drawn as a button; ui.md shows ⌘K in the search field",
  },
  {
    path: "src/components/studio/timeline.tsx",
    reason:
      "Coach Studio's files belong to the Studio lane's own branch; its Add step K moves to a tooltip there",
  },
];

/** Every `.tsx` under `src` but tests, as paths relative to the console. */
export function sourceFiles(root) {
  const files = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith(".tsx") && !name.includes(".test.")) files.push(relative(root, p));
    }
  };
  walk(join(root, "src"));
  return files;
}

/** Every problem in the tree, allowed files left out: `path:line  why`. */
export function treeProblems(root) {
  const allowed = new Set(ALLOWED.map((a) => a.path));
  return sourceFiles(root)
    .filter((f) => !allowed.has(f.replaceAll("\\", "/")))
    .flatMap((f) =>
      findKeycapProblems(readFileSync(join(root, f), "utf8")).map(
        (p) => `${f}:${p.line}  ${p.why}`,
      ),
    );
}

/** Problems (`{ line, why }`) for the key caps a source file prints on a button face. */
export function findKeycapProblems(src) {
  const problems = [];
  const lineAt = (i) => src.slice(0, i).split("\n").length;
  let inButton = 0;
  for (const m of src.matchAll(TAG)) {
    const [, close, name, , self] = m;
    if (BUTTONS.has(name)) {
      if (close) inButton = Math.max(0, inButton - 1);
      else if (!self) inButton++;
    } else if (KEYCAPS.has(name) && !close && inButton > 0) {
      problems.push({
        line: lineAt(m.index),
        why: `<${name}> on a button face: show the key in the button's tooltip (ShortcutTip)`,
      });
    }
  }
  return problems;
}

const here = fileURLToPath(new URL("..", import.meta.url));
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const problems = treeProblems(here);
  if (problems.length) {
    console.error(`check-keycaps: ${problems.length} key cap(s) on a button face:\n`);
    for (const p of problems) console.error(`  ${p}`);
    console.error(
      '\nui.md "Keyboard keys": key caps live in tooltips, menus, search and the sheet.',
    );
    process.exit(1);
  }
  console.log(`check-keycaps: ok (${sourceFiles(here).length} files)`);
}
