#!/usr/bin/env node
// Host-to-app and security-header probe of the STAGING hosts behind the edge (ACA-2088 step 2).
//
//   node workers/platform/edge/src/__tests__/staging-headers.mjs
//
// Reads src/__tests__/host-matrix.json: for each staging host it sends one GET / (no redirect followed, no cookie,
// no credential) and checks that the answer is one of the host's statuses, that X-Academorix-Edge names
// the app the matrix expects (a host behind Cloudflare Access is answered by Access first: no edge header
// is expected there), and that every security header the app sets (CSP / frame-ancestors, HSTS,
// X-Frame-Options, Referrer-Policy, Permissions-Policy, ...) carries the listed value. The browser
// runner's specs (src/__tests__/browser) check the page itself; the runner cannot read response headers.
//
// STAGING ONLY: it refuses a host that is not a staging host and never reads a production one. Run it
// after the edge's staging deploy. Prints host names, statuses and header names only.
import { readFileSync } from "node:fs";

const say = (line) => process.stdout.write(`${line}\n`);

const matrix = JSON.parse(readFileSync(new URL("./host-matrix.json", import.meta.url), "utf8"));
if (matrix.env !== "staging") {
  console.error("staging-headers: the matrix is not a staging matrix");
  process.exit(2);
}

const STAGING_HOST = /(^|[.-])staging[.-]/;
const failed = [];

for (const entry of matrix.hosts) {
  if (!STAGING_HOST.test(entry.host)) {
    console.error(`staging-headers: ${entry.host} is not a staging host; refusing`);
    process.exit(2);
  }
  const problems = [];
  let status = 0;
  try {
    const res = await fetch(`https://${entry.host}/`, {
      redirect: "manual",
      headers: { "Cache-Control": "no-cache", "User-Agent": "academorix-edge-matrix" },
      signal: AbortSignal.timeout(15_000),
    });
    await res.arrayBuffer().catch(() => undefined);
    status = res.status;
    if (!entry.statuses.includes(status))
      problems.push(`status ${status}, expected one of ${entry.statuses.join("/")}`);
    const edge = res.headers.get("x-academorix-edge");
    if (!entry.access && edge !== entry.edge)
      problems.push(`X-Academorix-Edge ${edge ?? "missing"}, expected ${entry.edge}`);
    for (const h of entry.headers) {
      const got = res.headers.get(h.name);
      if (got === null) problems.push(`${h.name} missing`);
      else if (!got.includes(h.value)) problems.push(`${h.name} lacks "${h.value}"`);
    }
  } catch (e) {
    problems.push(`no answer (${e instanceof Error ? e.name : "error"})`);
  }
  say(`${problems.length ? "FAIL" : "ok  "} ${entry.host} -> ${entry.app} ${status}`);
  for (const p of problems) say(`       ${p}`);
  if (problems.length) failed.push(entry.host);
}

if (failed.length) {
  console.error(`staging-headers: ${failed.length} host(s) failed: ${failed.join(", ")}`);
  process.exit(1);
}
say(`staging-headers: ${matrix.hosts.length} staging host(s) answer as the matrix says`);
