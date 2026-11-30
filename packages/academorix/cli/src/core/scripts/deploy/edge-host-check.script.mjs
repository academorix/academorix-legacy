#!/usr/bin/env node
// Latency and error check of every host the edge Worker owns (ACA-2088; runbook apps/academorix/docs/src/internal/runbooks/edge.md).
// Runs after each edge deploy (frontends.yml job `edge`), so after every host move.
//
// For each owned route (workers/platform/edge/src/functions/owned.function.ts) it requests the route's probe host:
//   1. waits until an answer carries the edge's X-Academorix-Edge header (route propagation, up to
//      WAIT seconds), then
//   2. sends one warm-up request, not judged (a cold isolate or origin connection), then
//   3. sends ROUNDS requests (GET /, no redirects followed) and fails the host when an answer is
//      not what the route expects (2xx/3xx; 404 for reserved hosts; below 500 for website slug
//      families), when an answer lacks the edge header, or when the 90th percentile latency is
//      over BUDGET ms or the slowest over MAX ms (ACA-2183: one slow request in ten is tolerated
//      by the p90, a hang is still caught by the max).
//
// Usage: node packages/academorix/cli/bin/academorix.mjs deploy edge-host-check <staging|production>
//        [--rounds 10] [--budget-ms 1500] [--max-ms 6000] [--wait-s 120]
// No credential: plain HTTPS requests to public hosts. Prints host names, statuses and timings only.
import { fileURLToPath } from "node:url";

import { OWNED } from "../../../../../../../workers/platform/edge/src/functions/owned.function.ts";
import { ROUTES } from "../../../../../../../workers/platform/edge/src/functions/table.function.ts";

const EDGE_HEADER = "x-academorix-edge";

/** Nearest-rank percentile of an ascending list (p in 0..100). */
export const percentile = (sorted, p) =>
  sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];

export const statusOk = (expect, status) =>
  expect === "404"
    ? status === 404
    : expect === "below-500"
      ? status > 0 && status < 500
      : status >= 200 && status < 400;

/** samples: [{ status, ms, edge }] (edge = the header's value or null). Returns a list of problems. */
export function judge(samples, expect, { budgetMs, maxMs }) {
  const problems = [];
  const bad = samples.filter((s) => !statusOk(expect, s.status));
  if (bad.length)
    problems.push(
      `${bad.length}/${samples.length} answers not ${expect} (${[...new Set(bad.map((s) => s.status))].join(", ")})`,
    );
  const unmarked = samples.filter((s) => !s.edge);
  if (unmarked.length)
    problems.push(`${unmarked.length}/${samples.length} answers not served by the edge`);
  const ms = samples.map((s) => s.ms).sort((a, b) => a - b);
  if (ms.length) {
    const p90 = percentile(ms, 90);
    const max = ms[ms.length - 1];
    if (p90 > budgetMs) problems.push(`p90 ${p90} ms over the ${budgetMs} ms budget`);
    if (max > maxMs) problems.push(`slowest ${max} ms over ${maxMs} ms`);
  }
  return problems;
}

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? Number(process.argv[i + 1]) : fallback;
};

async function probe(host) {
  const start = performance.now();
  try {
    const res = await fetch(`https://${host}/`, {
      redirect: "manual",
      headers: { "Cache-Control": "no-cache", "User-Agent": "academorix-edge-check" },
      signal: AbortSignal.timeout(10_000),
    });
    await res.arrayBuffer().catch(() => undefined);
    return {
      status: res.status,
      ms: Math.round(performance.now() - start),
      edge: res.headers.get(EDGE_HEADER),
    };
  } catch {
    return { status: 0, ms: Math.round(performance.now() - start), edge: null };
  }
}

async function main() {
  const envName = process.argv[2];
  if (envName !== "staging" && envName !== "production") {
    console.error(
      "usage: edge-host-check.mjs <staging|production> [--rounds n] [--budget-ms n] [--max-ms n] [--wait-s n]",
    );
    process.exit(2);
  }
  const rounds = arg("rounds", 10);
  const limits = { budgetMs: arg("budget-ms", 1500), maxMs: arg("max-ms", 6000) };
  const waitS = arg("wait-s", 120);
  const owned = new Set(OWNED[envName]);
  const routes = ROUTES[envName].filter((r) => owned.has(r.pattern));
  if (!routes.length) {
    console.log(`edge-host-check: ${envName}: no host is on the edge yet; nothing to check`);
    return;
  }
  const failed = [];
  for (const r of routes) {
    const deadline = Date.now() + waitS * 1000;
    let first = await probe(r.probe);
    while (!first.edge && Date.now() < deadline) {
      await new Promise((ok) => setTimeout(ok, 10_000));
      first = await probe(r.probe);
    }
    await probe(r.probe); // warm-up, not judged
    const samples = [];
    for (let i = 0; i < rounds; i++) samples.push(await probe(r.probe));
    const problems = judge(samples, r.expect, limits);
    const ms = samples.map((s) => s.ms).sort((a, b) => a - b);
    const line = `${r.probe} (${r.pattern}): ${samples.map((s) => s.status).join(" ")}; median ${percentile(ms, 50)} ms, p90 ${percentile(ms, 90)} ms, slowest ${ms[ms.length - 1]} ms; served by ${samples[0]?.edge ?? "-"}`;
    console.log(`${problems.length ? "FAIL" : "ok  "} ${line}`);
    if (problems.length) failed.push(`${r.probe}: ${problems.join("; ")}`);
  }
  if (failed.length) {
    console.error(
      `edge-host-check: ${envName}: ${failed.length} host(s) failed:\n  ${failed.join("\n  ")}`,
    );
    process.exit(1);
  }
  console.log(
    `edge-host-check: ${envName}: ${routes.length} host(s) answer through the edge within budget`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
