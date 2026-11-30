import assert from "node:assert/strict";
import { test } from "node:test";

import {
  acceptOf,
  canCancel,
  hasProgressValue,
  isBusy,
  itemStatus,
  pasteMakesSense,
  percentSent,
  phaseLineKey,
  precheck,
  REASON_KEYS,
  reasonKeyOf,
  REASON_VALUES,
  retryable,
  rowAction,
  sizeParts,
  typeWords,
  type LimitLike,
  type UploadPhaseName,
} from "../file-upload.function.ts";

const MIB = 1024 * 1024;
const LOGO: LimitLike = {
  maxBytes: 2_000_000,
  contentTypes: ["image/svg+xml", "image/png"],
  extensions: [".svg", ".png"],
  facilityOnly: false,
};
const EVIDENCE: LimitLike = {
  maxBytes: 20 * MIB,
  contentTypes: ["application/pdf", "image/jpeg", "image/png"],
  extensions: [".pdf", ".jpg", ".jpeg", ".png"],
  facilityOnly: false,
};
const PHOTO: LimitLike = {
  maxBytes: 12 * MIB,
  contentTypes: ["image/jpeg", "image/png", "image/heic"],
  extensions: [".jpg", ".jpeg", ".png", ".heic"],
  facilityOnly: true,
};
const CSV: LimitLike = {
  maxBytes: 5 * MIB,
  contentTypes: ["text/csv"],
  extensions: [".csv"],
  facilityOnly: false,
};

const PHASES: UploadPhaseName[] = [
  "idle",
  "hashing",
  "creating",
  "uploading",
  "completing",
  "scanning",
  "done",
  "failed",
  "cancelled",
];

test("every phase that has a line says it, and idle and failed have none", () => {
  assert.equal(phaseLineKey("idle"), null);
  assert.equal(phaseLineKey("failed"), null);
  for (const phase of PHASES.filter((p) => p !== "idle" && p !== "failed"))
    assert.equal(phaseLineKey(phase), phase);
});

test("the bar has a value only while the bytes are sent", () => {
  assert.equal(hasProgressValue("uploading"), true);
  for (const phase of PHASES.filter((p) => p !== "uploading"))
    assert.equal(hasProgressValue(phase), false, phase);
});

test("busy means on its way, and only the bytes and the finishing can be stopped", () => {
  assert.deepEqual(PHASES.filter(isBusy), [
    "hashing",
    "creating",
    "uploading",
    "completing",
    "scanning",
  ]);
  assert.deepEqual(PHASES.filter(canCancel), ["hashing", "creating", "uploading", "completing"]);
});

test("progress is a whole percentage that never leaves 0 to 100", () => {
  assert.equal(percentSent(null), 0);
  assert.equal(percentSent({ sent: 0, total: 100 }), 0);
  assert.equal(percentSent({ sent: 1, total: 3 }), 33);
  assert.equal(percentSent({ sent: 100, total: 100 }), 100);
  assert.equal(percentSent({ sent: 150, total: 100 }), 100);
  assert.equal(percentSent({ sent: 5, total: 0 }), 100);
});

test("a size is a thousand-step number and a unit, so a 20 MiB limit reads 20, not 21", () => {
  assert.deepEqual(sizeParts(0), { value: 0, unit: "byte" });
  assert.deepEqual(sizeParts(820), { value: 820, unit: "byte" });
  assert.deepEqual(sizeParts(2048), { value: 2, unit: "kilobyte" });
  assert.deepEqual(sizeParts(20 * MIB), { value: 20, unit: "megabyte" });
  assert.deepEqual(sizeParts(1_500_000), { value: 1.4, unit: "megabyte" });
  assert.deepEqual(sizeParts(12 * MIB), { value: 12, unit: "megabyte" });
});

test("what is accepted is shown first: the endings for the picker, the kinds in words", () => {
  assert.equal(acceptOf(LOGO), ".svg,.png");
  assert.deepEqual(typeWords(LOGO), ["SVG", "PNG"]);
  // .jpg and .jpeg are one kind of file for a person.
  assert.deepEqual(typeWords(EVIDENCE), ["PDF", "JPG", "PNG"]);
  assert.deepEqual(typeWords(CSV), ["CSV"]);
});

test("a file the purpose cannot take is caught before a byte is sent", () => {
  assert.equal(precheck({ name: "logo.svg", size: 10, type: "image/svg+xml" }, LOGO), null);
  assert.equal(precheck({ name: "LOGO.PNG", size: 10, type: "image/png" }, LOGO), null);
  assert.equal(
    precheck({ name: "logo.gif", size: 10, type: "image/gif" }, LOGO),
    "unsupported_type",
  );
  assert.equal(precheck({ name: "logo", size: 10, type: "" }, LOGO), "unsupported_type");
  assert.equal(
    precheck({ name: "logo.png", size: 2_000_001, type: "image/png" }, LOGO),
    "too_large",
  );
  assert.equal(precheck({ name: "logo.png", size: 2_000_000, type: "image/png" }, LOGO), null);
  // The ending is judged first: a wrong kind that is also large is the wrong kind.
  assert.equal(precheck({ name: "a.exe", size: 99 * MIB, type: "" }, EVIDENCE), "unsupported_type");
});

test("every reason of the contract has a sentence, and what the server did not name is unknown", () => {
  for (const reason of [
    "too_large",
    "unsupported_type",
    "photo_refused",
    "unsafe_content",
    "malware_found",
    "expired",
  ])
    assert.equal(reasonKeyOf(reason), reason);
  assert.equal(reasonKeyOf("something_new"), "unknown");
  assert.equal(reasonKeyOf(null), "unknown");
  assert.equal(reasonKeyOf(undefined), "unknown");
  assert.equal(new Set(REASON_KEYS).size, REASON_KEYS.length);
});

test("only the two reasons that name a limit take values", () => {
  assert.deepEqual(REASON_VALUES.too_large, ["limit"]);
  assert.deepEqual(REASON_VALUES.unsupported_type, ["types"]);
  assert.equal(REASON_VALUES.photo_refused, undefined);
});

test("a refusal of the file itself is final; a break in the way is retried and resumes", () => {
  for (const reason of [
    "too_large",
    "unsupported_type",
    "photo_refused",
    "unsafe_content",
    "malware_found",
    "rejected_by_scan",
    "not_allowed",
    "permission_denied",
  ])
    assert.equal(retryable(reason), false, reason);
  for (const reason of [
    "expired",
    "unavailable",
    "checksum_mismatch",
    "size_mismatch",
    "no_bytes",
    "too_many_uploads",
    "scan_timeout",
    "unknown",
    null,
  ])
    assert.equal(retryable(reason), true, String(reason));
});

test("the row leads with the one action that fits", () => {
  assert.equal(rowAction("uploading", null), "cancel");
  assert.equal(rowAction("hashing", null), "cancel");
  assert.equal(rowAction("scanning", null), "none");
  assert.equal(rowAction("done", null), "remove");
  assert.equal(rowAction("cancelled", null), "retry");
  assert.equal(rowAction("failed", "expired"), "retry");
  assert.equal(rowAction("failed", "photo_refused"), "choose_another");
  assert.equal(rowAction("idle", null), "none");
});

test("the row's status follows the phase", () => {
  assert.equal(itemStatus("done"), "complete");
  assert.equal(itemStatus("failed"), "failed");
  assert.equal(itemStatus("cancelled"), "failed");
  assert.equal(itemStatus("scanning"), "uploading");
  assert.equal(itemStatus("uploading"), "uploading");
});

test("paste is offered for a document or a logo, never for a facility photo or a data file", () => {
  assert.equal(pasteMakesSense(EVIDENCE), true);
  assert.equal(pasteMakesSense(LOGO), true);
  assert.equal(pasteMakesSense(PHOTO), false);
  assert.equal(pasteMakesSense(CSV), false);
});
