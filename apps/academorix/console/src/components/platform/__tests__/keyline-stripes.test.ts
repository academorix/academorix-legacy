import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";

/*
 * CN-1a (the lead's ruling of 19 Nov 2026, theming-1): the keyline stripes read the accent. The
 * keyline is the key's ledge and the filled count's edge, drawn by the shared theme
 * (packages/figentra/theming); the console never paints with it:
 *
 *   - no `*-keyline` colour class: the console theme has no `--color-keyline`, so such a class draws
 *     nothing (the current-page bars of the rail and the settings lists never showed);
 *   - a stripe in a sample (the branding phone card, the invoice lines) reads `--mark`, the accent's
 *     readable form (3:1 on the page and a card, packages/figentra/theming/__tests__/stripes-mark.test.ts);
 *   - the current page in a navigation list is never a bar on one side: it takes the selected look,
 *     the accent tint with its `--lit-edge` ring and the strong weight (ui.md "Selected / current"),
 *     and an icon-only section adds the corner dot of `SelectedMark`.
 */

const SRC = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, SRC), "utf8");

/** Every console source file, tests left out. */
function sources(): { file: string; text: string }[] {
  return readdirSync(SRC, { recursive: true })
    .map(String)
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.includes("node_modules"))
    .map((file) => ({ file, text: read(file) }));
}

/** A Tailwind colour utility in the keyline, with or without variants. */
const KEYLINE_CLASS =
  /(?:^|[\s"'`:])-?(?:bg|text|border(?:-[xysetblr])?|ring|inset-ring|outline|divide(?:-[xy])?|fill|stroke|from|via|to|decoration|shadow|accent|caret)-keyline\b/;

/** The navigation lists whose current page used the keyline start bar. */
const NAV_LISTS = [
  "components/platform/shell/rail/workspace-rail.tsx",
  "components/platform/shell/rail/section-flyout.tsx",
  "components/platform/settings-window/settings-nav.tsx",
  "components/dashboard/settings/modules/modules-page.tsx",
];

const LIT = [
  "aria-[current=page]:bg-accent-soft",
  "aria-[current=page]:text-accent-soft-foreground",
  "aria-[current=page]:inset-ring",
  "aria-[current=page]:inset-ring-(--lit-edge)",
];

describe("CN-1a: the keyline stripes read the accent", () => {
  it("no console source paints with a keyline colour class", () => {
    const found = sources()
      .filter(({ text }) => KEYLINE_CLASS.test(text))
      .map(({ file }) => file);
    assert.deepEqual(found, []);
  });

  it("no console source draws with the keyline variable", () => {
    const found = sources()
      .filter(({ text }) => text.includes("var(--keyline)"))
      .map(({ file }) => file);
    assert.deepEqual(found, []);
  });

  it("the sample stripes read the mark", () => {
    for (const file of [
      "components/dashboard/settings/branding-editor/phone-samples.tsx",
      "components/website/samples.tsx",
    ])
      assert.match(read(file), /borderInlineStart: "3px solid var\(--mark\)"/, file);
  });

  for (const file of NAV_LISTS)
    it(`${file}: the current page takes the selected look, never a start bar`, () => {
      const text = read(file);
      for (const cls of LIT) assert.ok(text.includes(cls), `${file} lacks ${cls}`);
      assert.doesNotMatch(text, /border-s-2 border-transparent/);
      // The strong weight is the second, non-colour signal (check-selected-ring holds which one wins).
      assert.match(text, /aria-\[current=page\]:font-semibold|current \? "font-semibold!"/);
    });

  it("the two-level strip's current section is lit with the corner mark, never a start bar", () => {
    const text = read("components/platform/shell/rail/two-level-rail.tsx");
    assert.ok(
      text.includes(
        '"bg-accent-soft text-accent-soft-foreground inset-ring inset-ring-(--lit-edge)"',
      ),
    );
    assert.ok(text.includes('<SelectedMark placement="corner" shown={holds} />'));
    assert.doesNotMatch(text, /absolute inset-y-2 start-0 w-0\.5/);
  });
});
