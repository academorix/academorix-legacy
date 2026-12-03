/**
 * @file owner-signed.test.ts
 * @description Purpose: ACA-3992, an injury's scan / photo (`medical_media`) attached to a
 * timeline entry is never signed by the generic download route: only medical's own profile read
 * signs it (read reason, `record.viewed`, the family's Who viewed). Until attached, the upload is
 * not sealed (its uploader's own preview); other purposes are untouched.
 * Boundary: plain Vitest, no Encore runtime and no database.
 * Runtime: node (services).
 * Governing contract: Linear ACA-3992; functions/owner-signed.function.ts.
 */
import { describe, expect, it } from "vitest";

import {
  OWNER_SIGNED_ONCE_ATTACHED,
  signedOnlyByItsOwner,
} from "../functions/owner-signed.function";

describe("files signed only through their owner (ACA-3992)", () => {
  it("seals a medical scan once medical attached it", () => {
    expect(signedOnlyByItsOwner({ purpose: "medical_media", ownerId: "ent_1" })).toBe(true);
  });

  it("leaves the unattached upload to its uploader's preview", () => {
    expect(signedOnlyByItsOwner({ purpose: "medical_media", ownerId: null })).toBe(false);
  });

  it("leaves every other purpose to its own rules", () => {
    for (const purpose of ["document", "incident_attachment", "profile_photo", "card_photo"])
      expect(signedOnlyByItsOwner({ purpose, ownerId: "own_1" })).toBe(false);
    expect([...OWNER_SIGNED_ONCE_ATTACHED]).toEqual(["medical_media"]);
  });
});
