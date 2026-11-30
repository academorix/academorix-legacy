import assert from "node:assert/strict";

import { describe, it } from "vitest";

import {
  attachmentsReducer,
  attachmentsToSend,
  turnAttachmentsOf,
  type AttachmentDraft,
} from "../assistant-attachments";
import {
  attachmentChipView,
  attachmentHintVars,
  attachmentNoticeLine,
  attachmentRefusalView,
  attachmentWaitLine,
  sentAttachmentsView,
  turnWithoutAttachmentNames,
  type AttachmentFormat,
} from "../assistant-attachment-view";
import { AI_CAP_MESSAGE } from "../assistant";
import { applyError, newTurn } from "../assistant-turns";

const f: AttachmentFormat = {
  size: (b) => `${Math.round(b / 1024)} KB`,
  percent: (n) => `${n}%`,
};

function chip(key: string, p: Partial<AttachmentDraft> = {}): AttachmentDraft {
  return {
    key,
    name: `${key}.pdf`,
    mime: "application/pdf",
    sizeBytes: 2048,
    state: "uploading",
    progress: 0,
    fileId: null,
    notice: null,
    message: null,
    ...p,
  };
}

const asked = () =>
  newTurn(1, "What does this plan say?", {
    about: { kind: null, label: null },
    capability: null,
    subjectId: null,
  });

describe("attachmentChipView", () => {
  it("says the upload's percent while uploading", () => {
    const v = attachmentChipView(chip("a", { progress: 0.42 }), f);
    assert.equal(v.size, "2 KB");
    assert.deepEqual(v.stateLine, { key: "ai.attach.state.uploading", vars: { percent: "42%" } });
    assert.equal(v.problem, null);
  });

  it("says checking, then ready, with nothing under the chip", () => {
    const scanning = attachmentChipView(chip("a", { state: "scanning", progress: 1 }), f);
    assert.deepEqual(scanning.stateLine, { key: "ai.attach.state.scanning", vars: {} });
    assert.equal(scanning.problem, null);
    const ready = attachmentChipView(chip("a", { state: "ready", fileId: "fil_1" }), f);
    assert.deepEqual(ready.stateLine, { key: "ai.attach.state.ready", vars: {} });
    assert.equal(ready.problem, null);
  });

  it("says Not attached and why for a refused chip, with the server's limits", () => {
    const big = attachmentChipView(chip("a", { state: "failed", notice: "size" }), f);
    assert.deepEqual(big.stateLine, { key: "ai.attach.state.failed", vars: {} });
    assert.deepEqual(big.problem, { key: "ai.attach.notice.size", vars: { size: "10240 KB" } });
    const many = attachmentChipView(chip("b", { state: "failed", notice: "count" }), f);
    assert.deepEqual(many.problem, { key: "ai.attach.notice.count", vars: { count: 5 } });
    const scan = attachmentChipView(chip("c", { state: "failed", notice: "scan" }), f);
    assert.deepEqual(scan.problem, { key: "ai.attach.notice.scan", vars: {} });
    const type = attachmentChipView(chip("d", { state: "failed", notice: "type" }), f);
    assert.deepEqual(type.problem, { key: "ai.attach.notice.type", vars: {} });
  });

  it("shows the server's own words for a failure we have no word for", () => {
    const v = attachmentChipView(
      chip("a", { state: "failed", notice: null, message: "Storage is full." }),
      f,
    );
    assert.deepEqual(v.problem, { text: "Storage is full." });
  });
});

describe("remove before send", () => {
  it("drops a refused chip so Send no longer waits, and only clean ids go", () => {
    let drafts: AttachmentDraft[] = [
      chip("a", { state: "ready", fileId: "fil_1" }),
      chip("b", { state: "failed", notice: "type" }),
    ];
    assert.equal(attachmentsToSend(drafts).blocked, "failed");
    assert.deepEqual(attachmentWaitLine(attachmentsToSend(drafts).blocked, f), {
      key: "ai.attach.wait.failed",
      vars: {},
    });
    drafts = attachmentsReducer(drafts, { t: "remove", key: "b" });
    const send = attachmentsToSend(drafts);
    assert.deepEqual(send, { ids: ["fil_1"], blocked: null });
    assert.equal(attachmentWaitLine(send.blocked, f), null);
  });

  it("drops an upload still running; the line beside Send names the wait", () => {
    let drafts: AttachmentDraft[] = [chip("a", { state: "ready", fileId: "fil_1" }), chip("b")];
    assert.deepEqual(attachmentWaitLine(attachmentsToSend(drafts).blocked, f), {
      key: "ai.attach.wait.busy",
      vars: {},
    });
    drafts = attachmentsReducer(drafts, { t: "remove", key: "b" });
    assert.deepEqual(attachmentsToSend(drafts).ids, ["fil_1"]);
  });

  it("names Search the web while it is on with files", () => {
    const drafts = [chip("a", { state: "ready", fileId: "fil_1" })];
    assert.deepEqual(attachmentWaitLine(attachmentsToSend(drafts, { web: true }).blocked, f), {
      key: "ai.attach.notice.web",
      vars: {},
    });
  });
});

describe("attachmentRefusalView", () => {
  it("shows the consent refusal under the question in our words, as a notice", () => {
    const failed = applyError(
      asked(),
      { code: "assistant_attachment_consent", message: "Needs consent.", open: false },
      0,
    );
    assert.deepEqual(attachmentRefusalView(failed, f), {
      title: "ai.attach.refusedTitle",
      body: { key: "ai.attach.notice.consent", vars: {} },
    });
  });

  it("names the limit for a size or count refusal", () => {
    const big = applyError(
      asked(),
      { code: "assistant_attachment_too_large", message: "", open: false },
      0,
    );
    assert.deepEqual(attachmentRefusalView(big, f)?.body, {
      key: "ai.attach.notice.size",
      vars: { size: "10240 KB" },
    });
    const plan = applyError(
      asked(),
      { code: "assistant_attachments_unavailable", message: "", open: false },
      0,
    );
    assert.deepEqual(attachmentRefusalView(plan, f)?.body, {
      key: "ai.attach.notice.unavailable",
      vars: {},
    });
  });

  it("is null for any other failure and for an answer", () => {
    const cap = applyError(
      asked(),
      { code: "resource_exhausted", message: AI_CAP_MESSAGE, open: false },
      0,
    );
    assert.equal(cap.failure, "cap");
    assert.equal(attachmentRefusalView(cap, f), null);
    assert.equal(attachmentRefusalView({ ...asked(), status: "done" }, f), null);
  });
});

describe("the sent bubble and the hint", () => {
  it("lists the sent files with their sizes, and nothing without files", () => {
    const drafts = [
      chip("a", { state: "ready", fileId: "fil_1", name: "plan.pdf" }),
      chip("b", { state: "ready", fileId: "fil_2", name: "kit.png", mime: "image/png" }),
    ];
    const turn = { ...asked(), attachments: turnAttachmentsOf(drafts) };
    assert.deepEqual(sentAttachmentsView(turn, f), {
      count: 2,
      items: [
        { name: "plan.pdf", mime: "application/pdf", size: "2 KB" },
        { name: "kit.png", mime: "image/png", size: "2 KB" },
      ],
    });
    assert.equal(sentAttachmentsView(asked(), f), null);
  });

  it("keeps the files' names out of what is saved between reloads", () => {
    const turn = {
      ...asked(),
      attachments: [{ name: "plan.pdf", mime: "application/pdf", sizeBytes: 10 }],
    };
    const kept = turnWithoutAttachmentNames(turn);
    assert.equal("attachments" in kept, false);
    assert.equal(JSON.stringify(kept).includes("plan.pdf"), false);
    assert.equal(kept.prompt, turn.prompt);
  });

  it("gives the hint the server's size and count", () => {
    assert.deepEqual(attachmentHintVars(f), { size: "10240 KB", count: 5 });
    assert.deepEqual(attachmentNoticeLine("restricted", f), {
      key: "ai.attach.notice.restricted",
      vars: {},
    });
  });
});
