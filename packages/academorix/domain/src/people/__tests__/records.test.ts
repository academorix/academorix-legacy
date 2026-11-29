import { describe, expect, it } from "vitest";

import {
  formatDisplayId,
  isRecordType,
  mentionedUserIds,
  parseDisplayId,
  RECORD_TYPES,
  recordTypeOf,
} from "../records";

describe("record display ids", () => {
  it("formats and parses round-trip, case- and space-insensitively", () => {
    expect(formatDisplayId("athlete", 123)).toBe("ATH-000123");
    expect(formatDisplayId("staff", 1_234_567)).toBe("STF-1234567");
    expect(parseDisplayId(" ath-000123 ")).toEqual({ type: "athlete", seq: 123 });
    expect(parseDisplayId("SES-7")).toEqual({ type: "session", seq: 7 });
    expect(parseDisplayId("BRD-000042")).toEqual({ type: "board", seq: 42 });
    expect(formatDisplayId("guardian", 7)).toBe("GRD-000007");
    expect(parseDisplayId("grd-000007")).toEqual({ type: "guardian", seq: 7 });
  });

  it("rejects anything else", () => {
    for (const s of ["ATH-0", "XYZ-000001", "ATH000123", "ath_01abc", "ATH-12a", ""])
      expect(parseDisplayId(s)).toBeNull();
  });

  it("maps public ids to their record type by prefix (a session is an event)", () => {
    expect(recordTypeOf("ath_01abc")).toBe("athlete");
    expect(recordTypeOf("evt_01abc")).toBe("session");
    expect(recordTypeOf("stf_01abc")).toBe("staff");
    expect(recordTypeOf("brd_01abc")).toBe("board");
    // A guardian's record is their user id (12.28).
    expect(recordTypeOf("usr_01abc")).toBe("guardian");
    expect(recordTypeOf("per_01abc")).toBeNull();
    expect(recordTypeOf("sgr_01abc")).toBeNull();
  });

  it("knows the guardian record type", () => {
    expect(isRecordType("guardian")).toBe(true);
    expect(RECORD_TYPES.guardian).toEqual({ kind: "user", code: "GRD" });
    expect(isRecordType("guardian_link")).toBe(false);
  });
});

describe("mentions", () => {
  it("reads the composer's mention tokens, once each", () => {
    expect(
      mentionedUserIds("Hi @[Reem K](usr_01a) and @[Farah](usr_02b), cc @[Reem K](usr_01a)"),
    ).toEqual(["usr_01a", "usr_02b"]);
    expect(mentionedUserIds("mail me @ reem or @[x](ath_1)")).toEqual([]);
  });
});
