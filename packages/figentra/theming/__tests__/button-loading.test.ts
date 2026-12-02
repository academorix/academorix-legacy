import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/*
 * ACA-3100: a loading button keeps its width, the spinner takes the label's place (never drawn over a visible label,
 * never beside it), and the label stays the accessible name. HeroUI v3's `isPending` draws nothing, so the console's
 * loading look is these rules in the generated roles sheet, one place for every variant (primary, secondary,
 * tertiary, outline, ghost, danger, danger-soft, icon-only). React Aria names a pending button from its own content
 * (`aria-labelledby` = the button), so the label must stay in the accessibility tree: it is hidden from sight with
 * `opacity` / `-webkit-text-fill-color`, never `display: none` or `visibility: hidden`.
 */
const roles = readFileSync(new URL("../assets/css/roles.css", import.meta.url), "utf8");
const sheets = ["controls.css", "controls-rows.css"].map((f) =>
  readFileSync(new URL(`../assets/css/${f}`, import.meta.url), "utf8"),
);

/** Innermost rules (selector, body) of a sheet; @media and @layer wrappers are skipped. */
const rulesOf = (css: string) =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selector: m[1]!.replace(/\/\*[\s\S]*?\*\//g, "").trim(),
    body: m[2]!,
  }));
const rules = rulesOf(roles);
const one = (selector: string) => {
  const found = rules.filter((r) => r.selector === selector);
  expect(found.length, selector).toBeGreaterThan(0);
  return found.map((r) => r.body).join("\n");
};

const VARIANTS = [
  "primary",
  "secondary",
  "tertiary",
  "outline",
  "ghost",
  "danger",
  "danger-soft",
] as const;
/** Declarations that would change a button's box while it loads. */
const SIZE_CHANGING =
  /(^|[\s;])(width|min-width|max-width|padding[\w-]*|gap|display|font-size|letter-spacing|flex[\w-]*)\s*:/;

describe("a loading button keeps its width and shows the spinner in place of the label (ACA-3100)", () => {
  it("the label stays in the layout and the accessible name, unpainted", () => {
    expect(one(".button[data-pending]")).toMatch(/-webkit-text-fill-color:\s*transparent;/);
    expect(one(".button[data-pending] > :not(.spinner)")).toMatch(/opacity:\s*0;/);
    for (const r of rules.filter((x) => x.selector.includes("[data-pending]"))) {
      expect(r.body, r.selector).not.toMatch(/display:\s*none/);
      expect(r.body, r.selector).not.toMatch(/visibility:\s*hidden/);
      // No text of its own in place of the label: the spinner is drawn, the name stays the label.
      expect(r.body, r.selector).not.toMatch(/content:\s*"[^"]/);
    }
  });

  it("the drawn spinner is centred over the label, not a flex item beside it", () => {
    const spinner = one(".button[data-pending]:not(:has(> .spinner))::before");
    expect(spinner).toMatch(/position:\s*absolute;/);
    expect(spinner).toMatch(/inset:\s*0;/);
    expect(spinner).toMatch(/margin:\s*auto;/);
    expect(spinner).not.toMatch(/flex:\s*none/);
    // It takes the label's own colour, so it reads on every variant's fill.
    expect(spinner).toMatch(/border:\s*2px solid currentColor;/);
  });

  it("a spinner the button already holds is centred the same way: one loader, never two", () => {
    expect(one(".button[data-pending] > .spinner")).toMatch(
      /position:\s*absolute;[\s\S]*inset:\s*0;[\s\S]*margin:\s*auto;/,
    );
    expect(roles).not.toContain(
      ".button--icon-only[data-pending] > :not(.spinner) {\n    display: none;",
    );
  });

  it.each(VARIANTS)("the %s variant: no loading rule changes its box", (variant) => {
    for (const css of [roles, ...sheets]) {
      for (const r of rulesOf(css).filter((x) => /data-pending/.test(x.selector))) {
        const generic = !/button--/.test(r.selector);
        if (!generic && !r.selector.includes(`button--${variant}`)) continue;
        // The spinner itself is out of flow: its own size never reaches the button's box.
        if (/position:\s*absolute;/.test(r.body)) continue;
        expect(r.body, r.selector).not.toMatch(SIZE_CHANGING);
      }
    }
  });

  it("not loading: no rule hides the label or draws a spinner", () => {
    for (const r of rules.filter((x) =>
      /-webkit-text-fill-color|button-pending-spin/.test(x.body),
    )) {
      if (r.selector.startsWith("@keyframes") || r.selector === "to") continue;
      expect(r.selector).toContain("[data-pending]");
    }
  });
});
