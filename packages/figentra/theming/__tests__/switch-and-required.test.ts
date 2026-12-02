import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/*
 * ACA-2627 (owner review 28 Nov 2026): the switch and the required mark, as the Brand System's
 * "Switch" page and ui.md 5g.6 draw them. Reads css/controls-rows.css without its comments.
 */
const css = readFileSync(
  new URL("../assets/css/controls-rows.css", import.meta.url),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");
const block = (selector: RegExp): string => {
  const m = css.match(new RegExp(`${selector.source}\\s*\\{([^}]*)\\}`));
  return m?.[1] ?? "";
};

describe("switch", () => {
  it("off: a 1.5 px field-border edge round the track", () => {
    expect(block(/\n {2}\.switch__control/)).toMatch(
      /--tw-shadow: inset 0 0 0 1\.5px var\(--field-border\);/,
    );
  });

  it("on: the accent fill keeps a dark keyline", () => {
    expect(
      block(/\.switch:is\(\[aria-checked="true"\], \[data-selected="true"\]\) \.switch__control/),
    ).toMatch(/--tw-shadow: inset 0 0 0 1\.5px var\(--key-edge\);/);
  });

  it("the knob is the plain knob colour with no ring or shadow of its own", () => {
    const knob = block(
      /\.switch__thumb,\s*\.switch:is\(\[aria-checked="true"\], \[data-selected="true"\]\) \.switch__thumb/,
    );
    expect(knob).toMatch(/background-color: var\(--knob\);/);
    expect(knob).toMatch(/box-shadow: none;/);
    expect(css).not.toMatch(/\.switch__thumb\s*\{[^}]*inset 0 0 0 1\.5px/);
  });
});

describe("required fields", () => {
  it("carry no asterisk", () => {
    const rule = block(/\.label--required::after,\s*\[data-required="true"\] > \.label::after/);
    expect(rule).toMatch(/content: none;/);
  });
});
