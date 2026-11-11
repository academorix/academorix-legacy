/**
 * `sport(key).illustration` in `@academorix/domain` names drawings of the brand's illustration
 * set. The domain package does not depend on the brand, so the names are checked here, where
 * both are already dependencies (as with `illustration-set.test.ts`).
 */
import { ILLUSTRATION_NAMES } from "@academorix/brand/illustrations";
import { SPORTS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

describe("sport illustrations", () => {
  it("every sport and format drawing exists in the brand set", () => {
    const names: readonly string[] = ILLUSTRATION_NAMES;
    for (const { key, illustration } of Object.values(SPORTS)) {
      expect(names, key).toContain(illustration.sport);
      for (const name of Object.values(illustration.formats ?? {}))
        expect(names, key).toContain(name);
    }
  });

  it("no sport drawing is left without a sport", () => {
    const used = new Set<string | null>(
      Object.values(SPORTS).flatMap(({ illustration: i }) => [
        i.sport,
        ...Object.values(i.formats ?? {}),
      ]),
    );
    const drawn = ILLUSTRATION_NAMES.filter((n) => n.startsWith("sport-"));
    expect(drawn.filter((n) => !used.has(n))).toEqual([]);
  });
});
