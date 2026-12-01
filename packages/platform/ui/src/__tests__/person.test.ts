import {
  CAST_IDS as domainCastIds,
  defaultCastId as domainDefaultCastId,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { CAST_IDS, castImageUrl, defaultCastId, isShippedCast } from "../core/person";

// The cast data is pure and lives in `@academorix/domain` (the backend's emails read it there, with no
// UI import); this path re-exports it for the screens. One definition, never a copy.
describe("cast data", () => {
  it("is the domain's, re-exported: the same list and the same function", () => {
    expect(CAST_IDS).toBe(domainCastIds);
    expect(defaultCastId).toBe(domainDefaultCastId);
  });

  it("every default head is a shipped head with an image address", () => {
    for (const id of ["ath_000001", "usr_42", "per_0001"]) {
      const head = defaultCastId(id);
      expect(isShippedCast(head)).toBe(true);
      expect(castImageUrl(head)).toBe(`/cast/${head}.webp`);
    }
  });
});
