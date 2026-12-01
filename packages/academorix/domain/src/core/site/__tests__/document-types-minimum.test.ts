/**
 * The safeguarding minimum of document types (ACA-2708): with the flag `care.safeguardingTypeMinimum`
 * on, a stored `documents.hiddenTypes` can no longer hide the medical form, the photo consent or
 * "Other document", and the server's "switched off" answer follows the same rule. With the flag off
 * (the default read) nothing changes.
 */
import { describe, expect, it } from "vitest";

import {
  hiddenDocumentTypesFrom,
  isDocumentTypeOff,
  isSafeguardingDocumentType,
  offeredDocumentTypes,
  SAFEGUARDING_DOCUMENT_TYPES,
} from "../../people/athletes";

describe("document types: the safeguarding minimum (ACA-2708)", () => {
  it("names the medical form, the photo consent and other", () => {
    expect([...SAFEGUARDING_DOCUMENT_TYPES]).toEqual(["medical_form", "photo_consent", "other"]);
    expect(isSafeguardingDocumentType("medical_form")).toBe(true);
    expect(isSafeguardingDocumentType("passport")).toBe(false);
  });

  it("flag off: a stored medical form or photo consent still hides it, as before", () => {
    const stored = ["medical_form", "photo_consent", "gcc_id"];
    expect(hiddenDocumentTypesFrom(stored)).toEqual(["gcc_id", "medical_form", "photo_consent"]);
    expect(hiddenDocumentTypesFrom(stored, false)).toEqual(hiddenDocumentTypesFrom(stored));
  });

  it("flag on: the minimum is never hidden, whatever is stored", () => {
    const stored = ["medical_form", "photo_consent", "gcc_id", "other"];
    expect(hiddenDocumentTypesFrom(stored, true)).toEqual(["gcc_id"]);
    const offered = offeredDocumentTypes(true, hiddenDocumentTypesFrom(stored, true));
    for (const t of SAFEGUARDING_DOCUMENT_TYPES) expect(offered).toContain(t);
    expect(offered).not.toContain("gcc_id");
  });

  it("flag on with identity documents off still offers the whole minimum", () => {
    const everything = ["passport", "national_id", "emirates_id", "gcc_id", "medical_form"];
    expect(offeredDocumentTypes(false, hiddenDocumentTypesFrom(everything, true))).toEqual([
      "medical_form",
      "photo_consent",
      "other",
    ]);
  });

  it("the server refuses a hidden type, never one of the minimum", () => {
    const stored = ["passport", "medical_form", "photo_consent"];
    expect(isDocumentTypeOff("passport", stored)).toBe(true);
    expect(isDocumentTypeOff("medical_form", stored)).toBe(false);
    expect(isDocumentTypeOff("photo_consent", stored)).toBe(false);
    expect(isDocumentTypeOff("other", ["other"])).toBe(false);
    expect(isDocumentTypeOff("national_id", stored)).toBe(false);
  });

  it("a malformed or empty stored value switches nothing off", () => {
    expect(isDocumentTypeOff("passport", undefined)).toBe(false);
    expect(isDocumentTypeOff("passport", "passport")).toBe(false);
    expect(isDocumentTypeOff("passport", [])).toBe(false);
    expect(isDocumentTypeOff("nope", ["nope"])).toBe(false);
  });
});
