// Academorix file contract:
// Purpose: The declaration of the forms service, the one file encore-gen generates the root files from.
// Boundary: what service.declaration declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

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
  order: [
    "listForms",
    "getDraft",
    "saveDraft",
    "publishForm",
    "getPublishedForm",
    "discardDraft",
    "assignForm",
  ],
  handWritten: {
    endpoints: [
      { export: "formForTarget", file: "./src/modules/forms/actions/forms-internal.action" },
      { export: "checkSubmission", file: "./src/modules/forms/actions/forms-internal.action" },
    ],
  },
});
