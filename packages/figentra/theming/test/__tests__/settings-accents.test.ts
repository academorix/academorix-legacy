/*
 * The settings page accents mark a hero (an edge or a glyph), a UI component: each one reaches
 * 3:1 on the page in light and dark (WCAG 1.4.11). Light takes volt-700 for the account accent
 * and amber at 0.64 lightness for money and safety (lead's ruling, 19 Nov 2026; ACA-957).
 */
import { describe, expect, it } from "vitest";

import {
  BRAND_PRIMITIVES as P,
  contrastRatio,
  ROLE_COLOURS,
  SEMANTIC_TOKENS_BY_MODE,
  toOklch,
} from "../../src/index";

const MODES = ["light", "dark"] as const;

describe("settings accents", () => {
  for (const mode of MODES) {
    it(`reach 3:1 on the ${mode} page`, () => {
      const page = toOklch(SEMANTIC_TOKENS_BY_MODE[mode].background!);
      const accents = Object.entries(ROLE_COLOURS[mode]).filter(([n]) =>
        n.startsWith("settings-accent-"),
      );
      expect(accents).toHaveLength(6);
      for (const [name, value] of accents) {
        expect(contrastRatio(toOklch(value), page), name).toBeGreaterThanOrEqual(3);
      }
    });
  }

  it("light uses volt-700 for the account accent, never Volt", () => {
    expect(ROLE_COLOURS.light["settings-accent-account"]).toBe(P["volt-700"]);
    expect(ROLE_COLOURS.light["settings-accent-money"]).not.toBe(P.amber);
  });
});
