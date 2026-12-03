import { defineService } from "../../../platform/service-kit/kit/declaration";

/*
 * The declaration of the documents service: what packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs reads (it never
 * runs this file). Texts (summary, doc, request, response) are copied character for character from
 * the source they replace; `doc: null` is an endpoint with no JSDoc today.
 *
 * Generated: the six reads (`documentQueue`, `documentTemplates`, `documentTemplateVersions`,
 * `signatureRequests`, `signatureRequest`, `myDocuments`), the seven boilerplate files, the
 * `documents-records` subscription and the expiry-reminders cron. Three need an extension each:
 * `documentQueue` filters the rows by scope and reads file info AFTER the transaction (`finish`
 * on a read, with the caller and the request), `documentTemplates` is open to either of two
 * roles (`permission.or`), `myDocuments` reads `safety.relations()` and `careAthletes` BEFORE the
 * connection, outside any transaction (`prepare` with the caller, awaited).
 *
 * Written by hand, listed under handWritten, byte for byte as they are today: the five writes
 * that publish their audit line INSIDE the transaction and announce after the replay
 * (`saveDocumentTemplate`, `sendForSignature`, `signDocument`, `declineSignature`,
 * `cancelSignatureRequest`: an e-signature must not exist without its audit line, so none is
 * converted without a shape that keeps that order), `rejectDocument` and `attachDocumentFile`
 * (cross-service calls between two transactions), `openDocument` (ACA-3225: the reason first, then
 * a signed link, the family's access log and the audit chain, fail-closed in that order),
 * `runExpiryReminders` and the internal ones.
 */
export const declaration = defineService({
  name: "documents",
  summary: `documents — the document review queue (over people's records, which people owns), reject
(through people), file slots (through the files service), the daily expiry-reminder cron, the
versioned template library and e-signature requests with immutable signature records.`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "readOnlyGuard",
    "impersonationGuard(supportRecorder)",
  ],
  database: {
    name: "documents",
    migrations: "./migrations",
    entities: ["DocRow", "TemplateRow", "VersionRow", "RequestRow", "SignatureRow"],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit", "recordSystemAudit"] },
  erasure: {
    mode: "standard",
    summary: `documents' part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — document slots, template versions and signatures are the academy's
files (their append-only triggers admit the erasure path, migrations 4_erasure). The file
bytes go with platform/files' own handler. \`requested\` / \`cancelled\` change nothing.
Idempotent: a redelivery deletes zero rows.`,
  },
  generated: {
    crons: [
      {
        name: "documents-expiry-reminders",
        export: "_expiryReminders",
        title: "Document expiry reminders to guardians (30 / 14 / 7 / 0 days, once each)",
        schedule: "0 6 * * *",
        endpoint: {
          file: "./modules/documents/actions/reminders.action",
          export: "expiryRemindersDaily",
        },
      },
    ],
  },
  endpoints: [
    {
      kind: "query",
      name: "documentQueue",
      doc: `The review queue. \`uploadedBy\` narrows it to the records one person added (a guardian's
Documents tab, 12.28) — a filter inside what the caller may already review, never a wider read.`,
      http: { method: "GET", path: "/documents/queue", expose: true, auth: true },
      permission: { key: "documents.manage", scope: null },
      prepare: { file: "./modules/documents/actions/queue.action", export: "prepareQueue" },
      finish: {
        file: "./modules/documents/actions/queue.action",
        export: "finishQueue",
        caller: true,
        request: true,
      },
      request:
        "{ state?: Query<string>; expiring?: Query<boolean>; athleteId?: Query<string>; uploadedBy?: Query<string>; }",
      response: "DocumentQueueWire",
      typeImports: [
        { from: "./modules/documents/functions/wire.function", names: ["DocumentQueueWire"] },
      ],
      handler: {
        file: "./modules/documents/actions/queue.action",
        export: "documentQueueHandler",
      },
      meta: { risk: "L2", module: "documents" },
    },
    {
      kind: "query",
      name: "documentTemplates",
      doc: null,
      http: { method: "GET", path: "/documents/templates", expose: true, auth: true },
      permission: {
        key: "documents.templates.manage",
        scope: null,
        or: ["documents.signatures.send"],
      },
      request: "{ includeArchived?: Query<boolean> }",
      response: "{ templates: TemplateWire[] }",
      typeImports: [
        { from: "./modules/documents/functions/wire.function", names: ["TemplateWire"] },
      ],
      handler: {
        file: "./modules/documents/actions/templates.action",
        export: "documentTemplatesHandler",
      },
      meta: { risk: "L2", module: "documents" },
    },
    {
      kind: "query",
      name: "documentTemplateVersions",
      doc: "A template's version history, newest first (editors only) — the text each request signed.",
      http: { method: "GET", path: "/documents/templates/:id/versions", expose: true, auth: true },
      permission: { key: "documents.templates.manage", scope: null },
      prepare: {
        file: "./modules/documents/actions/templates.action",
        export: "prepareTemplateId",
      },
      request: "{ id: string }",
      response: "{ versions: TemplateVersionWire[] }",
      typeImports: [
        { from: "./modules/documents/functions/wire.function", names: ["TemplateVersionWire"] },
      ],
      handler: {
        file: "./modules/documents/actions/templates.action",
        export: "templateVersionsHandler",
      },
      meta: { risk: "L2", module: "documents" },
    },
    {
      kind: "query",
      name: "signatureRequests",
      doc: `Staff (\`documents.signatures.send\`): every request; guardians: the ones addressed to them.
\`signerUserId\` narrows the list to one signer (a guardian's Documents tab, 12.28); a caller
who is not staff still reads only the requests addressed to themselves.`,
      http: { method: "GET", path: "/documents/signature-requests", expose: true, auth: true },
      permission: "member",
      prepare: {
        file: "./modules/documents/actions/signatures.action",
        export: "prepareSignerFilter",
      },
      request:
        "{ status?: Query<string>; athleteId?: Query<string>; templateId?: Query<string>; signerUserId?: Query<string>; }",
      response: "{ requests: SignatureRequestWire[] }",
      typeImports: [
        { from: "./modules/documents/functions/wire.function", names: ["SignatureRequestWire"] },
      ],
      handler: {
        file: "./modules/documents/actions/signatures.action",
        export: "signatureRequestsHandler",
      },
      // staff see every request, a guardian the ones addressed to them: other people's records
      meta: { risk: "L2", module: "documents" },
    },
    {
      kind: "query",
      name: "signatureRequest",
      doc: null,
      http: { method: "GET", path: "/documents/signature-requests/:id", expose: true, auth: true },
      permission: "member",
      request: "{ id: string }",
      response: "SignableDocumentWire",
      typeImports: [
        { from: "./modules/documents/functions/wire.function", names: ["SignableDocumentWire"] },
      ],
      handler: {
        file: "./modules/documents/actions/signatures.action",
        export: "signatureRequestHandler",
      },
      meta: { risk: "L2", module: "documents" },
    },
    {
      kind: "query",
      name: "myDocuments",
      doc: null,
      http: { method: "GET", path: "/documents/mine", expose: true, auth: true },
      permission: "member",
      // `await prepareFamily(a)` after the session and before getOrm: safety.relations() and
      // careAthletes() stay outside the transaction, in today's order
      prepare: {
        file: "./modules/documents/actions/family.action",
        export: "prepareFamily",
        caller: true,
        async: true,
      },
      request: null,
      response: `{
    children: { athleteId: string; name: string; documents: QueueDocumentWire[] }[];
    signatures: SignatureRequestWire[];
    actionCount: number;
  }`,
      typeImports: [
        {
          from: "./modules/documents/functions/wire.function",
          names: ["QueueDocumentWire", "SignatureRequestWire"],
        },
      ],
      handler: {
        file: "./modules/documents/actions/family.action",
        export: "myDocumentsHandler",
      },
      // the family's own children's documents and signature requests
      meta: { risk: "L1", module: "documents" },
    },
  ],
  handWritten: {
    endpoints: [
      { export: "saveDocumentTemplate", file: "./modules/documents/actions/templates.action" },
      { export: "consentFormVersion", file: "./modules/documents/actions/templates.action" },
      { export: "sendForSignature", file: "./modules/documents/actions/signatures.action" },
      { export: "signDocument", file: "./modules/documents/actions/signatures.action" },
      { export: "declineSignature", file: "./modules/documents/actions/signatures.action" },
      {
        export: "cancelSignatureRequest",
        file: "./modules/documents/actions/signatures.action",
      },
      { export: "rejectDocument", file: "./modules/documents/actions/queue.action" },
      { export: "attachDocumentFile", file: "./modules/documents/actions/queue.action" },
      { export: "openDocument", file: "./modules/documents/actions/open.action" },
      { export: "runExpiryReminders", file: "./modules/documents/actions/reminders.action" },
      { export: "expiryRemindersDaily", file: "./modules/documents/actions/reminders.action" },
      {
        export: "pendingSignatureCountsInternal",
        file: "./modules/documents/actions/family.action",
      },
      { export: "demoCoverage", file: "./modules/documents/actions/demo-data.action" },
      { export: "purgeAll", file: "./modules/documents/actions/demo-purge.action" },
      { export: "purgeReviewTenant", file: "./modules/documents/actions/demo-purge.action" },
      { export: "purgeSample", file: "./modules/documents/actions/demo-purge.action" },
    ],
  },
});
