import assert from "node:assert/strict";
import { test } from "node:test";

import {
  admitAttachments,
  attachmentChipView,
  attachmentRefusalView,
  applyError,
  newTurn,
} from "@academorix/api";

import {
  ATTACH_ACCEPT,
  consoleAttachmentFormat,
  outsideAccept,
  type NumberFormat,
} from "../attachments-model.ts";

/** A formatter that writes what it was asked, so the options are visible in the result. */
const calls: { n: number; o?: Intl.NumberFormatOptions }[] = [];
const fmt: NumberFormat = (n, o) => {
  calls.push({ n, o });
  return `${n}|${o?.style ?? ""}|${o?.unit ?? ""}`;
};
const f = consoleAttachmentFormat(fmt);

test("sizes are megabytes from 1 MB, kilobytes below, never 0", () => {
  assert.equal(f.size(10 * 1024 * 1024), "10|unit|megabyte");
  assert.equal(f.size(2.5 * 1024 * 1024), "2.5|unit|megabyte");
  assert.equal(f.size(830 * 1024), "830|unit|kilobyte");
  assert.equal(f.size(12), "1|unit|kilobyte");
});

test("a percent is the formatter's own percent of a whole number", () => {
  assert.equal(f.percent(40), "0.4|percent|");
});

test("the picker offers the server's types only", () => {
  assert.equal(ATTACH_ACCEPT, "application/pdf,image/jpeg,image/png,image/webp");
});

test("a dropped file outside the types is kept, to show why it was not attached", () => {
  const dropped = [
    { name: "plan.pdf", type: "application/pdf", size: 10 },
    { name: "notes.docx", type: "application/msword", size: 10 },
    { name: "clip.mov", type: "video/quicktime", size: 10 },
  ];
  const outside = outsideAccept(dropped);
  assert.deepEqual(
    outside.map((d) => d.name),
    ["notes.docx", "clip.mov"],
  );
  // The composer adds them; each becomes a refused chip saying the type.
  const { accepted, refused } = admitAttachments([], outside, (_d, i) => `k${i}`);
  assert.equal(accepted.length, 0);
  assert.deepEqual(
    refused.map((r) => attachmentChipView(r, f).problem),
    [
      { key: "ai.attach.notice.type", vars: {} },
      { key: "ai.attach.notice.type", vars: {} },
    ],
  );
});

test("a consent refusal renders as the danger notice's words, not the generic failure", () => {
  const asked = newTurn(1, "Summarise this report", {
    about: { kind: "athlete", label: "Omar" },
    capability: null,
    subjectId: null,
  });
  const failed = applyError(
    asked,
    { code: "assistant_attachment_consent", message: "consent", open: false },
    0,
  );
  assert.equal(failed.status, "failed");
  assert.deepEqual(attachmentRefusalView(failed, f), {
    title: "ai.attach.refusedTitle",
    body: { key: "ai.attach.notice.consent", vars: {} },
  });
});
