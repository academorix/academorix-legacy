// Query guard (row 14.26, services/README.md "Conventions"): an endpoint file never queries
// through the global EntityManager. node tools/scripts/guard-queries.mjs (pnpm queries:check;
// pnpm queries:test runs the self-test; the services lint runs it in CI).
//
// In services/**/api*.ts every query runs on the `em` that withTenant / withScope hands its
// callback. `orm.em` (the global manager: no tenant setting, no transaction) is a failure, unless
// the line or one of the two lines above carries `guard-queries: global <reason>` — reserved for
// tables that are global by design (known_tenants, a cron index).
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const DIRECT = /\borm\s*\.\s*em\b/g;
const ALLOW = /guard-queries:\s*global\s+\S/;

/** 1-based line numbers of direct queries in one source file (empty when the file is clean). */
export function directQueries(source) {
  const lines = source.split("\n");
  const hits = new Set();
  for (const m of source.matchAll(DIRECT)) {
    const i = source.slice(0, m.index).split("\n").length - 1;
    if (/^\s*(\/\/|\*)/.test(lines[i])) continue;
    if (lines.slice(Math.max(0, i - 2), i + 1).some((l) => ALLOW.test(l))) continue;
    hits.add(i + 1);
  }
  return [...hits];
}

/** Whether a path (relative to services/) is an endpoint file the guard covers. */
export function isEndpointFile(name) {
  return /(^|\/)api[\w-]*\.ts$/.test(name) && !name.endsWith(".test.ts");
}

function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("../../services", import.meta.url));
  const problems = [];
  for (const file of walk(root)) {
    const rel = relative(root, file);
    if (!isEndpointFile(rel)) continue;
    for (const line of directQueries(readFileSync(file, "utf8")))
      problems.push(
        `services/${rel}:${line}: query through orm.em — use the em from withTenant/withScope (or mark a global table with \`// guard-queries: global <reason>\`)`,
      );
  }
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  console.log("guard-queries: no direct queries in endpoint files");
}
