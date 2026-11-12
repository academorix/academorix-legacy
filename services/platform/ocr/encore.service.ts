import { Service } from "encore.dev/service";

import {
  humanOnly,
  readOnlyAuthExposed,
  readOnlyAuthInternal,
  suspendedGuard,
} from "../../lib/read-only";

/**
 * ocr — document processing (row 12.13, ADR 0024): reads a clean platform/files upload (passport,
 * ID, visa, certificate, invoice, receipt) into fields with a confidence, and holds them until the
 * submitter reviews and confirms. It never writes a product record: the owning service reads a
 * confirmed job through `/internal/ocr/...` and writes its own.
 *
 * Product-agnostic (placement test). `humanOnly`: submitting and reviewing are a person's acts.
 */
export default new Service("ocr", {
  middlewares: [readOnlyAuthExposed, readOnlyAuthInternal, humanOnly, suspendedGuard],
});
