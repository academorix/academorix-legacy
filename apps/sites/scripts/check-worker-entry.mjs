#!/usr/bin/env node
// Build gate (review S3): the sites Worker must be deployed with the credential-stripping entry
// in EVERY environment. Production's session cookie is `Domain=academorix.com` and reaches both
// `*.sites.academorix.com` and `*.sites-staging.academorix.com`; a deploy whose entry is
// OpenNext's bare worker would hand that cookie to app code. `build:cf` runs this first, so such
// a deploy fails before anything is uploaded.
//
//   node scripts/check-worker-entry.mjs            check this app
//   import { workerEntryProblems } from …          for the tests
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ENTRY = "custom-worker.mjs";

/** Problems with a wrangler.jsonc + entry source pair (empty = fine). */
export function workerEntryProblems(wranglerJsonc, entrySource) {
  const out = [];
  const config = wranglerJsonc
    .replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "")
    .replace(/\s\/\/ .*$/gm, "");
  const mains = [...config.matchAll(/"main"\s*:\s*"([^"]*)"/g)].map((m) => m[1]);
  if (mains.length === 0) out.push('wrangler.jsonc has no "main"');
  // Environments inherit the top-level `main`; one that names its own must name the wrapper too.
  for (const m of mains) if (m !== ENTRY) out.push(`"main" is "${m}", not "${ENTRY}"`);
  const entry = entrySource.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  if (!/openNext\.fetch\(\s*withoutCredentials\(request\)/.test(entry))
    out.push(`${ENTRY} does not pass requests through withoutCredentials`);
  if (!/withoutSetCookie\(/.test(entry)) out.push(`${ENTRY} does not strip Set-Cookie`);
  if (!/withResponseHeaders\(/.test(entry)) out.push(`${ENTRY} does not set the response headers`);
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const problems = workerEntryProblems(
    readFileSync(join(root, "wrangler.jsonc"), "utf8"),
    readFileSync(join(root, ENTRY), "utf8"),
  );
  if (problems.length) {
    console.error(`sites Worker entry check failed:\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`sites Worker entry: ${ENTRY} in every environment`);
}
