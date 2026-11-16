#!/usr/bin/env node
/*
 * Screens never import fixtures and never call fetch (AGENTS.md rule 1, applied to Oversight).
 *
 *   node scripts/check-no-fixtures.mjs          source: only src/lib/backend.ts may import the
 *                                               fixture or the HTTP adapter; nothing calls fetch,
 *                                               XMLHttpRequest, WebSocket, EventSource or sendBeacon.
 *   node scripts/check-no-fixtures.mjs --dist   build: fails when there is no dist/, when a source
 *                                               map was published in it, and, for a real-server build
 *                                               (VITE_OVERSIGHT_DATA=http, no VITE_OVERSIGHT_MOCK and no VITE_OVERSIGHT_MOCK_SERVICES), when
 *                                               any script holds a string only the fixture has (the
 *                                               sample authorities, officials, academies, the demo's
 *                                               storage key, the fake object store). For the other
 *                                               builds it checks the opposite: the fixture is there,
 *                                               so the check is not blind. The mode is read from the
 *                                               same environment variables the build was made with, or
 *                                               from `--data fixture|http` and `--mock`.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const app = join(dirname(fileURLToPath(import.meta.url)), "..");
const ALLOWED = new Set(["src/lib/backend.ts"]);
const ADAPTER =
  /from\s+["']@academorix\/oversight-api\/(fixture|http)["']|import\(\s*["']@academorix\/oversight-api\/(fixture|http)["']\s*\)/;
const DEEP = /["']@academorix\/oversight-api\/src\//;
const NETWORK =
  /\bfetch\s*\(|\bXMLHttpRequest\b|\bnew\s+WebSocket\b|\bnew\s+EventSource\b|\bsendBeacon\s*\(/;

function files(dir, match = /\.(ts|tsx)$/) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p, match));
    else if (match.test(name) && !name.endsWith(".test.ts")) out.push(p);
  }
  return out;
}

/** Strings that only the fixture adapter holds (ids, sample names, storage key, the fake store). */
const FIXTURE_ONLY = [
  "auth_nysa",
  "auth_cryso",
  "NYSA-DEMO",
  "National Youth Sport Authority",
  "Khalid Al Mansoori",
  "Elite Sports Academy",
  "Marina Gymnastics Club",
  "academorix.oversight.demo.v1",
  "fixture-object:",
];

const argAfter = (flag) => {
  const at = process.argv.indexOf(flag);
  return at >= 0 ? process.argv[at + 1] : undefined;
};

if (process.argv.includes("--dist")) {
  const dist = join(app, "dist");
  if (!existsSync(dist)) {
    console.error("check-no-fixtures: no dist/ (run the build first)");
    process.exit(1);
  }
  const maps = files(dist, /\.map$/);
  if (maps.length) {
    console.error(
      `check-no-fixtures: ${maps.length} source map(s) in dist/ (the demo address is public)`,
    );
    process.exit(1);
  }
  const data = argAfter("--data") ?? process.env.VITE_OVERSIGHT_DATA ?? "fixture";
  const mock =
    process.argv.includes("--mock") ||
    process.env.VITE_OVERSIGHT_MOCK === "1" ||
    // The hybrid (dev / e2e): the mock server answers the oversight service in the page.
    Boolean(process.env.VITE_OVERSIGHT_MOCK_SERVICES);
  const scripts = files(dist, /\.(m?js)$/);
  const holding = (needle) =>
    scripts.filter((f) => readFileSync(f, "utf8").includes(needle)).map((f) => relative(dist, f));
  if (data === "http" && !mock) {
    const leaks = FIXTURE_ONLY.flatMap((needle) =>
      holding(needle).map((f) => `${f} holds "${needle}"`),
    );
    if (leaks.length) {
      console.error("check-no-fixtures: the real-server build holds fixture code:");
      for (const l of leaks) console.error(`  ${l}`);
      process.exit(1);
    }
    console.log(
      `check-no-fixtures: dist ok (real server, no fixture in ${scripts.length} scripts)`,
    );
  } else {
    // The fixture (or the mock server behind the mock flag) must be there, or this check sees nothing.
    if (holding("auth_nysa").length === 0) {
      console.error(
        `check-no-fixtures: a ${data === "http" ? "mock" : "fixture"} build holds no fixture: the check cannot see (is the list of strings stale?)`,
      );
      process.exit(1);
    }
    if (data === "http" && mock)
      console.warn(
        "check-no-fixtures: dist ok, but this is a MOCK build (VITE_OVERSIGHT_MOCK=1): never deploy it",
      );
    else console.log("check-no-fixtures: dist ok (fixture build)");
  }
  process.exit(0);
}

const findings = [];
for (const file of files(join(app, "src"))) {
  const rel = relative(app, file);
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, i) => {
    const at = `${rel}:${i + 1}`;
    if (ADAPTER.test(line) && !ALLOWED.has(rel))
      findings.push(
        `${at}: imports an adapter; only src/lib/backend.ts may. Use the hooks of @academorix/oversight-api/react.`,
      );
    if (DEEP.test(line))
      findings.push(`${at}: deep import into the package's src/; import it by its exports.`);
    if (NETWORK.test(line) && !/^\s*(\/\/|\*|\/\*)/.test(line))
      findings.push(`${at}: calls the network; a screen reads and writes through the hooks only.`);
  });
}
if (findings.length) {
  console.error(`check-no-fixtures: ${findings.length} finding(s)`);
  for (const f of findings) console.error(`  ${f}`);
  process.exit(1);
}
console.log("check-no-fixtures: ok");
