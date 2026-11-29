import { describe, expect, it } from "vitest";

import {
  InvalidInputError,
  parseCursor,
  parseId,
  parseIsoDate,
  parseIsoDateTime,
  requireMaxLength,
} from "../ids";

describe("boundary parsers", () => {
  it("rejects bad ids, dates, timestamps, cursors and long strings as InvalidInputError", () => {
    expect(() => parseId("season", "A".repeat(500))).toThrow(InvalidInputError);
    expect(() => parseIsoDate("e2e")).toThrow(InvalidInputError);
    expect(() => parseIsoDate("2026-02-30")).toThrow(InvalidInputError);
    expect(parseIsoDate("2026-02-28")).toBe("2026-02-28");
    expect(() => parseIsoDateTime("much later")).toThrow(InvalidInputError);
    expect(() => parseIsoDateTime("2026-13-01T10:00:00Z")).toThrow(InvalidInputError);
    expect(parseIsoDateTime("2026-09-01T10:00:00.000Z")).toBe("2026-09-01T10:00:00.000Z");
    expect(() => parseCursor("x".repeat(600))).toThrow(InvalidInputError);
    expect(parseCursor("")).toBeUndefined();
    expect(() => requireMaxLength("abcd", 3, "name")).toThrow(InvalidInputError);
  });
});
