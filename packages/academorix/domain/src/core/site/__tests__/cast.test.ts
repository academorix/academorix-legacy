import { describe, expect, it } from "vitest";

import { CAST_IDS, defaultCastId } from "../cast";

// The default character of a person moved here from `@academorix/ui/person` (hotfix ACA-2850): the
// emails (backend) and the screens read it from one place. The pinned values are what the function
// returned before the move, so no person's face changed.
describe("defaultCastId", () => {
  it("picks the same character the UI package picked before the move", () => {
    expect(defaultCastId("ath_000001")).toBe("char-layla");
    expect(defaultCastId("ath_000002")).toBe("char-zayd");
    expect(defaultCastId("usr_42")).toBe("char-hana");
    expect(defaultCastId("usr_9")).toBe("char-idris");
    expect(defaultCastId("per_0001")).toBe("char-noura");
    expect(defaultCastId("")).toBe("char-musa");
  });

  it("is deterministic and always a shipped head", () => {
    for (let i = 0; i < 200; i++) {
      const id = `ath_${String(i).padStart(6, "0")}`;
      expect(CAST_IDS).toContain(defaultCastId(id));
      expect(defaultCastId(id)).toBe(defaultCastId(id));
    }
  });

  it("uses every head across a roster", () => {
    const seen = new Set(
      Array.from({ length: 200 }, (_, i) => defaultCastId(`ath_${String(i).padStart(6, "0")}`)),
    );
    expect(seen.size).toBe(CAST_IDS.length);
  });
});

describe("CAST_IDS", () => {
  it("is append-only: the heads in their shipped order", () => {
    expect(CAST_IDS).toEqual([
      "char-hana",
      "char-idris",
      "char-layla",
      "char-lina",
      "char-maya",
      "char-musa",
      "char-noura",
      "char-zayd",
    ]);
  });

  it("holds file stems only: lowercase letters, digits and hyphens", () => {
    for (const id of CAST_IDS) expect(id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
  });
});
