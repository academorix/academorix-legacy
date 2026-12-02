import { defineService } from "../../service-kit/kit/declaration";

/*
 * The declaration of the forms service: what packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs reads (it never runs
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
    summary: `forms' part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on \`due\`, hard-delete every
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
        scope: {
          from: {
            file: "./modules/forms/services/forms-handlers.service",
            export: "academyRoot",
          },
        },
      },
      request: null,
      response: "{ items: FormSummaryWire[]; assignments: FormAssignmentWire[] }",
      typeImports: [
        {
          from: "./modules/forms/services/wire.service",
          names: ["FormAssignmentWire", "FormSummaryWire"],
        },
      ],
      handler: {
        file: "./modules/forms/services/forms-handlers.service",
        export: "listFormsHandler",
      },
    },
    {
      kind: "query",
      name: "getDraft",
      doc: null,
      http: { method: "GET", path: "/forms/:key/draft", expose: true, auth: true },
      permission: {
        key: "settings.tenant.view",
        scope: {
          from: {
            file: "./modules/forms/services/forms-handlers.service",
            export: "academyRoot",
          },
        },
      },
      prepare: {
        file: "./modules/forms/services/forms-handlers.service",
        export: "prepareKey",
      },
      request: "{ key: string }",
      response: "FormVersionWire",
      typeImports: [{ from: "./modules/forms/services/wire.service", names: ["FormVersionWire"] }],
      handler: {
        file: "./modules/forms/services/forms-handlers.service",
        export: "getDraftHandler",
      },
    },
    {
      kind: "action",
      name: "saveDraft",
      doc: null,
      http: { method: "PUT", path: "/forms/:key/draft", expose: true, auth: true },
      permission: {
        key: "settings.tenant.edit",
        scope: {
          from: {
            file: "./modules/forms/services/forms-handlers.service",
            export: "academyRoot",
          },
        },
      },
      idempotency: { op: "saveDraft:{req.key}" },
      audit: { action: "form_definition.draft_saved" },
      prepare: {
        file: "./modules/forms/services/forms-handlers.service",
        export: "prepareKey",
      },
      request: "SaveDraftRequest",
      response: "FormVersionWire",
      typeImports: [
        {
          from: "./modules/forms/services/wire.service",
          names: ["FormVersionWire", "SaveDraftRequest"],
        },
      ],
      handler: {
        file: "./modules/forms/services/forms-handlers.service",
        export: "saveDraftHandler",
      },
    },
    {
      kind: "action",
      name: "publishForm",
      doc: null,
      http: { method: "PUT", path: "/forms/:key/publish", expose: true, auth: true },
      permission: {
        key: "settings.tenant.edit",
        scope: {
          from: {
            file: "./modules/forms/services/forms-handlers.service",
            export: "academyRoot",
          },
        },
      },
      idempotency: { op: "publish:{req.key}" },
      audit: { action: "form_definition.published" },
      prepare: {
        file: "./modules/forms/services/forms-handlers.service",
        export: "prepareKey",
      },
      request: "PublishRequest",
      response: "FormVersionWire",
      typeImports: [
        {
          from: "./modules/forms/services/wire.service",
          names: ["FormVersionWire", "PublishRequest"],
        },
      ],
      handler: {
        file: "./modules/forms/services/forms-handlers.service",
        export: "publishFormHandler",
      },
    },
    {
      kind: "query",
      name: "getPublishedForm",
      doc: "What a renderer draws: a published version only, for any member of the academy.",
      http: { method: "GET", path: "/forms/:key", expose: true, auth: true },
      permission: "member",
      prepare: {
        file: "./modules/forms/services/forms-handlers.service",
        export: "prepareKey",
      },
      request: "GetPublishedRequest",
      response: "FormVersionWire",
      typeImports: [
        {
          from: "./modules/forms/services/wire.service",
          names: ["FormVersionWire", "GetPublishedRequest"],
        },
      ],
      handler: {
        file: "./modules/forms/services/forms-handlers.service",
        export: "getPublishedFormHandler",
      },
      // a published form's definition: no person in it
      meta: { risk: "L0", public: true },
    },
    {
      kind: "action",
      name: "discardDraft",
      doc: "Throw the open draft away; the published versions (and their submissions) stay untouched.",
      http: { method: "DELETE", path: "/forms/:key/draft", expose: true, auth: true },
      permission: {
        key: "settings.tenant.edit",
        scope: {
          from: {
            file: "./modules/forms/services/forms-handlers.service",
            export: "academyRoot",
          },
        },
      },
      idempotency: { op: "discardDraft:{req.key}" },
      audit: { action: "form_definition.draft_discarded" },
      prepare: {
        file: "./modules/forms/services/forms-handlers.service",
        export: "prepareKey",
      },
      request: "PublishRequest",
      response: "{ key: string; version: number }",
      typeImports: [{ from: "./modules/forms/services/wire.service", names: ["PublishRequest"] }],
      handler: {
        file: "./modules/forms/services/forms-handlers.service",
        export: "discardDraftHandler",
      },
    },
    {
      kind: "action",
      name: "assignForm",
      doc: "Choose which published form a target (registration, enrolment) asks, or none.",
      http: { method: "PUT", path: "/forms/targets/:target", expose: true, auth: true },
      permission: {
        key: "settings.tenant.edit",
        scope: {
          from: {
            file: "./modules/forms/services/forms-handlers.service",
            export: "academyRoot",
          },
        },
      },
      idempotency: { op: "assign:{req.target}" },
      audit: { action: "form_definition.assigned" },
      prepare: {
        file: "./modules/forms/services/forms-handlers.service",
        export: "prepareAssign",
      },
      request: "AssignRequest",
      response: "{ target: string; formKey: string | null }",
      typeImports: [{ from: "./modules/forms/services/wire.service", names: ["AssignRequest"] }],
      handler: {
        file: "./modules/forms/services/forms-handlers.service",
        export: "assignFormHandler",
      },
    },
  ],
  handWritten: {
    endpoints: [
      { export: "formForTarget", file: "./modules/forms/actions/forms-internal.action" },
      { export: "checkSubmission", file: "./modules/forms/actions/forms-internal.action" },
    ],
  },
});
