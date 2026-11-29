/**
 * `sport(key).illustration` in `@academorix/domain` names drawings of the brand's illustration
 * set. The domain package does not depend on the brand, so the names are checked here, where
 * both are already dependencies (as with `illustration-set.test.ts`).
 */
import { ILLUSTRATION_NAMES } from "@academorix/brand/illustrations";
import { SPORTS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

describe("sport illustrations", () => {
  it("every sport, surface and format drawing exists in the brand set", () => {
    const names: readonly string[] = ILLUSTRATION_NAMES;
    for (const { key, illustration } of Object.values(SPORTS)) {
      const drawings = [
        illustration.sport,
        illustration.surface,
        ...Object.values(illustration.formats ?? {}),
      ].filter((n): n is NonNullable<typeof n> => Boolean(n));
      for (const name of drawings) expect(names, key).toContain(name);
    }
  });

  it("no sport or surface drawing is left without a sport", () => {
    const used = new Set<string | null>(
      Object.values(SPORTS).flatMap(({ illustration: i }) => [
        i.sport,
        i.surface,
        ...Object.values(i.formats ?? {}),
      ]),
    );
    const drawn = ILLUSTRATION_NAMES.filter((n) => /^(sport|surface)-/.test(n));
    expect(drawn.filter((n) => !used.has(n))).toEqual([]);
  });
});
