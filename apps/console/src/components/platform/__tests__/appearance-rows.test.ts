import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { APPEARANCE_ROWS, appearanceChoice } from "../appearance-rows";

// The page itself (React + HeroUI) is not rendered under node:test; its source is read instead.
const view = readFileSync(new URL("../preferences-view.tsx", import.meta.url), "utf8");
// Each page row passes its id as `row="…"` (rendered as `data-row`), in source order.
const rowsInView = [...view.matchAll(/\brow="([^"]+)"/g)].map((m) => m[1]!);

describe("Your settings › Appearance (ACA-2469)", () => {
  it("shows the mode control exactly once", () => {
    assert.equal(rowsInView.filter((id) => id === "mode").length, 1);
    assert.equal(view.match(/ariaLabel=\{t\("theming\.mode\.label"\)\}/g)?.length, 1);
    assert.equal(view.match(/<ModePreview /g)?.length, 1);
  });

  it("puts the rows in the owner's order: mode, colours, text size, density, sidebar", () => {
    assert.deepEqual(rowsInView.slice(0, APPEARANCE_ROWS.length), [...APPEARANCE_ROWS]);
  });

  it("renders the colours and the text size inline, saved through the appearance hook", () => {
    assert.match(view, /<ColourSwatches[\s\S]*?onChange=\{\(v\) => choose\("preset", v\)\}/);
    assert.match(
      view,
      /<ViewSegment<TextSize>[\s\S]*?onChange=\{\(v\) => choose\("textSize", v\)\}/,
    );
    // choose() saves with setAppearance (persisted by ThemeSync's useSaveMyAppearance) and offers Undo.
    assert.match(view, /saveWithUndo\(setAppearance, c\.previous, c\.next, undoCopy\)/);
  });

  it("has no Edit appearance dialog or its trigger", () => {
    assert.doesNotMatch(view, /AppearanceDialog|appearanceOpen|Modal/);
    assert.equal(
      existsSync(new URL("../appearance/appearance-editor.tsx", import.meta.url)),
      false,
    );
  });
});

describe("appearanceChoice", () => {
  it("saves the chosen colour and keeps the previous one for Undo", () => {
    assert.deepEqual(appearanceChoice("preset", "academy", "sky"), {
      next: { preset: "sky" },
      previous: { preset: "academy" },
    });
  });

  it("saves the chosen text size", () => {
    assert.deepEqual(appearanceChoice("textSize", "md", "xl"), {
      next: { textSize: "xl" },
      previous: { textSize: "md" },
    });
  });

  it("saves the mode the same way", () => {
    assert.deepEqual(appearanceChoice("mode", "dark", "system"), {
      next: { mode: "system" },
      previous: { mode: "dark" },
    });
  });

  it("does nothing when the current value is picked again (no save, no toast)", () => {
    assert.equal(appearanceChoice("preset", "mint", "mint"), null);
    assert.equal(appearanceChoice("textSize", "lg", "lg"), null);
  });

  it("calls the save once per real change, and Undo restores the previous value", () => {
    const saved: object[] = [];
    const setAppearance = (patch: object) => saved.push(patch);
    for (const [from, to] of [
      ["md", "lg"],
      ["lg", "lg"],
    ] as const) {
      const c = appearanceChoice("textSize", from, to);
      if (c) setAppearance(c.next);
    }
    assert.deepEqual(saved, [{ textSize: "lg" }]);
    const undo = appearanceChoice("textSize", "md", "lg")!;
    setAppearance(undo.previous);
    assert.deepEqual(saved.at(-1), { textSize: "md" });
  });
});
