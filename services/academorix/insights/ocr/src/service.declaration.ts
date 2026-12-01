import { defineService } from "../../../../platform/service-kit/kit/declaration";

/*
 * The declaration of the ocr service: what packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs reads (it never runs this
 * file) to write encore.service.ts and the other boilerplate files, and, with one actions/<name>.action.ts or
 * queries/<name>.query.ts file per endpoint, api.ts. Literals only. This file is the source of
 * truth: edit it, then run `pnpm academorix gen service`; 1 of 8 endpoints are generated, 7 stay by hand.
 *
 * The endpoints in handWritten stay where they are, with the reason each could not be generated.
 */
export const declaration = defineService({
  name: "ocr",
  summary: `ocr — document processing (row 12.13, ADR 0024): reads a clean platform/files upload (passport,
ID, visa, certificate, invoice, receipt) into fields with a confidence, and holds them until the
submitter reviews and confirms. It never writes a product record: the owning service reads a
confirmed job through \`/internal/ocr/...\` and writes its own.

Product-agnostic (placement test). \`humanOnly\`: submitting and reviewing are a person's acts.`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "humanOnly",
    "suspendedGuard",
  ],
  database: { name: "ocr", migrations: "./migrations", entities: ["OcrJobRow", "OcrFieldRow"] },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit"] },
  erasure: {
    mode: "standard",
    summary: `ocr's part of tenant erasure (apps/academorix/help/src/internal/policies/tenant-erasure.md): on \`due\`, hard-delete every
tenant-owned table — jobs and extracted fields are personal data (document contents).
\`requested\` / \`cancelled\` change nothing. Idempotent: a redelivery deletes zero rows.`,
  },
  resources: {
    topics: [
      {
        name: "ocr-job-queued",
        export: "ocrJobQueued",
        file: "./modules/ocr/events/ocr-events.event",
      },
      {
        name: "ocr-extraction-confirmed",
        export: "ocrExtractionConfirmed",
        file: "./modules/ocr/events/ocr-events.event",
      },
    ],
  },
  order: ["getJob"],
  handWritten: {
    endpoints: [
      // a step after the transaction uses a value computed before it, or a value computed after the commit is used after the audit line
      { export: "submitJob", file: "./modules/ocr/actions/endpoints.action" },
      // the endpoint is called as a function from other code of its own file
      { export: "editField", file: "./modules/ocr/actions/endpoints.action" },
      // an audit line is recorded inside the transaction or in a place the wrapper does not record it
      { export: "confirmJob", file: "./modules/ocr/actions/endpoints.action" },
      // an audit line is recorded inside the transaction or in a place the wrapper does not record it
      { export: "discardJob", file: "./modules/ocr/actions/endpoints.action" },
      // an audit line is recorded inside the transaction or in a place the wrapper does not record it
      { export: "retryJob", file: "./modules/ocr/actions/endpoints.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "confirmedFields", file: "./modules/ocr/actions/endpoints.action" },
      // internal (expose: false), called by another service or a cron; the generator writes exposed endpoints only
      { export: "ocrSweepDaily", file: "./modules/ocr/actions/ocr-sweep.action" },
    ],
  },
});
