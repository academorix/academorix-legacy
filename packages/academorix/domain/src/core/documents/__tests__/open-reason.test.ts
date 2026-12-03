import { describe, expect, it } from "vitest";

import {
  checkDocumentOpen,
  cleanOpenNote,
  decodeDocumentOpenNote,
  DOCUMENT_OPEN_NOTE_HEADER,
  DOCUMENT_OPEN_NOTE_MAX,
  DOCUMENT_OPEN_REASONS,
  documentKindWords,
  documentOpenLine,
  encodeDocumentOpenNote,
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

/* ACA-3225 p2: the Other note travels in a header (URLs reach logs), percent-encoded UTF-8. */
describe("document open note header", () => {
  it("names the header", () => {
    expect(DOCUMENT_OPEN_NOTE_HEADER).toBe("X-Document-Open-Note");
  });

  it("encodes any language into Latin-1-safe text and back", () => {
    for (const note of [
      "Coach asked for the birth date",
      "ولي الأمر سأل عن الوثيقة",
      "50% done, ok?",
    ]) {
      const raw = encodeDocumentOpenNote(note);
      expect(raw).toMatch(/^[\x21-\x7e]*$/);
      expect(decodeDocumentOpenNote(raw)).toEqual({ ok: true, note });
    }
  });

  it("keeps a lone surrogate from breaking the request", () => {
    expect(() => encodeDocumentOpenNote("a\uD800b")).not.toThrow();
    expect(decodeDocumentOpenNote(encodeDocumentOpenNote("a\uD800b"))).toEqual({
      ok: true,
      note: "a\uFFFDb",
    });
  });

  it("reads no header as no note, and refuses one that is not percent-encoded UTF-8", () => {
    expect(decodeDocumentOpenNote(undefined)).toEqual({ ok: true, note: undefined });
    expect(decodeDocumentOpenNote("")).toEqual({ ok: true, note: undefined });
    expect(decodeDocumentOpenNote("%E0%A4%A")).toEqual({ ok: false });
    expect(decodeDocumentOpenNote("100%")).toEqual({ ok: false });
  });
});
