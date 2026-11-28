import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the forms service: what tools/scripts/gen-service.mjs reads (it never runs
 * this file) to write encore.service.ts, db.ts, orm.ts, cache.ts, audit-publish.ts, erasure.ts
 * and api.ts. Literals only. Texts (summary, doc, request, response) are copied character for
 * character from the source they replace: the typed client copies each doc and names each request
 * type, and the catalogue records each request text. `doc: null` is an endpoint with no JSDoc
 * today (adding one would add a comment to the typed client).
 *
 * Permission is checked at the ACADEMY ROOT, not "anywhere the caller holds it": every permission
 * below names `academyRoot` as its scope, so a branch-level holder of `settings.tenant.edit` is
 * refused as today (a `scope: null` would admit them) and a caller with no root gets the code
 * `forms_missing_permission` first. The order of every write is permission, then the input
 * check (`prepare`), then the replay; the two queries with a key check run it before the database.
 *
 * Checklists (IN-10, one checklist engine): the six `/forms/checklists` endpoints are the same draft
 * and publish rules on `kind = 'checklist'` rows, handlers in ./checklists.ts.
 *
 * Written by hand, listed under handWritten: `formForTarget` and `checkSubmission` (internal:
 * the target's owner passes the tenant in the body, there is no session).
 */
export const declaration = defineService({
  name: "forms",
  summary: `forms — academy-authored, versioned forms (row 12.37, ADR 0027, decision D-5). Stores the
\`@academorix/forms\` StoredForm document as drafts and published versions; renderers read only a
published version. Submissions are stored by the target's owner (people, enrolment), never here.`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "readOnlyGuard",
    "humanOnly",
  ],
  database: {
    name: "forms",
    migrations: "./migrations",
    entities: ["FormDefinitionRow", "FormAssignmentRow"],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit"] },
  erasure: {
    mode: "standard",
    summary: `forms' part of tenant erasure (docs/policies/tenant-erasure.md): on \`due\`, hard-delete every
tenant-owned table — form definitions are the academy's own content. \`requested\` /
\`cancelled\` change nothing. Idempotent: a redelivery deletes zero rows.`,
  },
  endpoints: [
    {
      kind: "query",
      name: "listForms",
      doc: null,
      http: { method: "GET", path: "/forms", expose: true, auth: true },
      permission: {
        key: "settings.tenant.view",
        scope: { from: { file: "./definitions", export: "academyRoot" } },
      },
      request: null,
      response: "{ items: FormSummaryWire[]; assignments: FormAssignmentWire[] }",
      typeImports: [{ from: "./wire", names: ["FormAssignmentWire", "FormSummaryWire"] }],
      handler: { file: "./definitions", export: "listFormsHandler" },
    },
    {
      kind: "query",
      name: "getDraft",
      doc: null,
      http: { method: "GET", path: "/forms/:key/draft", expose: true, auth: true },
      permission: {
        key: "settings.tenant.view",
        scope: { from: { file: "./definitions", export: "academyRoot" } },
      },
      prepare: { file: "./definitions", export: "prepareKey" },
      request: "{ key: string }",
      response: "FormVersionWire",
      typeImports: [{ from: "./wire", names: ["FormVersionWire"] }],
      handler: { file: "./definitions", export: "getDraftHandler" },
    },
    {
      kind: "action",
      name: "saveDraft",
      doc: null,
      http: { method: "PUT", path: "/forms/:key/draft", expose: true, auth: true },
      permission: {
        key: "settings.tenant.edit",
        scope: { from: { file: "./definitions", export: "academyRoot" } },
      },
      idempotency: { op: "saveDraft:{req.key}" },
      audit: { action: "form_definition.draft_saved" },
      prepare: { file: "./definitions", export: "prepareKey" },
      request: "SaveDraftRequest",
      response: "FormVersionWire",
      typeImports: [{ from: "./wire", names: ["FormVersionWire", "SaveDraftRequest"] }],
      handler: { file: "./definitions", export: "saveDraftHandler" },
    },
    {
      kind: "action",
      name: "publishForm",
      doc: null,
      http: { method: "PUT", path: "/forms/:key/publish", expose: true, auth: true },
      permission: {
        key: "settings.tenant.edit",
        scope: { from: { file: "./definitions", export: "academyRoot" } },
      },
      idempotency: { op: "publish:{req.key}" },
      audit: { action: "form_definition.published" },
      prepare: { file: "./definitions", export: "prepareKey" },
      request: "PublishRequest",
      response: "FormVersionWire",
      typeImports: [{ from: "./wire", names: ["FormVersionWire", "PublishRequest"] }],
      handler: { file: "./definitions", export: "publishFormHandler" },
    },
    {
      kind: "query",
      name: "getPublishedForm",
      doc: "What a renderer draws: a published version only, for any member of the academy.",
      http: { method: "GET", path: "/forms/:key", expose: true, auth: true },
      permission: "member",
      prepare: { file: "./definitions", export: "prepareKey" },
      request: "GetPublishedRequest",
      response: "FormVersionWire",
      typeImports: [{ from: "./wire", names: ["FormVersionWire", "GetPublishedRequest"] }],
      handler: { file: "./definitions", export: "getPublishedFormHandler" },
    },
    {
      kind: "action",
      name: "discardDraft",
      doc: "Throw the open draft away; the published versions (and their submissions) stay untouched.",
      http: { method: "DELETE", path: "/forms/:key/draft", expose: true, auth: true },
      permission: {
        key: "settings.tenant.edit",
        scope: { from: { file: "./definitions", export: "academyRoot" } },
      },
      idempotency: { op: "discardDraft:{req.key}" },
      audit: { action: "form_definition.draft_discarded" },
      prepare: { file: "./definitions", export: "prepareKey" },
      request: "PublishRequest",
      response: "{ key: string; version: number }",
      typeImports: [{ from: "./wire", names: ["PublishRequest"] }],
      handler: { file: "./definitions", export: "discardDraftHandler" },
    },
    {
      kind: "action",
      name: "assignForm",
      doc: "Choose which published form a target (registration, enrolment) asks, or none.",
      http: { method: "PUT", path: "/forms/targets/:target", expose: true, auth: true },
      permission: {
        key: "settings.tenant.edit",
        scope: { from: { file: "./definitions", export: "academyRoot" } },
      },
      idempotency: { op: "assign:{req.target}" },
      audit: { action: "form_definition.assigned" },
      prepare: { file: "./definitions", export: "prepareAssign" },
      request: "AssignRequest",
      response: "{ target: string; formKey: string | null }",
      typeImports: [{ from: "./wire", names: ["AssignRequest"] }],
      handler: { file: "./definitions", export: "assignFormHandler" },
    },
    {
      kind: "query",
      name: "listChecklists",
      doc: "Every checklist module of the academy: its latest published version and open draft.",
      http: { method: "GET", path: "/forms/checklists", expose: true, auth: true },
      permission: {
        key: "settings.tenant.view",
        scope: { from: { file: "./definitions", export: "academyRoot" } },
      },
      request: null,
      response: "{ items: ChecklistSummaryWire[] }",
      typeImports: [{ from: "./wire", names: ["ChecklistSummaryWire"] }],
      handler: { file: "./checklists", export: "listChecklistsHandler" },
    },
    {
      kind: "query",
      name: "getChecklistDraft",
      doc: "The open draft of a checklist module.",
      http: { method: "GET", path: "/forms/checklists/:key/draft", expose: true, auth: true },
      permission: {
        key: "settings.tenant.view",
        scope: { from: { file: "./definitions", export: "academyRoot" } },
      },
      prepare: { file: "./definitions", export: "prepareKey" },
      request: "{ key: string }",
      response: "ChecklistVersionWire",
      typeImports: [{ from: "./wire", names: ["ChecklistVersionWire"] }],
      handler: { file: "./checklists", export: "getChecklistDraftHandler" },
    },
    {
      kind: "action",
      name: "saveChecklistDraft",
      doc: "Save a checklist module's draft; it takes the next version.",
      http: { method: "PUT", path: "/forms/checklists/:key/draft", expose: true, auth: true },
      permission: {
        key: "settings.tenant.edit",
        scope: { from: { file: "./definitions", export: "academyRoot" } },
      },
      idempotency: { op: "saveChecklistDraft:{req.key}" },
      audit: { action: "form_definition.draft_saved" },
      prepare: { file: "./definitions", export: "prepareKey" },
      request: "SaveChecklistDraftRequest",
      response: "ChecklistVersionWire",
      typeImports: [
        { from: "./wire", names: ["ChecklistVersionWire", "SaveChecklistDraftRequest"] },
      ],
      handler: { file: "./checklists", export: "saveChecklistDraftHandler" },
    },
    {
      kind: "action",
      name: "publishChecklist",
      doc: "Publish a checklist module's draft: the version is frozen and given its content hash.",
      http: { method: "PUT", path: "/forms/checklists/:key/publish", expose: true, auth: true },
      permission: {
        key: "settings.tenant.edit",
        scope: { from: { file: "./definitions", export: "academyRoot" } },
      },
      idempotency: { op: "publishChecklist:{req.key}" },
      audit: { action: "form_definition.published" },
      prepare: { file: "./definitions", export: "prepareKey" },
      request: "PublishRequest",
      response: "ChecklistVersionWire",
      typeImports: [{ from: "./wire", names: ["ChecklistVersionWire", "PublishRequest"] }],
      handler: { file: "./checklists", export: "publishChecklistHandler" },
    },
    {
      kind: "query",
      name: "getChecklist",
      doc: "A published checklist module with its content hash, for any member; never a draft.",
      http: { method: "GET", path: "/forms/checklists/:key", expose: true, auth: true },
      permission: "member",
      prepare: { file: "./definitions", export: "prepareKey" },
      request: "GetPublishedRequest",
      response: "ChecklistVersionWire",
      typeImports: [{ from: "./wire", names: ["ChecklistVersionWire", "GetPublishedRequest"] }],
      handler: { file: "./checklists", export: "getChecklistHandler" },
    },
    {
      kind: "action",
      name: "discardChecklistDraft",
      doc: "Throw a checklist module's open draft away; its published versions stay untouched.",
      http: { method: "DELETE", path: "/forms/checklists/:key/draft", expose: true, auth: true },
      permission: {
        key: "settings.tenant.edit",
        scope: { from: { file: "./definitions", export: "academyRoot" } },
      },
      idempotency: { op: "discardChecklistDraft:{req.key}" },
      audit: { action: "form_definition.draft_discarded" },
      prepare: { file: "./definitions", export: "prepareKey" },
      request: "PublishRequest",
      response: "{ key: string; version: number }",
      typeImports: [{ from: "./wire", names: ["PublishRequest"] }],
      handler: { file: "./checklists", export: "discardChecklistDraftHandler" },
    },
  ],
  handWritten: {
    endpoints: [
      { export: "formForTarget", file: "./internal" },
      { export: "checkSubmission", file: "./internal" },
    ],
  },
});
