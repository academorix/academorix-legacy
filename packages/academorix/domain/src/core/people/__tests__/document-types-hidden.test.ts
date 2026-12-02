import { describe, expect, it } from "vitest";

import {
  defaultDocumentType,
  DOCUMENT_TYPES,
  hiddenDocumentTypesFrom,
  HIDEABLE_DOCUMENT_TYPES,
  offeredDocumentTypes,
} from "../athletes";

describe("hiding document types (HARDCODED-SCAN-PLAN move 9)", () => {
  it("nothing hidden offers what it offered before", () => {
    expect(offeredDocumentTypes(true)).toEqual(Object.keys(DOCUMENT_TYPES));
    expect(offeredDocumentTypes(false)).toEqual(["medical_form", "photo_consent", "other"]);
    expect(offeredDocumentTypes(true, [])).toEqual(offeredDocumentTypes(true));
  });

  it("a hidden type is not offered; the rest keep their order", () => {
    expect(offeredDocumentTypes(true, ["gcc_id", "emirates_id"])).toEqual([
      "passport",
      "national_id",
      "medical_form",
      "birth_certificate",
      "photo_consent",
      "other",
    ]);
  });

  it("other can never be hidden, so the list is never empty", () => {
    expect(HIDEABLE_DOCUMENT_TYPES).not.toContain("other");
    const all = [...HIDEABLE_DOCUMENT_TYPES];
    expect(offeredDocumentTypes(true, all)).toEqual(["other"]);
    expect(offeredDocumentTypes(true, [...all, "other"])).toEqual(["other"]);
  });

  it("unknown or malformed stored values hide nothing", () => {
    expect(hiddenDocumentTypesFrom(["nope", 3, null])).toEqual([]);
    expect(hiddenDocumentTypesFrom("passport")).toEqual([]);
    expect(hiddenDocumentTypesFrom(undefined)).toEqual([]);
    expect(hiddenDocumentTypesFrom(["passport", "passport"])).toEqual(["passport"]);
  });

  it("a new record starts as the first type offered", () => {
    expect(defaultDocumentType(offeredDocumentTypes(true))).toBe("passport");
    expect(defaultDocumentType(offeredDocumentTypes(false))).toBe("medical_form");
    expect(defaultDocumentType(offeredDocumentTypes(true, ["passport"]))).toBe("national_id");
    expect(defaultDocumentType([])).toBe("other");
  });
});
