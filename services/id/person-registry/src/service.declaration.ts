import { defineService } from "../../../platform/service-kit/kit/declaration";

/*
 * The declaration of the person-registry service: what packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs reads (it
 * never runs this file) to write encore.service.ts, db.ts, orm.ts, cache.ts, audit-publish.ts,
 * support-recorder.ts, cron.ts and api.ts. Literals only. Texts (summary, doc, request, response)
 * are copied character for character from the source they replace: the typed client copies each
 * doc and names each request type, and the catalogue records each request text.
 *
 * What differs from the services generated before it, each an order or meaning point kept:
 * `gate` (`registryGate`) is called before the session is read, then the Global IDs module gate
 * (`meta.module`, ACA-2583); `database.access: "global"` opens withGlobal (the
 * registry sets no tenant and its tables carry no RLS); `permission.scope: "anyGranted"` is
 * `a.grantedPaths.some((p) => can(a, key, p))` with the service's own stable code
 * `person_registry_missing_permission_<key>`; `registerPerson` judges its input BEFORE the
 * permission (`prepare.phase`); decideLinkRequest and endLinkRequest authorise in their `prepare`
 * (`caller`, `async`), in front of the replay, since a replay never runs the handler (C-37,
 * ACA-830); and the `idempotencyKey` of registerPerson, decideLinkRequest and endLinkRequest is
 * optional in the request type, which the typed client and the catalogue name.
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
\`personRegistryEnabled\` (platform/service-kit/env-config.ts) is true (tests run with it enabled).`,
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
  gate: { file: "./modules/person_registry/actions/registry.action", export: "registryGate" },
  generated: {
    crons: [
      {
        name: "person-registry-link-expiry",
        export: "_expiry",
        title: "Expire Academorix ID link requests unanswered for 14 days",
        schedule: "15 3 * * *",
        endpoint: {
          file: "./modules/person_registry/actions/registry.action",
          export: "runLinkExpiry",
        },
      },
    ],
  },
  endpoints: [
    {
      kind: "action",
      name: "registerPerson",
      doc: "The home academy issues an ID for one of its athletes (idempotent per athlete).",
      http: { method: "POST", path: "/person-registry/persons", expose: true, auth: true },
      permission: { key: "athletes.edit", scope: "anyGranted" },
      idempotency: { op: "registerPerson" },
      audit: { action: "global_person.registered" },
      prepare: {
        file: "./modules/person_registry/services/links.service",
        export: "prepareRegisterPerson",
        phase: "beforePermission",
      },
      request: "RegisterRequest",
      response: "{ academorixId: string; created: boolean }",
      typeImports: [
        { from: "./modules/person_registry/services/wire.service", names: ["RegisterRequest"] },
      ],
      handler: {
        file: "./modules/person_registry/services/links.service",
        export: "registerPersonHandler",
      },
      meta: { risk: "L2", module: "globalIds" },
    },
    {
      kind: "query",
      name: "sentLinks",
      doc: "The caller's academy's requests (requester side).",
      http: {
        method: "GET",
        path: "/person-registry/link-requests/sent",
        expose: true,
        auth: true,
      },
      permission: { key: "person_links.view", scope: "anyGranted" },
      request: null,
      response: "{ links: LinkRequestWire[] }",
      typeImports: [
        { from: "./modules/person_registry/services/wire.service", names: ["LinkRequestWire"] },
      ],
      handler: {
        file: "./modules/person_registry/services/links.service",
        export: "sentLinksHandler",
      },
      meta: { risk: "L1", module: "globalIds" },
    },
    {
      kind: "action",
      name: "decideLinkRequest",
      doc: "The family approves (a subset) or declines. Only the home academy's deciders can.",
      http: {
        method: "POST",
        path: "/person-registry/link-requests/:id/decide",
        expose: true,
        auth: true,
      },
      permission: "member",
      idempotency: { op: "decideLink:{req.id}" },
      audit: { action: "person_link.decided" },
      prepare: {
        file: "./modules/person_registry/services/links.service",
        export: "authoriseDecideLink",
        caller: true,
        async: true,
      },
      request: "DecideRequest",
      response: "LinkRequestWire",
      typeImports: [
        {
          from: "./modules/person_registry/services/wire.service",
          names: ["DecideRequest", "LinkRequestWire"],
        },
      ],
      handler: {
        file: "./modules/person_registry/services/links.service",
        export: "decideLinkRequestHandler",
      },
      meta: { risk: "L3", module: "globalIds" },
    },
    {
      kind: "action",
      name: "endLinkRequest",
      doc: "The family revokes, or the requesting academy withdraws / ends.",
      http: {
        method: "POST",
        path: "/person-registry/link-requests/:id/end",
        expose: true,
        auth: true,
      },
      permission: "member",
      idempotency: { op: "endLink:{req.id}" },
      audit: { action: "person_link.ended" },
      prepare: {
        file: "./modules/person_registry/services/links.service",
        export: "authoriseEndLink",
        caller: true,
        async: true,
      },
      request: '{ idempotencyKey?: Header<"Idempotency-Key">; id: string }',
      response: "LinkRequestWire",
      typeImports: [
        { from: "./modules/person_registry/services/wire.service", names: ["LinkRequestWire"] },
      ],
      handler: {
        file: "./modules/person_registry/services/links.service",
        export: "endLinkRequestHandler",
      },
      meta: { risk: "L2", module: "globalIds" },
    },
  ],
  handWritten: {
    endpoints: [
      { export: "lookupPerson", file: "./modules/person_registry/actions/registry.action" },
      { export: "requestLink", file: "./modules/person_registry/actions/registry.action" },
      { export: "receivedLinks", file: "./modules/person_registry/actions/registry.action" },
      { export: "runLinkExpiry", file: "./modules/person_registry/actions/registry.action" },
      { export: "linksOverview", file: "./modules/person_registry/actions/views.action" },
      { export: "sharedRecord", file: "./modules/person_registry/actions/views.action" },
      { export: "myAcademorixIds", file: "./modules/person_registry/actions/views.action" },
      { export: "purgeAll", file: "./database/seeders/demo-purge.seeder" },
      { export: "purgeReviewTenant", file: "./database/seeders/demo-purge.seeder" },
    ],
  },
});
