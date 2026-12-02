#!/usr/bin/env node
// API load / p95 check (backlog 6.5). No dependencies: Node 20+ fetch.
//
//   API_URL=http://localhost:4000 node packages/academorix/cli/bin/academorix.mjs deploy load-test [path ...]
//
// Env: LOAD_DURATION_S (10) · LOAD_CONCURRENCY (10) · LOAD_P95_MS (500 budget) · LOAD_MAX_ERROR_RATE (0.01)
//      LOAD_TOKEN   optional bearer session token for `auth: true` paths (never printed)
//      LOAD_ALLOW_REMOTE=1  required to aim at a non-local host (GET only, so safe, but be polite)
// Paths default to /config/bootstrap. GET only: no writes, no tenant data created.
// Exit 1 when any path's p95 or error rate is over budget.
// shortcut: single process, closed-loop load; upgrade to k6 if we need arrival-rate or ramp profiles.
import { pathToFileURL } from "node:url";

export const percentile = (sorted, p) =>
  sorted.length
    ? sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]
    : NaN;

async function run(base, path, { seconds, concurrency, token }) {
  const lat = [];
  let errors = 0;
  const end = Date.now() + seconds * 1000;
  const worker = async () => {
    while (Date.now() < end) {
      const t = performance.now();
      try {
        const res = await fetch(base + path, {
          headers: token ? { authorization: `Bearer ${token}` } : {},
        });
        await res.arrayBuffer();
        if (res.status >= 400) errors++;
      } catch {
        errors++;
      }
      lat.push(performance.now() - t);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  lat.sort((a, b) => a - b);
  return {
    path,
    n: lat.length,
    errors,
    p50: percentile(lat, 50),
    p95: percentile(lat, 95),
    p99: percentile(lat, 99),
  };
}

async function main() {
  const base = (process.env.API_URL ?? "http://localhost:4000").replace(/\/$/, "");
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:|$|\/)/.test(base);
  if (!local && process.env.LOAD_ALLOW_REMOTE !== "1") {
    console.error(`refusing ${base}: not local (set LOAD_ALLOW_REMOTE=1 to override)`);
    process.exit(2);
  }
  const num = (k, d) => Number(process.env[k] ?? d);
  const opts = {
    seconds: num("LOAD_DURATION_S", 10),
    concurrency: num("LOAD_CONCURRENCY", 10),
    token: process.env.LOAD_TOKEN,
  };
  const budget = num("LOAD_P95_MS", 500);
  const maxErr = num("LOAD_MAX_ERROR_RATE", 0.01);
  const paths = process.argv.slice(2);
  let failed = false;
  for (const path of paths.length ? paths : ["/config/bootstrap"]) {
    const r = await run(base, path, opts);
    const rate = r.n ? r.errors / r.n : 1;
    const ok = r.p95 <= budget && rate <= maxErr;
    failed ||= !ok;
    console.log(
      `${ok ? "PASS" : "FAIL"} ${path} n=${r.n} err=${(rate * 100).toFixed(1)}% p50=${r.p50.toFixed(0)}ms p95=${r.p95.toFixed(0)}ms p99=${r.p99.toFixed(0)}ms (budget p95 ${budget}ms)`,
    );
  }
  process.exit(failed ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
