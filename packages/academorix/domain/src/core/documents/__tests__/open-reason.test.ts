import { describe, expect, it } from "vitest";

import {
  checkDocumentOpen,
  cleanOpenNote,
  DOCUMENT_OPEN_NOTE_MAX,
  DOCUMENT_OPEN_REASONS,
  documentKindWords,
  documentOpenLine,
  isDocumentOpenReason,
} from "../index";

/* ACA-3225: the reason step before staff open a child's document, and the line the family reads. */

describe("document open reason", () => {
  it("knows the board's three reasons, in its order", () => {
    expect(DOCUMENT_OPEN_REASONS).toEqual(["checking_upload", "family_asked", "other"]);
    expect(isDocumentOpenReason("checking_upload")).toBe(true);
    expect(isDocumentOpenReason("just_looking")).toBe(false);
    expect(isDocumentOpenReason(undefined)).toBe(false);
  });

  it("refuses an open without a reason, and Other without a few words", () => {
    expect(checkDocumentOpen(undefined, null)).toMatch(/say why/i);
    expect(checkDocumentOpen("browsing", null)).toMatch(/say why/i);
    expect(checkDocumentOpen("other", null)).toMatch(/few words/i);
    expect(checkDocumentOpen("other", "  \n ok ")).toMatch(/few words/i);
    expect(checkDocumentOpen("other", "Coach asked for the birth date")).toBeNull();
    expect(checkDocumentOpen("checking_upload", null)).toBeNull();
    expect(checkDocumentOpen("family_asked", "")).toBeNull();
  });

  it("cleans and caps the note", () => {
    expect(cleanOpenNote(" a\u0000b​c\n\n d ")).toBe("a b c d");
    expect(cleanOpenNote('say "hi"')).toBe("say 'hi'");
    expect(cleanOpenNote("   ")).toBeUndefined();
    const long = cleanOpenNote("x".repeat(400))!;
    expect([...long].length).toBe(DOCUMENT_OPEN_NOTE_MAX);
    expect(long.endsWith("…")).toBe(true);
  });

  it("builds the family's line from the closed list, never the note alone", () => {
    expect(documentOpenLine("checking_upload", "ignored text", "passport")).toBe(
      "Passport: Checking the upload",
    );
    expect(documentOpenLine("family_asked", null, "medical_form")).toBe(
      "Medical form: The family asked about it",
    );
    expect(documentOpenLine("other", 'Checking the "spelling"\n', "emirates_id")).toBe(
      "Emirates ID: Other reason, in their words: \"Checking the 'spelling'\"",
    );
    expect(documentOpenLine("other", null, "nonsense")).toBe("Document: Other reason");
    expect(documentKindWords("birth_certificate")).toBe("Birth certificate");
  });
});
