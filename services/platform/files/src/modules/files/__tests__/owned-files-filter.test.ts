/**
 * @file owned-files-filter.test.ts
 * @description `removeOwnedFiles`' row filter (ACA-3979 p6), pure: a caller that never sends the
 * narrowing fields gets the exact filter it had before them (staff photo purge and erasure,
 * pickup photos, documents, every other owner); `keepFileIds` and `createdBefore` only ever add an
 * AND; null and empty values count as absent; a bad time is refused.
 *
 * Purpose: pin "existing callers unchanged" without the Encore runtime (the DB-backed half is
 * files' staff-photo-hash-erasure / files suites and development's player-card suite).
 * Boundary: test-only; made-up ids.
 * Runtime: vitest (plain).
 * Governing contract: Linear ACA-3979.
 */
import { describe, expect, it } from "vitest";

import { OwnedFilesTimeError, ownedFilesFilter } from "../functions/owned-files-filter.function";

const owner = { ownerId: "stf_1", purpose: "staff_official_photo" };

describe("ownedFilesFilter (removeOwnedFiles)", () => {
  it("an existing caller (no narrowing field) gets the old filter, unchanged", () => {
    expect(ownedFilesFilter(owner)).toEqual({ ownerId: "stf_1", purpose: "staff_official_photo" });
    expect(ownedFilesFilter({ ...owner, fileIds: ["fil_a", "fil_b"] })).toEqual({
      ownerId: "stf_1",
      purpose: "staff_official_photo",
      id: { $in: ["fil_a", "fil_b"] },
    });
  });

  it("null or empty narrowing fields count as absent (a runtime that sends null changes nothing)", () => {
    for (const extra of [
      { keepFileIds: null, createdBefore: null },
      { keepFileIds: [] },
      { keepFileIds: undefined, createdBefore: undefined },
    ]) {
      expect(ownedFilesFilter({ ...owner, ...extra })).toEqual(owner);
      expect(ownedFilesFilter({ ...owner, fileIds: ["fil_a"], ...extra })).toEqual({
        ...owner,
        id: { $in: ["fil_a"] },
      });
    }
    // fileIds null is "all of the owner's files of that purpose", as absent always was.
    expect(ownedFilesFilter({ ...owner, fileIds: null })).toEqual(owner);
  });

  it("keepFileIds and createdBefore only AND onto the base filter", () => {
    const at = "2026-12-03T07:00:00.000Z";
    expect(
      ownedFilesFilter({
        ownerId: "ath_1",
        purpose: "card_photo",
        keepFileIds: ["fil_new"],
        createdBefore: at,
      }),
    ).toEqual({
      $and: [
        { ownerId: "ath_1", purpose: "card_photo" },
        { id: { $nin: ["fil_new"] } },
        { createdAt: { $lte: new Date(at) } },
      ],
    });
    // With fileIds too, the $in stays in the base and the $nin is a separate AND (never merged).
    expect(
      ownedFilesFilter({
        ownerId: "ath_1",
        purpose: "card_photo",
        fileIds: ["fil_a", "fil_new"],
        keepFileIds: ["fil_new"],
      }),
    ).toEqual({
      $and: [
        { ownerId: "ath_1", purpose: "card_photo", id: { $in: ["fil_a", "fil_new"] } },
        { id: { $nin: ["fil_new"] } },
      ],
    });
  });

  it("a createdBefore that is not a time is refused", () => {
    for (const createdBefore of ["", "yesterday", "2026-13-45"])
      expect(() => ownedFilesFilter({ ...owner, createdBefore })).toThrow(OwnedFilesTimeError);
  });
});
