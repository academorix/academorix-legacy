import { describe, expect, it } from "vitest";

import { boostImageKeyOf } from "../actions/boost-picture-key";

/*
 * The id-kind rule of a Boost draft's picture (ACA-2630): a malformed key or another kind of id is
 * invalid input before any lookup; a well-formed `img_…` key goes on to the lookup (not in this
 * academy's media: picture_missing, checked by the Encore suite). Pure.
 */

describe("boostImageKeyOf", () => {
  it("reads absent, null and empty as no picture", () => {
    for (const v of [undefined, null, ""]) expect(boostImageKeyOf(v)).toEqual({ kind: "none" });
  });

  it("passes a well-formed media key on to the lookup", () => {
    expect(boostImageKeyOf("img_abcdefghijklmnop")).toEqual({
      kind: "key",
      key: "img_abcdefghijklmnop",
    });
    expect(boostImageKeyOf("img_AB-cd_12")).toEqual({ kind: "key", key: "img_AB-cd_12" });
  });

  it("refuses another kind of id, even a well-formed site key (a staff photo)", () => {
    for (const v of ["stf_0000000001", "ath_0000000001", "usr_abcdefghij", "file_abcdefghij"])
      expect(boostImageKeyOf(v)).toEqual({ kind: "invalid" });
  });

  it("refuses a malformed key and a value that is not a string", () => {
    for (const v of [
      "img_",
      "img_short",
      `img_${"a".repeat(41)}`,
      "img_has space1",
      "img_../../etc",
      " img_abcdefghijkl",
      123,
      true,
      {},
      ["img_abcdefghijklmnop"],
    ])
      expect(boostImageKeyOf(v)).toEqual({ kind: "invalid" });
  });
});
