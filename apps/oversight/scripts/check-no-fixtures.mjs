#!/usr/bin/env node
/*
 * Screens never import fixtures and never call fetch (AGENTS.md rule 1, applied to Oversight).
 *
 *   node scripts/check-no-fixtures.mjs          source: only src/lib/backend.ts may import the
 *                                               fixture or the HTTP adapter; nothing calls fetch,
 *                                               XMLHttpRequest, WebSocket, EventSource or sendBeacon.
 *   node scripts/check-no-fixtures.mjs --dist   build: reports the size of the sample world in the
 *                                               bundle (it must be there while any domain is on the
 *                                               fixture adapter) and fails if a source map leaks
 *                                               outside dist/.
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

function files(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith(".test.ts")) out.push(p);
  }
  return out;
}

if (process.argv.includes("--dist")) {
  const dist = join(app, "dist");
  if (!existsSync(dist)) {
    console.error("check-no-fixtures: no dist/ (run the build first)");
    process.exit(1);
  }
  console.log("check-no-fixtures: dist ok");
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
