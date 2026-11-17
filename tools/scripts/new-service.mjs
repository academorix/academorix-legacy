#!/usr/bin/env node
// Scaffold a new Encore service in the declaration format (platform foundations F10, option B of 17 Nov).
//
//   node tools/scripts/new-service.mjs <group>/<name> [--root <dir>] [--dry-run]
//
// Writes services/<group>/<name>/ with:
//   service.declaration.ts  defineService: database, idempotency, audit and standard erasure
//   queries/list-items.query.ts + items.ts + wire.ts   one starter query and its handler (printed through
//                           tools/scripts/lib/gen-service/write-format.mjs, the printer of the split format)
//   entities.ts, field-classes.ts, migrations/1_init.up.sql   one tenant-owned example table, RLS ENABLE + FORCE
//   isolation.test.ts, migrations.test.ts, erasure.test.ts   the test shells (lib/testing suites)
//   AGENTS.md (with the PII table), README.md
// and then runs the generator (tools/scripts/gen-service.mjs) on it, which writes encore.service.ts, db.ts,
// orm.ts, cache.ts, audit-publish.ts, support-recorder.ts, erasure.ts and api.ts. This script never writes a
// generated file by hand: the whole folder is read and checked by the generator on a virtual folder first,
// and nothing is written when it refuses.
//
// Options: --root <dir>  the repository root to write under (default: this repository); use a temporary
//                        folder to try it, a real service is made by a person who then owns it
//          --dry-run     do everything, including the generator's proof, and write nothing
// Refuses: a group that is not one of services/README.md's, a name that is not lower kebab-case, a folder that
// exists, a name another service already has (Encore service names are global).
import { existsSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { generate, oxfmt } from "./gen-service.mjs";
import { printEndpointFile, printServiceFile } from "./lib/gen-service/write-format.mjs";
import { toText } from "./lib/findings.mjs";
import {
  GROUPS,
  SERVICE_NAME,
  listFiles,
  loadTs,
  normaliseServiceId,
  overlayIo,
  snake,
  toolsRoot,
  writeAll,
} from "./lib/scaffold.mjs";

export class ScaffoldError extends Error {}

/** The middlewares every service has today (the 44 hand-written ones and the converted seven). */
export const STANDARD_MIDDLEWARES = [
  "principalGuard",
  "readOnlyAuthExposed",
  "readOnlyAuthInternal",
  "readOnlyGuard",
  "impersonationGuard(supportRecorder)",
];

// ---- the texts ----------------------------------------------------------------------------------

const entitiesTs = ({ table }) => `import { tenantColumns, tenantFilters } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/**
 * The example entity: replace it with the service's own. A tenant-owned table has the tenant filter
 * and \`...tenantColumns()\`; its migration enables and forces RLS. The id is a plain uuid until the
 * entity has a public id kind (packages/academorix/domain/src/ids.ts): then \`id: publicIdPk("<kind>")\`,
 * and only then may the id leave the service on the wire (an internal uuid never does).
 */
export const ItemRow = defineEntity({
  name: "ItemRow",
  tableName: "${table}",
  filters: tenantFilters(),
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    name: p.text(),
    createdAt: p.datetime().columnType("timestamptz"),
    updatedAt: p.datetime().columnType("timestamptz"),
  },
});

export type Item = InferEntity<typeof ItemRow>;
`;

const fieldClassesTs = ({ name }) => `import { defineFieldClasses } from "@academorix/audit";

/*
 * The data class of every field of this service's entities (platform foundations F7): data and a
 * report, nothing reads it at run time. Read by \`tools/scripts/field-classes.mjs\` into
 * \`docs/privacy/field-classes.json\`. Keys: the \`name\` of the entity in \`entities.ts\`, then the
 * property name. Classes: public, internal, personal, special, secret.
 *
 * ${name}: the example item holds a label the academy types; no personal data. Change the class when
 * the service's own fields hold a person's data, and say so in the PII table of AGENTS.md.
 */
export const FIELD_CLASSES = defineFieldClasses({
  ItemRow: {
    tenantId: "internal",
    id: "internal",
    name: "internal",
    createdAt: "internal",
    updatedAt: "internal",
  },
});
`;

const wireTs = () => `import type { Query } from "encore.dev/api";

// API wire types use plain strings for Encore compatibility.

/** One item as the API shows it. The row's id stays inside until the entity has a public id kind. */
export interface ItemWire {
  name: string;
  createdAt: string;
}

export interface ListItemsRequest {
  /** How many items, newest first: 1 to 100, 50 when absent. */
  limit?: Query<number>;
}
`;

const itemsTs = () => `import type { ActionContext } from "../../lib/kit/action";

import { ItemRow } from "./entities";
import type { ItemWire, ListItemsRequest } from "./wire";

/*
 * The handler of the starter query (declared in queries/list-items.query.ts). A handler is a plain
 * function: the generated wrapper in api.ts checks the permission, opens the tenant transaction and
 * passes \`ctx.em\`. It imports nothing from \`encore.dev\` and never reads a tenant from the request.
 */

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 100;

/** The page size: the request's \`limit\` kept between 1 and MAX_LIMIT; 50 when it is absent. */
export function pageSize(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) return DEFAULT_LIMIT;
  return Math.min(Math.max(Math.trunc(limit), 1), MAX_LIMIT);
}

/** The academy's newest items. The tenant filter and RLS decide which rows exist for the caller. */
export async function listItemsHandler(
  ctx: ActionContext,
  req: ListItemsRequest,
): Promise<{ items: ItemWire[] }> {
  const rows = await ctx.em.find(
    ItemRow,
    {},
    { orderBy: { createdAt: "desc" }, limit: pageSize(req.limit) },
  );
  return {
    items: rows.map((row) => ({ name: row.name, createdAt: row.createdAt.toISOString() })),
  };
}
`;

const migrationSql = ({
  name,
  table,
}) => `-- ${name}: the example table of the scaffold (tools/scripts/new-service.mjs). Replace it with the service's own.
-- Tenant-owned: tenant_id, RLS ENABLE + FORCE, a policy on app.tenant_id. A new tenant table in a later
-- migration (a new numbered file, never an edit of this one) does the same and joins migrations.test.ts,
-- isolation.test.ts and the erasure test.

CREATE TABLE ${table} (
  tenant_id   uuid NOT NULL,
  id          uuid PRIMARY KEY,
  name        text NOT NULL,
  created_at  timestamptz NOT NULL,
  updated_at  timestamptz NOT NULL
);
CREATE INDEX ${table}_tenant_idx ON ${table} (tenant_id);

ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;
CREATE POLICY ${table}_tenant_isolation ON ${table}
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
CREATE POLICY ${table}_migration_bypass ON ${table}
  USING (current_setting('app.bypass_rls', true) = 'on')
  WITH CHECK (current_setting('app.bypass_rls', true) = 'on');
`;

const isolationTestTs = ({
  name,
  client,
  table,
}) => `/* oxlint-disable vitest/no-standalone-expect -- every case below runs inside an it() that tenantIsolationSuite registers. */
import { randomUUID } from "node:crypto";

import { withTenant } from "@academorix/db";
import { expect } from "vitest";
import { ${client}, tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, testSlug } from "../../lib/testing";
import { tenantIsolationSuite } from "../../lib/testing/isolation";
import { ItemRow } from "./entities";
import { getOrm } from "./orm";

/*
 * Tenant isolation, written with tenantIsolationSuite (lib/testing/isolation.ts): tenant B sees none of
 * tenant A's rows, RLS is fail-closed, an ORM query outside withTenant is refused and B cannot insert a
 * row for A. A service that gets, updates or deletes a record by id adds a \`notFound\` case for each
 * (tenant B calling A's record is \`not_found\`, never \`permission_denied\`).
 */
interface World {
  tenantId: string;
  rootPath: string;
  owner: AuthData;
}

async function provision(label: string): Promise<World> {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: \`\${label} group\`,
    slug: testSlug(label),
    name: \`\${label} academy\`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  return {
    tenantId: t.tenantId,
    rootPath: t.rootPath,
    owner: authAs({
      tenantID: t.tenantId,
      grants: [grant("owner", t.rootPath)],
      name: \`\${label} owner\`,
    }),
  };
}

const item = (tenantId: string, name: string) => ({
  id: randomUUID(),
  tenantId,
  name,
  createdAt: new Date(),
  updatedAt: new Date(),
});

tenantIsolationSuite<World>({
  name: "${name}",
  orm: getOrm,

  setup: async () => {
    const A = await provision("${snake(name).slice(0, 4)}a");
    const B = await provision("${snake(name).slice(0, 4)}b");
    const orm = await getOrm();
    await withTenant(orm, A.owner, async (em) => {
      em.create(ItemRow, item(A.tenantId, "Starter item"));
      await em.flush();
    });
    return { A, B, data: undefined };
  },

  checks: [
    {
      title: "list: B's items hold none of A's",
      run: async ({ A, B }) => {
        const mine = await ${client}.listItems({}, { authData: A.owner });
        expect(mine.items.map((i) => i.name)).toContain("Starter item");
        const theirs = await ${client}.listItems({}, { authData: B.owner });
        expect(theirs.items).toEqual([]);
      },
    },
  ],

  notFound: [],

  rows: {
    count: async (em) => ({ items: await em.count(ItemRow, {}) }),
  },

  failClosed: { tables: ["${table}"] },

  ormGuard: { query: (em) => em.find(ItemRow, {}), pattern: /filter 'tenant'/ },

  withCheck: {
    insert: async (em, { A }) => {
      em.create(ItemRow, item(A.tenantId, "Stolen"));
      await em.flush();
    },
  },
});
`;

const migrationsTestTs = ({
  name,
  table,
}) => `import { migrationsSuite } from "../../lib/testing/migrations";
import { getOrm } from "./orm";

/* ${name} migrations, written with migrationsSuite (lib/testing/migrations.ts). */
migrationsSuite({
  name: "${name}",
  orm: getOrm,
  // A new tenant-owned table is added here, in the same change as its migration.
  tenantTables: ["${table}"],
  // Every table of this service is tenant-owned: none is left without RLS.
  globalTables: [],
});
`;

const erasureTestTs = ({ name, table }) => `import { fromPublicId } from "@academorix/db";

import { erasureSuite } from "../../lib/testing/erasure";
import { onTenantErasure } from "./erasure";
import { getOrm } from "./orm";

/*
 * ${name}'s tenant-erasure handler, written with erasureSuite (lib/testing/erasure.ts): \`due\`
 * hard-deletes the academy's rows (and only them); \`requested\` / \`cancelled\` change nothing; a
 * redelivery is a no-op.
 */
erasureSuite({
  name: "${name}",
  orm: getOrm,
  handler: onTenantErasure,
  table: "${table}",
  seed: (em, tenantId) =>
    em.execute(
      \`INSERT INTO ${table} (tenant_id, id, name, created_at, updated_at)
       VALUES (?::uuid, gen_random_uuid(), 'Starter item', now(), now())\`,
      [fromPublicId("tenant", tenantId)],
    ),
});
`;

const agentsMd = ({ id, name, table }) => `# ${name} — agent notes

- Owner: not yet assigned (put the agent or person who owns this service here).
- Every query runs in \`withTenant\` / \`withScope\` (the generated wrapper opens it); tenant and scope come only
  from AuthData, never from a request body or query. Money is integer minor units.
- A new tenant-owned table: RLS \`ENABLE\` + \`FORCE\` in its migration, a row in \`migrations.test.ts\`, rows in
  \`isolation.test.ts\` (tenant B cannot list, read, update or delete tenant A's rows) and a check that
  erasure empties it.
- A new migration is a new numbered file; an applied migration is never edited.
- Secrets: none. A secret is declared with \`secret("Name")\`; its value is set by a human.

## PII

| Table / field | Class | Who reads it |
| ------------- | ----- | ------------ |
| \`${table}\` (name, timestamps) | internal (a label the academy types; no personal data) | any member of the academy |

Change the table when the service holds a person's data: name the fields, their class (see
\`field-classes.ts\`) and who may read them.

## Generated files

- The service is declared in \`service.declaration.ts\` (literals only; the generator reads it, never runs it) and
  one file per endpoint in \`actions/*.action.ts\` and \`queries/*.query.ts\`.
  \`node tools/scripts/gen-service.mjs ${id}\` writes \`encore.service.ts\`, \`db.ts\`, \`orm.ts\`, \`cache.ts\`,
  \`audit-publish.ts\`, \`support-recorder.ts\`, \`erasure.ts\` and \`api.ts\`; \`--check\` exits 1 when one is stale,
  missing or edited by hand. **Never edit those eight files**: change a declaration and run the command.
- A new endpoint: \`node tools/scripts/new-endpoint.mjs ${id} <name> --kind action|query ...\`.
`;

const readmeMd = ({ id, name, table }) => `# ${name}

Starter service made by \`tools/scripts/new-service.mjs\`. Replace this paragraph with what the service owns and
what it does not.

## Run

\`\`\`bash
pnpm --filter @academorix/backend dev
pnpm --filter @academorix/backend test -- ${name}
\`\`\`

## Tables (tenant-owned, RLS ENABLE + FORCE)

| Table | PII | Notes |
| ----- | --- | ----- |
| \`${table}\` | no | the example table of the scaffold: replace it |

## Generated files

\`service.declaration.ts\` declares the service (name, middlewares, database, idempotency, audit, erasure) and
\`queries/\` and \`actions/\` hold one declaration per endpoint. \`node tools/scripts/gen-service.mjs ${id}\` turns
them into \`encore.service.ts\`, \`db.ts\`, \`orm.ts\`, \`cache.ts\`, \`audit-publish.ts\`, \`support-recorder.ts\`,
\`erasure.ts\` and \`api.ts\`; \`--check\` fails when one is stale. See \`AGENTS.md\` for the rules.
`;

// ---- the service --------------------------------------------------------------------------------

/** The model of the scaffold, as the generator would read it (a split service: endpoints become files). */
export function starterModel({ name }) {
  const query = {
    kind: "query",
    name: "listItems",
    doc: `\`GET /${name}/items\` — the academy's newest items (at most 100).`,
    http: { method: "GET", path: `/${name}/items`, expose: true, auth: true },
    permission: "member",
    request: "ListItemsRequest",
    response: "{ items: ItemWire[] }",
    typeImports: [{ from: "./wire", names: ["ItemWire", "ListItemsRequest"] }],
    handler: { file: "./items", export: "listItemsHandler" },
    meta: { risk: "L0" },
  };
  return {
    name,
    summary: `${name} — starter service made by tools/scripts/new-service.mjs: one tenant-owned table and one query. Replace this line with what the service owns.`,
    middlewares: [...STANDARD_MIDDLEWARES],
    database: { name: snake(name), migrations: "./migrations", entities: ["ItemRow"] },
    idempotency: { keyspace: "idempotencyStore", hours: 24 },
    audit: { recorders: ["recordAudit", "recordSystemAudit"] },
    erasure: {
      mode: "standard",
      summary: `${name}'s part of tenant erasure (docs/policies/tenant-erasure.md): on \`due\`, hard-delete every tenant-owned table. \`requested\` / \`cancelled\` change nothing. Idempotent: a redelivery deletes zero rows.`,
    },
    endpoints: [query],
    handWritten: { endpoints: [] },
  };
}

/** Folder checks that need the disk: the group, the name, no folder, no service of that name anywhere. */
export function checkTarget({ id, root }) {
  const parts = id.split("/");
  if (parts.length !== 2 || !parts[0] || !parts[1])
    throw new ScaffoldError(`usage: new-service.mjs <group>/<name> (got "${id}")`);
  const [group, name] = parts;
  if (!GROUPS.includes(group))
    throw new ScaffoldError(
      `"${group}" is not a service group; the groups are ${GROUPS.join(", ")} (services/README.md). A new group is an owner decision.`,
    );
  if (!SERVICE_NAME.test(name))
    throw new ScaffoldError(
      `"${name}" is not a service name: lower case words joined with "-" (for example "front-desk").`,
    );
  const base = join(root, "services");
  if (existsSync(join(base, id)))
    throw new ScaffoldError(`services/${id} already exists; this script only makes new services.`);
  if (existsSync(base))
    for (const g of readdirSync(base)) {
      const other = join(base, g, name);
      if (existsSync(other) && statSync(other).isDirectory())
        throw new ScaffoldError(
          `a service called "${name}" already exists at services/${g}/${name}; Encore service names are global.`,
        );
    }
  return { group, name };
}

/**
 * Build the whole folder in memory and prove it with the generator: `{ id, files, generated, hash }`
 * (`files` sorted by path, `{ path, text }` relative to the repository root). Throws a ScaffoldError with the
 * generator's findings when it refuses; nothing is written here.
 */
export function buildService({ id, root = toolsRoot, ts = loadTs() }) {
  const { name } = checkTarget({ id, root });
  const table = `${snake(name)}_items`;
  const client = snake(name);
  const vars = { id, name, table, client };
  const fmt = (path, text) => oxfmt(`services/${id}/${path}`, text);
  const declared = starterModel({ name });

  const authored = [];
  const add = (path, text, { format = true } = {}) =>
    authored.push({ path, text: format ? fmt(path, text) : text });

  add(
    "service.declaration.ts",
    printServiceFile(declared, {
      serviceId: id,
      order: ["listItems"],
      header: ` * The declaration of the ${name} service: what tools/scripts/gen-service.mjs reads (it never runs\n * this file) to write encore.service.ts, db.ts, orm.ts, cache.ts, audit-publish.ts,\n * support-recorder.ts, erasure.ts and api.ts. Literals only. Each endpoint is one file in actions/ or\n * queries/ (docs/plans/encore-declaration-format-2026-11.md).`,
      format: oxfmt,
    }),
    { format: false },
  );
  const q = printEndpointFile(declared.endpoints[0], {
    serviceId: id,
    key: "item.list",
    format: oxfmt,
  });
  add(q.path, q.text, { format: false });
  add("items.ts", itemsTs(vars));
  add("wire.ts", wireTs(vars));
  add("entities.ts", entitiesTs(vars));
  add("field-classes.ts", fieldClassesTs(vars));
  add("migrations/1_init.up.sql", migrationSql(vars), { format: false });
  add("isolation.test.ts", isolationTestTs(vars));
  add("migrations.test.ts", migrationsTestTs(vars));
  add("erasure.test.ts", erasureTestTs(vars));
  add("AGENTS.md", agentsMd(vars), { format: false });
  add("README.md", readmeMd(vars), { format: false });

  const overlay = new Map(authored.map((f) => [`services/${id}/${f.path}`, f.text]));
  const g = generate({ root, id, ts, io: overlayIo(root, overlay) });
  if (g.findings.length)
    throw new ScaffoldError(
      `the generator refused the scaffold; nothing was written:\n${toText(g.findings)}`,
    );
  const files = [...authored, ...g.files.map((f) => ({ path: f.name, text: f.text }))]
    .map((f) => ({ path: `services/${id}/${f.path}`, text: f.text }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return {
    id,
    files,
    generated: new Set(g.files.map((f) => `services/${id}/${f.name}`)),
    hash: g.hash,
  };
}

/** What a person does next; printed after a run. */
export function nextSteps({ id, name }) {
  return [
    "next steps (this script edits none of them):",
    `  1. Replace the summary in services/${id}/service.declaration.ts, then run: node tools/scripts/gen-service.mjs ${id}`,
    "  2. Replace the example table, entity, wire types and query with the service's own; new endpoints:",
    `       node tools/scripts/new-endpoint.mjs ${id} <name> --kind action|query --method <M> --path </p> --permission <key|member>`,
    "  3. Give the entity a public id kind (packages/academorix/domain/src/ids.ts, then pnpm ids:types) before an id leaves the service.",
    `  4. Fill the PII table in services/${id}/AGENTS.md and the classes in field-classes.ts.`,
    "  5. If the service belongs to an add-on, map it in tools/scripts/data/service-apps.json (see its $comment).",
    "  6. node tools/scripts/api-inventory.mjs, then pnpm api:catalogue, then pnpm privacy:field-classes: the new rows are generated files.",
    `  7. Tests run once, at the end of the workflow (the isolation, migrations and erasure tests of ${name} are shells ready to run).`,
  ].join("\n");
}

// ---- command line -------------------------------------------------------------------------------

function main(argv) {
  const flag = (n) => argv.includes(n);
  const value = (n) => {
    const i = argv.indexOf(n);
    return i >= 0 ? argv[i + 1] : null;
  };
  const positional = argv.filter((a, i) => !a.startsWith("--") && argv[i - 1] !== "--root");
  if (positional.length !== 1) {
    console.error(
      "usage: new-service.mjs <group>/<name> [--root <dir>] [--dry-run]\n  groups: " +
        GROUPS.join(", "),
    );
    return 2;
  }
  const root = value("--root") ? resolve(value("--root")) : toolsRoot;
  const id = normaliseServiceId(positional[0]);
  try {
    const built = buildService({ id, root });
    const dry = flag("--dry-run");
    if (!dry) writeAll(root, built.files);
    console.log(
      `new-service: ${dry ? "would write" : "wrote"} ${built.files.length} files into ${join(root, "services", id)} (declaration sha256 ${built.hash})`,
    );
    console.log(listFiles(built.files, { generated: built.generated }));
    console.log(nextSteps({ id, name: id.split("/")[1] }));
    return 0;
  } catch (e) {
    if (!(e instanceof ScaffoldError)) throw e;
    console.error(`new-service: ${e.message}`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exit(main(process.argv.slice(2)));
