import type { OcrJob } from "../ocr";
import type { HttpRoutes } from "./routes";

/* Document scans (services/academorix/insights/ocr, row 12.13) — spread into `HTTP_ROUTES`. */

export const OCR_ROUTES: HttpRoutes = {
  submitOcrJob: {
    service: "ocr",
    endpoint: "POST /ocr/jobs",
    impl: (c) => async (i) =>
      (await c.enc.ocr.submitJob({
        idempotencyKey: i.idempotencyKey,
        fileId: i.fileId,
        kind: i.kind,
      })) as OcrJob,
  },
  ocrJob: {
    service: "ocr",
    endpoint: "GET /ocr/jobs/:id",
    impl: (c) => async (id) => (await c.enc.ocr.getJob(id)) as OcrJob,
  },
  editOcrField: {
    service: "ocr",
    endpoint: "PATCH /ocr/jobs/:id/fields/:key",
    impl: (c) => async (i) =>
      (await c.enc.ocr.editField(i.id, i.key, {
        idempotencyKey: i.idempotencyKey,
        value: i.value,
      })) as OcrJob,
  },
  confirmOcrJob: {
    service: "ocr",
    endpoint: "PUT /ocr/jobs/:id/confirm",
    impl: (c) => async (i) =>
      (await c.enc.ocr.confirmJob(i.id, { idempotencyKey: i.idempotencyKey })) as OcrJob,
  },
  discardOcrJob: {
    service: "ocr",
    endpoint: "PUT /ocr/jobs/:id/discard",
    impl: (c) => async (i) =>
      (await c.enc.ocr.discardJob(i.id, { idempotencyKey: i.idempotencyKey })) as OcrJob,
  },
  retryOcrJob: {
    service: "ocr",
    endpoint: "PUT /ocr/jobs/:id/retry",
    impl: (c) => async (i) =>
      (await c.enc.ocr.retryJob(i.id, { idempotencyKey: i.idempotencyKey })) as OcrJob,
  },
};
