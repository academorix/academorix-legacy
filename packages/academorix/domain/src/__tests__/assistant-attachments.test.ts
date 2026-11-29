import { describe, expect, it } from "vitest";

import {
  ASSISTANT_ATTACHMENT_MESSAGE,
  ASSISTANT_ATTACHMENT_PURPOSE,
  CARE_SERVICE_FILE_PURPOSES,
  SPECIAL_CATEGORY_FILE_PURPOSES,
  assistantAttachmentProblem,
  assistantAttachmentVerdict,
  attachmentConsentRefusal,
  attachmentIdsOf,
  type AttachmentFileFacts,
} from "../assistant-attachments";

const me = "usr_me";
const clean: AttachmentFileFacts = {
  purpose: ASSISTANT_ATTACHMENT_PURPOSE,
  ownerId: null,
  uploadedBy: me,
  status: "clean",
  mime: "application/pdf",
  sizeBytes: 120_000,
  matchesRestricted: false,
};

describe("assistant attachments (ACA-1513)", () => {
  it("a clean image or PDF the caller uploaded for the assistant may be sent", () => {
    expect(assistantAttachmentVerdict(clean, me)).toBeNull();
    expect(assistantAttachmentVerdict({ ...clean, mime: "image/webp" }, me)).toBeNull();
  });

  it("someone else's file, or none, is not found (nothing says it exists)", () => {
    expect(assistantAttachmentVerdict(null, me)).toBe("assistant_attachment_not_found");
    expect(assistantAttachmentVerdict({ ...clean, uploadedBy: "usr_other" }, me)).toBe(
      "assistant_attachment_not_found",
    );
  });

  it("a care-service file is restricted, whatever its scan says", () => {
    for (const purpose of CARE_SERVICE_FILE_PURPOSES)
      expect(assistantAttachmentVerdict({ ...clean, purpose }, me)).toBe(
        "assistant_attachment_restricted",
      );
  });

  it("a special-category file (medical, safeguarding, injury) is restricted", () => {
    for (const purpose of SPECIAL_CATEGORY_FILE_PURPOSES)
      expect(assistantAttachmentVerdict({ ...clean, purpose }, me)).toBe(
        "assistant_attachment_restricted",
      );
    // The same bytes as an academy's care / special file, uploaded again as an attachment.
    expect(assistantAttachmentVerdict({ ...clean, matchesRestricted: true }, me)).toBe(
      "assistant_attachment_restricted",
    );
  });

  it("any other purpose, or a file attached to a record, is restricted", () => {
    expect(assistantAttachmentVerdict({ ...clean, purpose: "profile_photo" }, me)).toBe(
      "assistant_attachment_restricted",
    );
    expect(assistantAttachmentVerdict({ ...clean, ownerId: "rec_1" }, me)).toBe(
      "assistant_attachment_restricted",
    );
  });

  it("a file not scanned clean is not ready", () => {
    for (const status of ["pending", "scanning", "infected", "unscannable", "removing"])
      expect(assistantAttachmentVerdict({ ...clean, status }, me)).toBe(
        "assistant_attachment_not_ready",
      );
  });

  it("type and size follow the document slot (no HEIC, at most 10 MB)", () => {
    expect(assistantAttachmentProblem({ mime: "image/heic", sizeBytes: 10 })).toBe(
      "assistant_attachment_type",
    );
    expect(assistantAttachmentProblem({ mime: "text/plain", sizeBytes: 10 })).toBe(
      "assistant_attachment_type",
    );
    expect(assistantAttachmentProblem({ mime: "image/png", sizeBytes: 10 * 1024 * 1024 + 1 })).toBe(
      "assistant_attachment_too_large",
    );
    expect(assistantAttachmentProblem({ mime: "image/png", sizeBytes: 10 * 1024 * 1024 })).toBe(
      null,
    );
  });

  it("a question carries at most five distinct file ids", () => {
    expect(attachmentIdsOf(undefined)).toEqual({ ok: true, ids: [] });
    expect(attachmentIdsOf(["fil_a", "fil_a", "fil_b"])).toEqual({
      ok: true,
      ids: ["fil_a", "fil_b"],
    });
    expect(attachmentIdsOf(["fil_1", "fil_2", "fil_3", "fil_4", "fil_5", "fil_6"])).toEqual({
      ok: false,
      code: "assistant_attachment_too_many",
    });
    expect(attachmentIdsOf(["ath_1"])).toEqual({
      ok: false,
      code: "assistant_attachment_not_found",
    });
    expect(attachmentIdsOf("fil_1")).toEqual({ ok: false, code: "assistant_attachment_not_found" });
  });

  it("every child the question is about needs an AI yes", () => {
    expect(attachmentConsentRefusal([], new Set())).toBeNull();
    expect(attachmentConsentRefusal(["ath_1"], new Set(["ath_1"]))).toBeNull();
    expect(attachmentConsentRefusal(["ath_1", "ath_2"], new Set(["ath_1"]))).toBe(
      "assistant_attachment_consent",
    );
  });

  it("every refusal has its sentence", () => {
    for (const m of Object.values(ASSISTANT_ATTACHMENT_MESSAGE))
      expect(m.length).toBeGreaterThan(10);
  });
});
