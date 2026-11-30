#!/usr/bin/env node
/*
 * The Website editor follows the canvas boards (owner, 15 Nov: 100%, no shifting). This pins the
 * pieces that make it so, so a later edit cannot quietly put the shared look back:
 *   - the tabs, the segments and every drawer come from editor-bits.tsx (the board's underline tabs,
 *     bordered groups with a tinted chosen item, the stacked drawer header with its crumb);
 *   - the editor's own corner and field scale lives in editor-theme.css, scoped to the editor, its
 *     drawers and its dialogs, never global;
 *   - no class that the console does not define (`type-h4`, `rounded-surface`, `rounded-control`), and no
 *     `font-*` utility that a `type-*` utility silently beats.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { test } from "node:test";

const root = new URL("../../src/components/website/", import.meta.url);
const files = (dir = root, base = "") =>
  readdirSync(dir).flatMap((f) => {
    const url = new URL(f + (statSync(new URL(f, dir)).isDirectory() ? "/" : ""), dir);
    return f.endsWith("/") || statSync(url).isDirectory()
      ? files(url, `${base}${f}/`)
      : f.endsWith(".tsx")
        ? [`${base}${f}`]
        : [];
  });
const read = (p) => readFileSync(new URL(p, root), "utf8");
const all = files();

test("no website screen draws a ViewSegment or a ResourceDrawer: the board's pieces are used", () => {
  for (const f of all) {
    const t = read(f);
    assert.doesNotMatch(t, /<ViewSegment\b/, `${f} draws a pill segment`);
    assert.doesNotMatch(t, /<ResourceDrawer\b/, `${f} draws the shared drawer header`);
  }
});

test("every drawer's header is the board's: back, a crumb over the title, width and close", () => {
  const bits = read("editor-bits.tsx");
  assert.match(bits, /export function EditorDrawer/);
  assert.match(bits, /data-editor-drawer/);
  assert.match(bits, /console\.website\.drawer\.position/);
  assert.match(bits, /export function EditorSegment/);
  assert.match(bits, /export function EditorTabs/);
  assert.match(bits, /variant="secondary"/);
  // The history is a tab of the editor's docked aside since the work-surface rule (16 Nov), no
  // longer a drawer; website-focus.test.mjs pins that.
  for (const f of ["settings-drawer.tsx", "words-drawer.tsx", "forms-settings.tsx"])
    assert.match(read(f), /<EditorDrawer\b/, `${f} lacks the board's drawer`);
});

test("the editor's corner and field scale is scoped, never global", () => {
  const css = read("editor-theme.css");
  assert.match(css, /\[data-testid="website-editor"\]/);
  assert.match(css, /\[data-overlay-floating\]:has\(\[data-editor-drawer\]\)/);
  assert.match(css, /\[data-editor-modal\]/);
  assert.match(css, /--field-radius: 0\.25rem/);
  // Nothing lives on :root, body or html: the corner roles (`rounded-control`, `rounded-surface`)
  // are declared once in styles.css, no variable is born in the editor's sheet.
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(bare, /^(body|html|:root)/m);
  const app = readFileSync(new URL("../../src/styles/styles.css", import.meta.url), "utf8");
  assert.match(app, /--radius-control: 4px;[\s\S]*--radius-surface: 6px;/);
});

test("no class the console does not define, and no weight a type-* utility beats", () => {
  for (const f of all) {
    const t = read(f);
    assert.doesNotMatch(t, /\btype-h4\b|rounded-\(--r-/, `${f} uses an undefined class`);
    for (const m of t.matchAll(/"[^"\n]*"/g)) {
      const s = m[0];
      if (!/\btype-(small|caption|body|body-lg|label|h[1-3]|data)\b/.test(s)) continue;
      assert.doesNotMatch(
        s,
        /(^|[\s"])font-(mono|semibold|medium|bold|normal)(?![\w!-])/,
        `${f}: ${s} needs the important form (font-x!), the type utility sets the whole font`,
      );
    }
  }
});

test("the chosen row in the editor lists is the accent tint plus a mark, 4 px apart (ui.md: stacked items never touch, selected never looks like hover)", () => {
  // The audit of 16 Nov: ui.md wins over the board's 2 px gap and tint-only row.
  const list = read("section-list.tsx");
  assert.match(list, /gap-1 p-1\.5/);
  assert.match(list, /ROW_ON = "bg-accent-soft hover:bg-accent-soft"/);
  assert.match(list, /data-selected-mark/, "the selected row draws its mark");
  assert.doesNotMatch(list, /gap-0\.5 p-1\.5/);
  assert.match(read("pages-tab.tsx"), /gap-1 p-1\.5/);
  assert.match(read("settings-drawer.tsx"), /gap-1 p-1\.5/);
});

test("a drawer of the editor and the widget set-up is flush and square, and its footer buttons follow the board", () => {
  const css = read("editor-theme.css");
  assert.match(
    css,
    /\[data-overlay-floating\]:has\(\[data-editor-drawer\]\) \{[^}]*border-radius: 0/,
  );
  const setup = read("widgets/setup-drawer.tsx");
  assert.match(setup, /data-editor-drawer/);
  // Cancel is the board's quiet button, Back its outlined one.
  assert.match(setup, /variant="outline" onPress=\{\(\) => go\(step - 1\)\}/);
});

// The chosen card's edge follows ui.md "Selected / current" (owner test 27 Nov 2026), which replaced
// the board's 2 px mark edge: the accent-soft fill with ONE 1 px edge in the accent tint, never --mark.
test("the widget set-up's picture cards are the board's: field fill, 4 px corners, a 1 px accent-tint edge", () => {
  const cards = read("widgets/picture-choices.tsx");
  assert.match(cards, /rounded-control border border-field-border bg-field-background/);
  assert.match(
    cards,
    /data-\[selected=true\]:border-\(--lit-edge\) data-\[selected=true\]:bg-accent-soft/,
  );
  assert.doesNotMatch(cards, /--mark|border-mark|data-\[selected=true\]:shadow-/);
});

test("the sessions list answers at most 93 days, so the trial pickers ask for 90", () => {
  for (const f of ["live-items.tsx", "widgets/setup-steps.tsx"])
    assert.match(read(f), /const TRIAL_WINDOW_DAYS = 90;/, `${f} asks for more than the API gives`);
});
