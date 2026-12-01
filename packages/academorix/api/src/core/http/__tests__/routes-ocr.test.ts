import { describe, expect, it, vi } from "vitest";

import { ocrReading, ocrValue, type OcrJob } from "#core/ocr";
import type { RouteContext } from "../routes";
import { OCR_ROUTES } from "../routes-ocr";

const job: OcrJob = {
  id: "ocj_1",
  kind: "receipt",
  status: "needs_review",
  failureReason: null,
  fileId: "fil_1",
  fields: [
    {
      key: "total",
      type: "money",
      required: true,
      value: "12500",
      confidence: 0.97,
      band: "high",
      source: "engine",
      issue: null,
    },
  ],
  attention: [],
  canConfirm: true,
  createdAt: "2026-10-24T00:00:00Z",
  reviewDueAt: null,
};

function ctx() {
  const ocr = {
    submitJob: vi.fn(async () => job),
    getJob: vi.fn(async () => job),
    editField: vi.fn(async () => job),
    confirmJob: vi.fn(async () => job),
    discardJob: vi.fn(async () => job),
    retryJob: vi.fn(async () => job),
  };
  return { ocr, c: { enc: { ocr } } as unknown as RouteContext };
}

describe("ocr routes", () => {
  it("map each method to its endpoint with the idempotency key", async () => {
    const { ocr, c } = ctx();
    await OCR_ROUTES.submitOcrJob!.impl(c)({
      idempotencyKey: "k1",
      fileId: "fil_1",
      kind: "receipt",
    });
    expect(ocr.submitJob).toHaveBeenCalledWith({
      idempotencyKey: "k1",
      fileId: "fil_1",
      kind: "receipt",
    });
    await OCR_ROUTES.editOcrField!.impl(c)({
      idempotencyKey: "k2",
      id: "ocj_1",
      key: "total",
      value: "1",
    });
    expect(ocr.editField).toHaveBeenCalledWith("ocj_1", "total", {
      idempotencyKey: "k2",
      value: "1",
    });
    await OCR_ROUTES.confirmOcrJob!.impl(c)({ idempotencyKey: "k3", id: "ocj_1" });
    expect(ocr.confirmJob).toHaveBeenCalledWith("ocj_1", { idempotencyKey: "k3" });
    expect(await OCR_ROUTES.ocrJob!.impl(c)("ocj_1")).toBe(job);
  });

  it("reads values and the reading state", () => {
    expect(ocrValue(job, "total")).toBe("12500");
    expect(ocrValue(job, "merchant_name")).toBeNull();
    expect(ocrReading({ status: "processing" })).toBe(true);
    expect(ocrReading(job)).toBe(false);
  });
});
