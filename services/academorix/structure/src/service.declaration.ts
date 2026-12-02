import { defineService } from "../../../platform/service-kit/kit/declaration";

/*
 * The declaration of the structure service: what packages/academorix/cli/src/core/scripts/gen/gen-service.script.mjs reads (it never
 * runs this file) to write encore.service.ts, db.ts, orm.ts, cache.ts, audit-publish.ts,
 * support-recorder.ts, erasure.ts and api.ts. Literals only. Texts (doc, request, response) are
 * copied character for character from the source they replace: the typed client copies each
 * doc, and the catalogue records each request text.
 */
export const declaration = defineService({
  name: "structure",
  summary: `structure — organizations, branches, teams hierarchy. Publishes structure-changed
events for denormalised copies.

A team IS a scope node (tenancy owns the tree). Structure keeps the profile and the
organization/branch/region registry; seasons, windows and age rules are tenancy's (row 2.40).`,
  middlewares: [
    "principalGuard",
    "readOnlyAuthExposed",
    "readOnlyAuthInternal",
    "readOnlyGuard",
    "impersonationGuard(supportRecorder)",
  ],
  database: {
    name: "structure",
    migrations: "./migrations",
    entities: ["OrganizationRow", "BranchRow", "RegionRow", "TeamProfileRow", "CustomAttributeRow"],
  },
  idempotency: { keyspace: "idempotencyStore", hours: 24 },
  audit: { recorders: ["recordAudit", "recordSystemAudit"] },
  erasure: {
    mode: "standard",
    summary: `structure's part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on \`due\`, hard-delete
every tenant-owned table — the academy's structure and custom attributes are operational
data. \`requested\` / \`cancelled\` change nothing. Idempotent: a redelivery deletes zero rows.`,
  },
  resources: {
    topics: [
      {
        name: "structure-changed",
        export: "structureChanged",
        file: "./modules/structure/events/structure-changed.event",
      },
    ],
  },
  endpoints: [
    {
      kind: "query",
      name: "adminStructure",
      doc: "List the tenant's structure tree (organizations → branches → teams).",
      http: { method: "GET", path: "/admin/structure", expose: true, auth: true },
      permission: { key: "structure.view", scope: null },
      request: null,
      response: "{ organizations: OrganizationWire[]; regions: RegionWire[] }",
      typeImports: [
        {
          from: "./modules/structure/functions/wire.function",
          names: ["OrganizationWire", "RegionWire"],
        },
      ],
      handler: {
        file: "./modules/structure/services/structure-tree.service",
        export: "adminStructureHandler",
      },
      meta: { risk: "L0", module: "structure" },
    },
    {
      kind: "query",
      name: "listCustomAttributes",
      doc: "`GET /structure/custom-attributes` — the academy's fields (bounded by MAX_CUSTOM_ATTRIBUTES).",
      http: { method: "GET", path: "/structure/custom-attributes", expose: true, auth: true },
      permission: "member",
      request: `{
    entityType?: Query<string>;
    includeArchived?: Query<boolean>;
  }`,
      response: "{ items: CustomAttributeWire[]; canManage: boolean }",
      typeImports: [
        {
          from: "./modules/structure/functions/custom-attributes.function",
          names: ["CustomAttributeWire"],
        },
      ],
      handler: {
        file: "./modules/structure/functions/custom-attributes.function",
        export: "listCustomAttributesHandler",
      },
      // the academy's field definitions: no person in them
      meta: { risk: "L0", module: "structure", public: true },
    },
    {
      kind: "action",
      name: "createCustomAttribute",
      doc: "`POST /structure/custom-attributes` — add a field.",
      http: { method: "POST", path: "/structure/custom-attributes", expose: true, auth: true },
      permission: { key: "structure.edit", scope: null },
      idempotency: { op: "createCustomAttribute" },
      audit: { action: "custom_attribute.created" },
      prepare: {
        file: "./modules/structure/functions/custom-attributes.function",
        export: "prepareCreateCustomAttribute",
      },
      request: "Idem & CustomAttributeDraftWire",
      response: "CustomAttributeWire",
      typeImports: [
        {
          from: "./modules/structure/functions/custom-attributes.function",
          names: ["CustomAttributeDraftWire", "CustomAttributeWire"],
        },
      ],
      handler: {
        file: "./modules/structure/functions/custom-attributes.function",
        export: "createCustomAttributeHandler",
      },
      meta: { risk: "L2", module: "structure" },
    },
    {
      kind: "action",
      name: "updateCustomAttribute",
      doc: `\`PATCH /structure/custom-attributes/:id\` — change the label, type or rules. The key, record
type and sport stay fixed; a change that could reject a stored value bumps \`version\`.`,
      http: { method: "PATCH", path: "/structure/custom-attributes/:id", expose: true, auth: true },
      permission: { key: "structure.edit", scope: null },
      idempotency: { op: "updateCustomAttribute" },
      audit: { action: "custom_attribute.updated" },
      prepare: {
        file: "./modules/structure/functions/custom-attributes.function",
        export: "prepareUpdateCustomAttribute",
      },
      request: `Idem & {
      id: string;
      type?: string;
      label?: CustomAttributeWire["label"];
      validation?: CustomAttributeWire["validation"];
    }`,
      response: "CustomAttributeWire",
      typeImports: [
        {
          from: "./modules/structure/functions/custom-attributes.function",
          names: ["CustomAttributeWire"],
        },
      ],
      handler: {
        file: "./modules/structure/functions/custom-attributes.function",
        export: "updateCustomAttributeHandler",
      },
      meta: { risk: "L2", module: "structure" },
    },
    {
      kind: "action",
      name: "archiveCustomAttribute",
      doc: `\`PUT /structure/custom-attributes/:id/archive\` — hide a field from new forms. Idempotent: a
second call is a no-op. Stored values are kept and keep rendering.`,
      http: {
        method: "PUT",
        path: "/structure/custom-attributes/:id/archive",
        expose: true,
        auth: true,
      },
      permission: { key: "structure.edit", scope: null },
      idempotency: { op: "archiveCustomAttribute" },
      audit: { action: "custom_attribute.archived" },
      prepare: {
        file: "./modules/structure/functions/custom-attributes.function",
        export: "prepareArchiveCustomAttribute",
      },
      request: "Idem & { id: string }",
      response: "CustomAttributeWire",
      typeImports: [
        {
          from: "./modules/structure/functions/custom-attributes.function",
          names: ["CustomAttributeWire"],
        },
      ],
      handler: {
        file: "./modules/structure/functions/custom-attributes.function",
        export: "archiveCustomAttributeHandler",
      },
      meta: { risk: "L2", module: "structure" },
    },
  ],
  handWritten: {
    endpoints: [
      { export: "demoCoverage", file: "./modules/structure/actions/demo-data.action" },
      { export: "seedDemoStructure", file: "./modules/structure/actions/demo-data.action" },
      { export: "purgeAll", file: "./modules/structure/actions/demo-purge.action" },
      { export: "purgeReviewTenant", file: "./modules/structure/actions/demo-purge.action" },
      { export: "purgeSample", file: "./modules/structure/actions/demo-purge.action" },
    ],
  },
});
