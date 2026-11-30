#!/usr/bin/env node
// RLS audit against the LOCAL databases of `encore run` (TASKLIST L.4 / BL 1.6).
//
//   node packages/academorix/cli/bin/academorix.mjs check run            # every database a service declares (new SQLDatabase("name"), found by content)
//   node packages/academorix/cli/bin/academorix.mjs check run people iam # just these
//
// Runs rls-verify.sql (catalog reads only) on each database and prints every table with a
// tenant_id that lacks ENABLE, FORCE or an app.tenant_id policy. Exit 1 when any table fails.
// Global-by-design tables (global-tables.json, each pinned by the service's migrations test) are
// reported as exempt, not failures. Connection URIs come from `encore db conn-uri` (local dev credentials) and are never printed.
//
// Staging / production: run the same SQL read-only through Encore Cloud (MCP `db_query`, one call
// per database) and record the result in cbc6fc6270:docs/history/audits/rls-staging-<date>.md.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { databaseNames } from "../../../api/functions/encore-databases.function.mjs";

const root = fileURLToPath(new URL("../../../../../../../..", import.meta.url));
const services = join(root, "services");
const sql = readFileSync(fileURLToPath(new URL("rls-verify.sql", import.meta.url)), "utf8");
const pg = createRequire(join(services, "package.json"))("pg");
const exempt = JSON.parse(
  readFileSync(fileURLToPath(new URL("global-tables.json", import.meta.url)), "utf8"),
);

// Found by what the code declares, wherever the file sits; fewer than the pinned floor is an error (lib/encore-databases.mjs).
const declared = process.argv.length > 2 ? [] : databaseNames(root);
const dbs = process.argv.length > 2 ? process.argv.slice(2) : declared;

let failed = 0;
for (const name of dbs) {
  let uri;
  try {
    uri = execFileSync("encore", ["db", "conn-uri", name], {
      cwd: services,
      encoding: "utf8",
    }).trim();
  } catch {
    console.error(`error: no local database '${name}' (is \`encore run\` up and migrated?)`);
    process.exit(2);
  }
  const client = new pg.Client({ connectionString: uri });
  await client.connect();
  const { rows: all } = await client.query(sql);
  await client.end();
  const rows = all.filter((r) => !(exempt[name] ?? []).includes(r.table));
  const skipped = all.length - rows.length;
  if (rows.length === 0)
    console.log(
      `ok   ${name}${skipped ? ` (${skipped} global-by-design, global-tables.json)` : ""}`,
    );
  else {
    failed++;
    console.log(`FAIL ${name}`);
    for (const r of rows)
      console.log(
        `     ${r.table}  enabled=${r.enabled} forced=${r.forced} policy=${r.has_policy}`,
      );
  }
}
console.log(
  `checked ${dbs.length} database(s); ${failed} with tables missing RLS ENABLE / FORCE / tenant policy`,
);
process.exit(failed === 0 ? 0 : 1);
