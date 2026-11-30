// Query guard (row 14.26, services/README.md "Conventions"): an endpoint file never queries
// through the global EntityManager. node packages/academorix/cli/bin/academorix.mjs check queries (pnpm academorix check queries;
// pnpm academorix test check runs the self-test; the services lint runs it in CI).
//
// In services/**/api*.ts (and, after the unit-standard move, *.action.ts and *.query.ts) every query runs on the `em` that withTenant / withScope hands its
// callback. `orm.em` (the global manager: no tenant setting, no transaction) is a failure, unless
// the line or one of the two lines above carries `guard-queries: global <reason>` — reserved for
// tables that are global by design (known_tenants, a cron index).
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const DIRECT = /\borm\s*\.\s*em\b/g;
// A service file that declares an endpoint, whatever it is called (used by --report-uncovered only).
const DECLARES_ENDPOINT =
  /(?:^|\n)\s*(?:export\s+)?(?:const|let)\s+\w+\s*=\s*api(?:\.(?:raw|streamIn|streamOut|streamInOut))?\s*(?:<[^(]*>)?\s*\(/;
/**
 * The fewest endpoint files the guard may cover. It is the number covered when the floor was last set
 * (30 Nov 2026, 657 `*.action.ts`, `*.query.ts` and `api*.ts` files after the kind suffix; it was 63 `api*.ts` files on 17 Nov);
 * a rename that drops endpoint files out of the name patterns below makes the count fall under it and fails the run
 * instead of letting the guard pass on less.
 */
export const MIN_COVERED_FILES = 650;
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
  return /(^|\/)(api[\w-]*|[\w-]+\.(action|query))\.ts$/.test(name) && !name.endsWith(".test.ts");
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
  const root = fileURLToPath(new URL("../../../../../../../services", import.meta.url));
  const report = process.argv.includes("--report-uncovered");
  const problems = [];
  const uncovered = [];
  let covered = 0;
  for (const file of walk(root)) {
    const rel = relative(root, file);
    if (
      !rel.endsWith(".ts") ||
      rel.endsWith(".test.ts") ||
      /(^|\/)(encore\.gen|migrations)\//.test(rel)
    )
      continue;
    const source = readFileSync(file, "utf8");
    if (!isEndpointFile(rel)) {
      if (report && DECLARES_ENDPOINT.test(source)) {
        const lines = directQueries(source);
        uncovered.push(`services/${rel}${lines.length ? `:${lines.join(",")}` : ""}`);
      }
      continue;
    }
    covered += 1;
    for (const line of directQueries(source))
      problems.push(
        `services/${rel}:${line}: query through orm.em — use the em from withTenant/withScope (or mark a global table with \`// guard-queries: global <reason>\`)`,
      );
  }
  if (report) {
    // Information, never a failure: endpoint-declaring files the name patterns do not cover; a `:line` suffix is an unmarked orm.em.
    console.log(
      `guard-queries: ${covered} endpoint files covered, ${uncovered.length} endpoint-declaring files not covered`,
    );
    console.log(uncovered.join("\n"));
    process.exit(0);
  }
  if (covered < MIN_COVERED_FILES) {
    console.error(
      `guard-queries: covers ${covered} endpoint files, fewer than the floor of ${MIN_COVERED_FILES}: a renamed endpoint file fell out of isEndpointFile() and is no longer checked`,
    );
    process.exit(1);
  }
  if (problems.length) {
    console.error(problems.join("\n"));
    process.exit(1);
  }
  console.log(`guard-queries: no direct queries in ${covered} endpoint files`);
}
