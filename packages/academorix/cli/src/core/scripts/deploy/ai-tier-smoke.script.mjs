#!/usr/bin/env node
// The model tiers' staging smoke check (ACA-2616): calls `POST /ai/operator/tier-smoke` as the
// operator whose session token is in ACADEMORIX_OPS_TOKEN and prints one line per model.
// apps/academorix/help/src/internal/runbooks/ai-incidents.md §2 "Model tiers: staging smoke check".
//
//   ACADEMORIX_API_URL=https://<staging API host> node packages/academorix/cli/bin/academorix.mjs deploy ai-tier-smoke
//
// The token is read from the environment only, sent once as the bearer token and never printed
// or written anywhere. Exit 0: the run passed; 1: it did not; 2: the request itself failed.

/** The report as lines (pure, exported for the test). */
export function formatReport(r) {
  const lines = [`Region ${r.region}: ${r.pass ? "PASS" : "FAIL"}`];
  for (const t of r.tiers)
    lines.push(
      `  tier ${t.tier.padEnd(4)} ${t.model ?? "(refused value)"} → fallback ${t.fallback ?? "none"}`,
    );
  for (const m of r.models) {
    const why = m.reason ? ` ${m.reason}` : "";
    const http = m.httpStatus ? ` http ${m.httpStatus}` : "";
    const type = m.errorType ? ` ${m.errorType}` : "";
    const used = m.inEffectFor.length ? ` (in effect: ${m.inEffectFor.join(", ")})` : "";
    lines.push(
      `  ${m.status.toUpperCase().padEnd(7)} ${m.model}${used}${why}${http}${type} ${m.latencyMs} ms`,
    );
  }
  return lines;
}

async function main() {
  const base = (process.env.ACADEMORIX_API_URL ?? "").replace(/\/+$/, "");
  const token = process.env.ACADEMORIX_OPS_TOKEN ?? "";
  if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(base) || !token) {
    console.error(
      "Set ACADEMORIX_API_URL (https://<API host>) and ACADEMORIX_OPS_TOKEN (an operator session token).",
    );
    return 2;
  }
  let res;
  try {
    res = await fetch(`${base}/ai/operator/tier-smoke`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: "{}",
    });
  } catch (e) {
    console.error(`request failed: ${e instanceof Error ? e.name : "error"}`);
    return 2;
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || !Array.isArray(body.models)) {
    console.error(`HTTP ${res.status}: ${body?.code ?? "?"} ${body?.message ?? ""}`.trim());
    return 2;
  }
  for (const line of formatReport(body)) console.log(line);
  return body.pass ? 0 : 1;
}

if (import.meta.url === `file://${process.argv[1]}`) process.exit(await main());
