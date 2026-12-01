#!/usr/bin/env node
// Pre-deploy check of the edge Worker's service bindings (ACA-2088, staging deploy fix of 29 Nov;
// runbook apps/academorix/help/src/internal/runbooks/edge.md).
//
// `wrangler deploy` fails the whole deploy on a service binding to a Worker that is not in the account
// (the staging edge once bound `academorix-oversight-staging`, which does not exist). This script runs
// BEFORE the deploy: it reads the services the deployed block of workers/platform/edge/wrangler.jsonc declares for
// the environment (production = the top level, staging = `env.staging`), lists the Workers of the
// Cloudflare account, and fails early, naming every bound Worker that is missing.
//
// Usage: node packages/academorix/cli/src/core/scripts/deploy/cf-edge-bindings.mjs <staging|production>
// Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID, the two values the edge job's GitHub Environment
// already sets for the deploy (the token needs Workers Scripts read, which the deploy token has): no new
// secret, nothing is written to a file. Prints binding names and Worker names only, never a token or the
// account id. Exit 0 = every bound Worker exists; 1 = one is missing or the list could not be read;
// 2 = usage or missing credentials.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const API = "https://api.cloudflare.com/client/v4";
const WRANGLER = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
  "workers",
  "platform",
  "edge",
  "wrangler.jsonc",
);

export const ENVS = ["staging", "production"];

/** JSONC to a value: comments out (strings respected), trailing commas out. */
export function parseJsonc(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      const start = i;
      for (i++; i < text.length && text[i] !== '"'; i++) if (text[i] === "\\") i++;
      out += text.slice(start, i + 1);
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end === -1) throw new Error("unterminated block comment");
      i = end + 1;
    } else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

/**
 * The service bindings the DEPLOYED block of `envName` declares: [{ binding, service }]. Production is
 * the top level of the file, staging is `env.staging`. The two `declared-*` blocks are never deployed
 * and never read here.
 */
export function boundServices(config, envName) {
  if (!ENVS.includes(envName)) throw new Error(`unknown environment ${envName}`);
  const block = envName === "production" ? config : config.env?.[envName];
  if (!block) throw new Error(`wrangler.jsonc has no ${envName} block`);
  return (block.services ?? []).map((s) => {
    if (typeof s?.binding !== "string" || typeof s?.service !== "string" || !s.service)
      throw new Error(`${envName}: a services entry needs a binding and a service name`);
    return { binding: s.binding, service: s.service };
  });
}

/** The bound services whose Worker is not in `existing` (a Set of Worker names), in declared order. */
export const missingWorkers = (bound, existing) => bound.filter((b) => !existing.has(b.service));

/**
 * The names of every Worker of the account. `fetchImpl` is `fetch` (injected so tests use a fake API).
 * The scripts list is one page today; a `result_info.total_pages` above 1 is followed all the same.
 */
export async function listWorkers({ fetchImpl, token, account }) {
  const names = new Set();
  const base = `/accounts/${encodeURIComponent(account)}/workers/scripts`;
  for (let page = 1; page <= 50; page++) {
    const path = page === 1 ? base : `${base}?page=${page}`;
    const res = await fetchImpl(`${API}${path}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.success === false) {
      const why = (json.errors ?? []).map((e) => `${e.code} ${e.message}`).join("; ");
      throw new Error(`GET /accounts/<account>/workers/scripts: HTTP ${res.status} ${why}`.trim());
    }
    for (const w of json.result ?? []) if (typeof w?.id === "string") names.add(w.id);
    const info = json.result_info;
    if (!info || page >= (info.total_pages ?? 1) || (json.result ?? []).length === 0) break;
  }
  return names;
}

/**
 * The whole check: { bound, missing }. Throws when the account's Worker list cannot be read (the
 * caller fails closed on it too: an unverified binding would fail the deploy later and less clearly).
 */
export async function checkBindings({ envName, config, fetchImpl, token, account }) {
  const bound = boundServices(config, envName);
  const existing = await listWorkers({ fetchImpl, token, account });
  return { bound, missing: missingWorkers(bound, existing) };
}

/** The lines the CLI prints for a result, and the exit code. */
export function report(envName, { bound, missing }) {
  if (missing.length === 0)
    return {
      code: 0,
      lines: [
        `cf-edge-bindings: ${envName}: all ${bound.length} bound Workers exist (${bound.map((b) => `${b.binding} → ${b.service}`).join(", ")})`,
      ],
    };
  return {
    code: 1,
    lines: [
      `cf-edge-bindings: ${envName}: refused: ${missing.length} bound Worker${missing.length === 1 ? " is" : "s are"} not in the account (wrangler would fail the deploy):`,
      ...missing.map((m) => `  ${m.binding} → ${m.service}`),
      "Deploy the missing Worker first, or take its binding out of workers/platform/edge/wrangler.jsonc (apps/academorix/help/src/internal/runbooks/edge.md).",
    ],
  };
}

async function main() {
  const [envName] = process.argv.slice(2);
  if (!ENVS.includes(envName)) {
    console.error("usage: cf-edge-bindings.mjs <staging|production>");
    process.exit(2);
  }
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !account) {
    console.error("cf-edge-bindings: CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are required");
    process.exit(2);
  }
  let result;
  try {
    const config = parseJsonc(readFileSync(WRANGLER, "utf8"));
    result = await checkBindings({ envName, config, fetchImpl: fetch, token, account });
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    console.error(
      `cf-edge-bindings: ${envName}: could not check the bound Workers: ${why.split(account).join("<account>")}`,
    );
    process.exit(1);
  }
  const { code, lines } = report(envName, result);
  for (const line of lines) (code === 0 ? console.log : console.error)(line);
  process.exit(code);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
