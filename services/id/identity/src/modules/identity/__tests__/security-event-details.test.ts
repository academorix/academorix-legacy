import { describe, expect, it } from "vitest";

import { isDetailsObject, readDetails } from "../actions/security-event-details";

/*
 * Reading a security event's details on its own (ACA-2640; security-event-details.ts): an object
 * as it is, a jsonb string (a row written before the fix) parsed once, anything else as no
 * details, and never an error.
 */

describe("security event details reader", () => {
  const details = { reason: "organization_sso_required", method: "other", tries: 2, ok: false };

  it("uses an object as it is", () => {
    expect(readDetails(details)).toEqual(details);
    expect(readDetails({})).toEqual({});
  });

  it("parses a row stored as a jsonb string once, into the same object", () => {
    expect(readDetails(JSON.stringify(details))).toEqual(details);
    expect(readDetails("{}")).toEqual({});
    // A string in a string is parsed once only, so it is not an object: no details.
    expect(readDetails(JSON.stringify(JSON.stringify(details)))).toEqual({});
  });

  it("reads anything else as no details, and never throws", () => {
    for (const raw of [
      "not json {",
      "",
      "[1,2]",
      "null",
      "7",
      '"a string"',
      [1, 2],
      [],
      null,
      undefined,
      7,
      true,
    ]) {
      expect(() => readDetails(raw)).not.toThrow();
      expect(readDetails(raw)).toEqual({});
    }
  });

  it("returns a copy, so a caller can't change the row it came from", () => {
    const row = { reason: "wrong_code" };
    const read = readDetails(row);
    read["reason"] = "changed";
    expect(row).toEqual({ reason: "wrong_code" });
  });

  it("knows a plain object from an array, null and a scalar", () => {
    expect(isDetailsObject({ a: 1 })).toBe(true);
    expect(isDetailsObject([])).toBe(false);
    expect(isDetailsObject(null)).toBe(false);
    expect(isDetailsObject("{}")).toBe(false);
    expect(isDetailsObject(1)).toBe(false);
  });
});
