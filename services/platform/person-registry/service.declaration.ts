// Academorix file contract:
// Purpose: The declaration of the person-registry service, the one file encore-gen generates the root files from.
// Boundary: what service.declaration declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { defineService } from "../../lib/kit/declaration";

/*
 * The declaration of the person-registry service: what tools/scripts/gen-service.mjs reads (it
 * never runs this file) to write encore.service.ts, db.ts, orm.ts, cache.ts, audit-publish.ts,
 * support-recorder.ts, cron.ts and api.ts. Literals only. Texts (summary, doc, request, response)
 * are copied character for character from the source they replace: the typed client copies each
 * doc and names each request type, and the catalogue records each request text.
 *
 * What differs from the services generated before it, each an order or meaning point kept:
 * `gate` is called before the session is read; `database.access: "global"` opens withGlobal (the
 * registry sets no tenant and its tables carry no RLS); `permission.scope: "anyGranted"` is
 * `a.grantedPaths.some((p) => can(a, key, p))` with the service's own stable code
 * `person_registry_missing_permission_<key>`; `registerPerson` judges its input BEFORE the
 * permission (`prepare.phase`); and the `idempotencyKey` of registerPerson, decideLinkRequest and
 * endLinkRequest is optional in the request type, which the typed client and the catalogue name.
 *
 * erasure.ts is hand-written (explicit DELETEs on three global tables) and stays. The
 * Academorix ID registry holds an ID, a salted DOB hash and the home pointer: nothing about what
 * is stored, logged, returned or audited changes.
 *
 * Written by hand, listed under handWritten: the lookups and link requests (the date of birth is
 * checked against a stored hash, an audit line is written before a refusal is thrown, cross-service
 * calls run between transactions or after them), the internal expiry job and the demo purges.
 */
export const declaration = defineService({
  name: "person-registry",
  summary: `person-registry — the Academorix ID (Global ID): a platform-level registry OUTSIDE every
tenant, holding only the ID, a DOB hash and the home tenant pointer. Lookups answer \`{found}\`
only; link requests need the family's consent (field allowlist; medical / safeguarding never).

BLOCKED on the data-residency decision: every endpoint answers failed_precondition unless
\`personRegistryEnabled\` (lib/env-config.ts) is true (tests run with it enabled).`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "readOnlyGuard",
    "impersonationGuard(supportRecorder)",
  ],
  database: { name: "person_registry", migrations: "./migrations", entities: [], access: "global" },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit", "recordSystemAudit"] },
  erasure: { mode: "hand" },
  gate: { file: "./registry", export: "gate" },
  generated: {
    crons: [
      {
        name: "person-registry-link-expiry",
        export: "_expiry",
        title: "Expire Academorix ID link requests unanswered for 14 days",
        schedule: "15 3 * * *",
        endpoint: { file: "./registry", export: "runLinkExpiry" },
      },
    ],
  },
  order: ["registerPerson", "sentLinks", "decideLinkRequest", "endLinkRequest"],
  handWritten: {
    endpoints: [
      { export: "lookupPerson", file: "./registry" },
      { export: "requestLink", file: "./registry" },
      { export: "receivedLinks", file: "./registry" },
      { export: "runLinkExpiry", file: "./registry" },
      { export: "linksOverview", file: "./views" },
      { export: "sharedRecord", file: "./views" },
      { export: "myAcademorixIds", file: "./views" },
      { export: "purgeAll", file: "./src/database/seeders/demo-purge.seeder" },
      { export: "purgeReviewTenant", file: "./src/database/seeders/demo-purge.seeder" },
    ],
  },
});
