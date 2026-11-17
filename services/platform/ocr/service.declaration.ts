import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the ocr service: what tools/scripts/gen-service.mjs reads (it never runs
 * this file) to write encore.service.ts, db.ts, orm.ts, cache.ts, audit-publish.ts, erasure.ts
 * and api.ts. Literals only. Texts (summary, doc, request, response) are copied character for
 * character from the source they replace: the typed client copies each doc and names each
 * request type, and the catalogue records each request text. `doc: null` is an endpoint with no
 * JSDoc today (adding one would add a comment to the typed client).
 *
 * Every generated endpoint is "member": the job's owner is checked inside the transaction (the
 * scope comes from the row). `editField` records no audit line today (`audit: null`, so its
 * handler answers the response itself) and uses two steps the template names: `prepare` (the
 * 200-character limit, before the replay) and `finish` (after the commit, inside the replay: an
 * expired review answers failed_precondition AFTER the expiry was written, so it sticks and the
 * error is not stored by the replay).
 *
 * Written by hand, listed under handWritten: `submitJob` (an async gate and a cross-service call
 * inside the replay), `confirmJob` and `retryJob` (an event is published between the commit and
 * the audit line, with the same `now` the row got), and the internal read and the sweep.
 * ocr holds identity-document data: what is stored, logged, returned and audited does not change.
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
    summary: `ocr's part of tenant erasure (docs/policies/tenant-erasure.md): on \`due\`, hard-delete every
tenant-owned table — jobs and extracted fields are personal data (document contents).
\`requested\` / \`cancelled\` change nothing. Idempotent: a redelivery deletes zero rows.`,
  },
  resources: {
    topics: [
      {
        name: "ocr-job-queued",
        export: "ocrJobQueued",
        file: "./src/modules/ocr/events/ocr-events.event",
      },
      {
        name: "ocr-extraction-confirmed",
        export: "ocrExtractionConfirmed",
        file: "./src/modules/ocr/events/ocr-events.event",
      },
    ],
  },
  endpoints: [
    {
      kind: "query",
      name: "getJob",
      doc: null,
      http: { method: "GET", path: "/ocr/jobs/:id", expose: true, auth: true },
      permission: "member",
      request: "{ id: string }",
      response: "OcrJobWire",
      typeImports: [{ from: "./wire", names: ["OcrJobWire"] }],
      handler: {
        file: "./src/modules/ocr/services/ocr-job-handlers.service",
        export: "getJobHandler",
      },
    },
    {
      kind: "action",
      name: "editField",
      doc: null,
      http: { method: "PATCH", path: "/ocr/jobs/:id/fields/:key", expose: true, auth: true },
      permission: "member",
      idempotency: { op: "editField:{req.id}:{req.key}" },
      audit: null,
      prepare: {
        file: "./src/modules/ocr/services/ocr-job-handlers.service",
        export: "prepareEditField",
      },
      finish: {
        file: "./src/modules/ocr/services/ocr-job-handlers.service",
        export: "finishEditField",
      },
      request: "EditFieldRequest",
      response: "OcrJobWire",
      typeImports: [{ from: "./wire", names: ["EditFieldRequest", "OcrJobWire"] }],
      handler: {
        file: "./src/modules/ocr/services/ocr-job-handlers.service",
        export: "editFieldHandler",
      },
    },
    {
      kind: "action",
      name: "discardJob",
      doc: null,
      http: { method: "PUT", path: "/ocr/jobs/:id/discard", expose: true, auth: true },
      permission: "member",
      idempotency: { op: "discardJob:{req.id}" },
      audit: { action: "ocr_job.discarded" },
      request: "TransitionRequest",
      response: "OcrJobWire",
      typeImports: [{ from: "./wire", names: ["OcrJobWire", "TransitionRequest"] }],
      handler: {
        file: "./src/modules/ocr/services/ocr-job-handlers.service",
        export: "discardJobHandler",
      },
    },
  ],
  handWritten: {
    endpoints: [
      { export: "submitJob", file: "./submit" },
      { export: "confirmJob", file: "./src/modules/ocr/actions/review-job.action" },
      { export: "retryJob", file: "./src/modules/ocr/actions/review-job.action" },
      { export: "confirmedFields", file: "./src/modules/ocr/actions/confirmed-fields.action" },
      { export: "ocrSweepDaily", file: "./src/modules/ocr/actions/ocr-sweep.action" },
    ],
  },
});
