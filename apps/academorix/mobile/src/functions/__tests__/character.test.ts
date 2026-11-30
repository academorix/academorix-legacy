import { describe, expect, it } from "vitest";

import { characterPickerStatus, needsAskAgain, pickerChildId } from "../character.function";

const base = {
  available: true,
  online: true,
  loading: false,
  saving: false,
  failed: false,
  optionCount: 4,
};

describe("characterPickerStatus", () => {
  it("is unavailable until the character set exists, whatever else is true", () => {
    expect(characterPickerStatus({ ...base, available: false, online: false })).toBe("unavailable");
  });
  it("orders offline, failed, loading, saving, none", () => {
    expect(characterPickerStatus({ ...base, online: false, failed: true })).toBe("offline");
    expect(characterPickerStatus({ ...base, failed: true, loading: true })).toBe("failed");
    expect(characterPickerStatus({ ...base, loading: true, saving: true })).toBe("loading");
    expect(characterPickerStatus({ ...base, saving: true })).toBe("saving");
    expect(characterPickerStatus({ ...base, optionCount: 0 })).toBe("none");
    expect(characterPickerStatus(base)).toBe("ready");
  });
});

describe("pickerChildId", () => {
  const kids = [
    { id: "a", character: "k1" },
    { id: "b", character: null },
  ];
  it("keeps a valid selection", () => expect(pickerChildId(kids, "a")).toBe("a"));
  it("falls to the first child without a character", () =>
    expect(pickerChildId(kids, null)).toBe("b"));
  it("falls to the first child when all are picked, and to null with none", () => {
    expect(pickerChildId([{ id: "a", character: "k1" }], "zzz")).toBe("a");
    expect(pickerChildId([], null)).toBeNull();
  });
});

describe("needsAskAgain", () => {
  it("asks only when a stored character would be replaced", () => {
    expect(needsAskAgain(null, "k1")).toBe(false);
    expect(needsAskAgain("k1", "k1")).toBe(false);
    expect(needsAskAgain("k1", "k2")).toBe(true);
    expect(needsAskAgain("k1", null)).toBe(true);
  });
});
