import assert from "node:assert/strict";

import { ASSISTANT_ATTACHMENT_MESSAGE, MAX_ASSISTANT_ATTACHMENTS } from "@academorix/domain";
import { describe, it } from "vitest";

import {
  ATTACHMENT_NOTICES,
  admitAttachments,
  attachmentFailure,
  attachmentNoticeKey,
  attachmentNoticeOf,
  attachmentPercent,
  attachmentProblem,
  attachmentRoom,
  attachmentStateKey,
  attachmentWaitKey,
  attachmentsReducer,
  attachmentsToSend,
  turnAttachmentsOf,
  type AttachmentDraft,
} from "../assistant-attachments";
import { applyError, newTurn } from "../assistant-turns";
import { ApiError } from "../../core/errors";
import { UploadsUnavailableError } from "../../platform/files";

const MB = 1024 * 1024;
const pdf = (name = "plan.pdf", size = 200_000) => ({ name, type: "application/pdf", size });
const keyOf = (_f: unknown, i: number) => `k${i}`;

/** One chip in a given state (the reducer's own shape). */
function chip(key: string, p: Partial<AttachmentDraft> = {}): AttachmentDraft {
  return {
    key,
    name: `${key}.pdf`,
    mime: "application/pdf",
    sizeBytes: 1000,
    state: "uploading",
    progress: 0,
    fileId: null,
    notice: null,
    message: null,
    ...p,
  };
}

describe("admitAttachments (the server's type, size and count rule)", () => {
  it("takes PDFs and JPEG / PNG / WebP images", () => {
    const r = admitAttachments(
      [],
      [
        pdf(),
        { name: "a.jpg", type: "image/jpeg", size: 10 },
        { name: "b.webp", type: "", size: 10 },
      ],
      keyOf,
    );
    assert.equal(r.accepted.length, 3);
    assert.deepEqual(
      r.accepted.map((a) => [a.draft.state, a.draft.mime]),
      [
        ["uploading", "application/pdf"],
        ["uploading", "image/jpeg"],
        ["uploading", "image/webp"],
      ],
    );
    assert.equal(r.refused.length, 0);
  });

  it("refuses another type (HEIC, Word) as a failed chip that says why", () => {
    const r = admitAttachments(
      [],
      [
        { name: "photo.heic", type: "image/heic", size: 10 },
        { name: "notes.docx", type: "application/msword", size: 10 },
      ],
      keyOf,
    );
    assert.equal(r.accepted.length, 0);
    assert.deepEqual(
      r.refused.map((d) => [d.name, d.state, d.notice]),
      [
        ["photo.heic", "failed", "type"],
        ["notes.docx", "failed", "type"],
      ],
    );
  });

  it("refuses a file over 10 MB with the size notice", () => {
    const r = admitAttachments([], [pdf("big.pdf", 10 * MB + 1)], keyOf);
    assert.equal(r.refused[0]?.notice, "size");
  });

  it("keeps a question to five files; a failed chip does not count", () => {
    const held = [chip("a"), chip("b"), chip("c"), chip("d"), chip("x", { state: "failed" })];
    const r = admitAttachments(held, [pdf("e.pdf"), pdf("f.pdf")], keyOf);
    assert.equal(held.length - 1 + r.accepted.length, MAX_ASSISTANT_ATTACHMENTS);
    assert.deepEqual(
      r.refused.map((d) => [d.name, d.notice]),
      [["f.pdf", "count"]],
    );
  });
});

describe("attachmentsReducer (chip states)", () => {
  it("moves uploading → scanning → ready with progress", () => {
    let s = attachmentsReducer([], { t: "add", drafts: [chip("a")] });
    s = attachmentsReducer(s, { t: "progress", key: "a", fraction: 0.4 });
    assert.equal(attachmentPercent(s[0]!), 40);
    // Progress never goes back.
    s = attachmentsReducer(s, { t: "progress", key: "a", fraction: 0.2 });
    assert.equal(attachmentPercent(s[0]!), 40);
    s = attachmentsReducer(s, { t: "uploaded", key: "a", fileId: "fil_1", status: "scanning" });
    assert.equal(s[0]?.state, "scanning");
    assert.equal(s[0]?.fileId, "fil_1");
    s = attachmentsReducer(s, { t: "scanned", key: "a", status: "clean" });
    assert.equal(s[0]?.state, "ready");
  });

  it("a reused file is ready at once", () => {
    const s = attachmentsReducer([chip("a")], {
      t: "uploaded",
      key: "a",
      fileId: "fil_1",
      status: "clean",
    });
    assert.equal(s[0]?.state, "ready");
  });

  it("an infected or unscannable file fails with the scan notice", () => {
    for (const status of ["infected", "unscannable"] as const) {
      const s = attachmentsReducer([chip("a", { state: "scanning" })], {
        t: "scanned",
        key: "a",
        status,
      });
      assert.deepEqual([s[0]?.state, s[0]?.notice], ["failed", "scan"]);
    }
  });

  it("a failure with no notice keeps the server's words", () => {
    const s = attachmentsReducer([chip("a")], {
      t: "failed",
      key: "a",
      notice: null,
      message: "The uploaded file doesn't match what was declared",
    });
    assert.equal(s[0]?.message, "The uploaded file doesn't match what was declared");
  });

  it("remove before send drops only that chip; clear drops them all", () => {
    const s = [chip("a"), chip("b", { state: "ready", fileId: "fil_b" })];
    assert.deepEqual(
      attachmentsReducer(s, { t: "remove", key: "a" }).map((d) => d.key),
      ["b"],
    );
    assert.deepEqual(attachmentsReducer(s, { t: "clear" }), []);
  });
});

describe("attachmentsToSend", () => {
  it("waits while a file uploads or is checked", () => {
    assert.equal(attachmentsToSend([chip("a")]).blocked, "busy");
    assert.equal(attachmentsToSend([chip("a", { state: "scanning" })]).blocked, "busy");
  });

  it("holds Send while a refused chip is still there", () => {
    const s = [chip("a", { state: "ready", fileId: "fil_a" }), chip("b", { state: "failed" })];
    assert.deepEqual(attachmentsToSend(s), { ids: [], blocked: "failed" });
  });

  it("sends the clean files' ids, and nothing once a chip was removed", () => {
    const s = [
      chip("a", { state: "ready", fileId: "fil_a" }),
      chip("b", { state: "ready", fileId: "fil_b" }),
    ];
    assert.deepEqual(attachmentsToSend(s), { ids: ["fil_a", "fil_b"], blocked: null });
    const removed = attachmentsReducer(s, { t: "remove", key: "a" });
    assert.deepEqual(attachmentsToSend(removed).ids, ["fil_b"]);
    assert.deepEqual(attachmentsToSend([]), { ids: [], blocked: null });
  });

  it("holds Send while Search the web is on with files attached", () => {
    const s = [chip("a", { state: "ready", fileId: "fil_a" })];
    assert.deepEqual(attachmentsToSend(s, { web: true }), { ids: [], blocked: "web" });
    assert.deepEqual(attachmentsToSend([], { web: true }), { ids: [], blocked: null });
    assert.equal(attachmentWaitKey("web"), "ai.attach.notice.web");
    assert.equal(attachmentWaitKey("busy"), "ai.attach.wait.busy");
    assert.equal(attachmentWaitKey("failed"), "ai.attach.wait.failed");
  });

  it("counts the room left, failed chips aside", () => {
    assert.equal(attachmentRoom([]), MAX_ASSISTANT_ATTACHMENTS);
    const s = [chip("a"), chip("b", { state: "failed" }), chip("c", { state: "ready" })];
    assert.equal(attachmentRoom(s), MAX_ASSISTANT_ATTACHMENTS - 2);
    const full = Array.from({ length: MAX_ASSISTANT_ATTACHMENTS + 1 }, (_, i) => chip(`k${i}`));
    assert.equal(attachmentRoom(full), 0);
  });

  it("the sent bubble carries the ready files' name, type and size only", () => {
    const s = [chip("a", { state: "ready", fileId: "fil_a", sizeBytes: 2048 })];
    assert.deepEqual(turnAttachmentsOf(s), [
      { name: "a.pdf", mime: "application/pdf", sizeBytes: 2048 },
    ]);
  });
});

describe("chip words", () => {
  it("names each state's line", () => {
    assert.equal(attachmentStateKey("uploading"), "ai.attach.state.uploading");
    assert.equal(attachmentStateKey("failed"), "ai.attach.state.failed");
  });

  it("a failed chip says why: our notice, the server's words, else the upload notice", () => {
    assert.equal(attachmentProblem(chip("a")), null);
    assert.equal(attachmentProblem(chip("a", { state: "ready" })), null);
    assert.deepEqual(attachmentProblem(chip("a", { state: "failed", notice: "size" })), {
      notice: "size",
      message: null,
    });
    assert.deepEqual(attachmentProblem(chip("a", { state: "failed", message: "Not a PDF" })), {
      notice: null,
      message: "Not a PDF",
    });
    assert.deepEqual(attachmentProblem(chip("a", { state: "failed" })), {
      notice: "upload",
      message: null,
    });
  });

  it("every notice has its catalogue key", () => {
    for (const n of ATTACHMENT_NOTICES)
      assert.equal(attachmentNoticeKey(n), `ai.attach.notice.${n}`);
  });
});

describe("typed refusals", () => {
  it("maps every server refusal to a notice", () => {
    for (const code of Object.keys(ASSISTANT_ATTACHMENT_MESSAGE)) {
      const n = attachmentNoticeOf(code);
      assert.ok(n && ATTACHMENT_NOTICES.includes(n), code);
    }
    assert.equal(attachmentNoticeOf("assistant_attachment_consent"), "consent");
    assert.equal(attachmentNoticeOf("assistant_attachments_unavailable"), "unavailable");
    assert.equal(attachmentNoticeOf("files_assistant_attachment_type"), "type");
    assert.equal(attachmentNoticeOf("failed_precondition"), null);
    assert.equal(attachmentNoticeOf("toString"), null);
  });

  it("a consent refusal ends the turn with the consent notice and the server's words", () => {
    const t = applyError(
      newTurn(1, "What does this say?", {
        about: { kind: "athlete", label: null },
        capability: null,
        subjectId: null,
      }),
      {
        code: "assistant_attachment_consent",
        message: ASSISTANT_ATTACHMENT_MESSAGE.assistant_attachment_consent,
        open: false,
      },
      0,
    );
    assert.equal(t.status, "failed");
    assert.equal(t.attachmentRefusal, "consent");
  });

  it("another failure carries no attachment notice", () => {
    const t = applyError(
      newTurn(1, "q", { about: { kind: null, label: null }, capability: null, subjectId: null }),
      { code: "resource_exhausted", message: "x", open: false },
      0,
    );
    assert.equal(t.attachmentRefusal ?? null, null);
    assert.equal(t.failure, "rate");
  });

  it("names an upload failure: no scanner here, a known code, the server's words, else retry", () => {
    assert.deepEqual(attachmentFailure(new UploadsUnavailableError()), {
      notice: "scanUnavailable",
      message: null,
    });
    const typed = Object.assign(new ApiError("invalid_argument", "Attach a PDF or an image"), {
      errorCode: "files_assistant_attachment_type",
    });
    assert.deepEqual(attachmentFailure(typed), { notice: "type", message: null });
    assert.deepEqual(attachmentFailure(new ApiError("invalid_argument", "Not a PDF")), {
      notice: null,
      message: "Not a PDF",
    });
    assert.deepEqual(attachmentFailure(new Error("network")), { notice: "upload", message: null });
  });
});
