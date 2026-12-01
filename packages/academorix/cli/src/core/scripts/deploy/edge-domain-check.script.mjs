#!/usr/bin/env node
// One host, one owner (ACA-2177; runbook apps/academorix/help/src/internal/runbooks/edge.md, "One host, one owner").
//
// A host the edge Worker owns (workers/platform/edge/src/functions/owned.function.ts) must not ALSO be a Custom Domain or a second
// route of another Worker. Two attachments on one hostname are ambiguous: the edge serves the host
// today only because a zone route wins over a Custom Domain on this zone (ACA-2032). If that ever
// flipped, traffic would silently skip the edge, including the Ops Access check and the edge proof.
//
// Two modes, one verdict:
//   static <env>  reads what the repository DECLARES: every app's wrangler.jsonc (top level =
//                 production, `env.staging` = staging). No credential, no network. The test
//                 packages/academorix/cli/__tests__/deploy/edge-domain-check.test.mjs runs it on the real repository, so it is part
//                 of `pnpm academorix test ci`.
//   live <env>    reads what the zone HAS: the account's Workers Custom Domains and the zone's Workers
//                 routes (the same read endpoints as cf-host-routes.mjs). Needs CLOUDFLARE_API_TOKEN
//                 (Zone read, Workers Scripts read) and CLOUDFLARE_ACCOUNT_ID, e.g. through
//                 `box-secrets --`. Read only: it never changes anything.
//
// What counts as ambiguous, for each owned pattern `<host>/*` (an owned wildcard host such as
// `*-sites-staging.academorix.com/*` can only clash with a route of the same pattern):
//   - a Custom Domain on <host> that belongs to a Worker other than the edge;
//   - a route on <host> (any path pattern, including a no-Worker exclusion) other than the owned
//     pattern itself, or the owned pattern pointing at a Worker other than the edge.
// Less specific catch-alls (`*.academorix.com/*`, `*/*`) are NOT ambiguity: they are the table's
// fallbacks and a more specific route always wins over them.
//
// workers/platform/edge/src/functions/detach.function.ts lists the staging hosts whose Custom Domain the owner has not detached
// yet. They are reported as pending (exit 0). A listed host that is no longer ambiguous fails the
// static check (stale entry), and an ambiguity that is not listed fails both modes.
//
// Usage: node packages/academorix/cli/bin/academorix.mjs deploy edge-domain-check <static|live> <staging|production>
// Prints host names, route patterns and Worker names only, never a token or the account id.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { DETACH_PENDING } from "../../../../../../../workers/platform/edge/src/functions/detach.function.ts";
import { OWNED } from "../../../../../../../workers/platform/edge/src/functions/owned.function.ts";
import {
  EDGE_WORKER,
  ZONE,
} from "../../../../../../../workers/platform/edge/src/functions/table.function.ts";
import { zoneLookupPath } from "./cf-edge-routes.script.mjs";

const API = "https://api.cloudflare.com/client/v4";
const repo = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
);

/** The host part of a route pattern (`staging.ops.academorix.com/*` → `staging.ops.academorix.com`). */
export const hostOf = (pattern) => pattern.replace(/\/.*$/, "").toLowerCase();

/**
 * JSON with comments and trailing commas (a wrangler.jsonc) → the value. Comment markers inside a
 * string are kept; a comma before `}` or `]` is dropped.
 */
export function parseJsonc(text) {
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      out += c;
      if (c === "\\") out += text[++i] ?? "";
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
      out += c;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (c === "/" && text[i + 1] === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++;
      i++;
    } else out += c;
  }
  // A trailing comma: `,` followed (after blanks) by `}` or `]`, outside strings.
  let clean = "";
  inString = false;
  for (let i = 0; i < out.length; i++) {
    const c = out[i];
    if (inString) {
      clean += c;
      if (c === "\\") clean += out[++i] ?? "";
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
      clean += c;
    } else if (c === ",") {
      let j = i + 1;
      while (j < out.length && /\s/.test(out[j])) j++;
      if (out[j] !== "}" && out[j] !== "]") clean += c;
    } else clean += c;
  }
  return JSON.parse(clean);
}

/**
 * What one wrangler block declares: its Custom Domains ({ hostname, service }) and its other routes
 * ({ pattern, script }). A route is a string or { pattern, custom_domain?, zone_name? }.
 */
export function declarationsOf(block) {
  const customDomains = [];
  const routes = [];
  for (const r of block?.routes ?? []) {
    const pattern = typeof r === "string" ? r : r.pattern;
    if (typeof r !== "string" && r.custom_domain)
      customDomains.push({ hostname: hostOf(pattern), service: block.name });
    else routes.push({ pattern, script: block.name });
  }
  return { customDomains, routes };
}

/**
 * The app folders under `<root>/apps`: `apps/<app>`, or `apps/<product>/<app>` inside a product folder (one with no
 * wrangler.jsonc of its own, ACA-2841). The edge Worker is not an app: it sits in workers/.
 */
export function appFolders(root = repo) {
  const out = [];
  const dirs = (rel) =>
    readdirSync(join(root, rel), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => `${rel}/${e.name}`)
      .sort();
  for (const dir of dirs("apps")) {
    if (existsSync(join(root, dir, "wrangler.jsonc"))) out.push(dir);
    else out.push(...dirs(dir).filter((d) => existsSync(join(root, d, "wrangler.jsonc"))));
  }
  return out;
}

/** Every app's declarations for one environment, read from each app folder's wrangler.jsonc (appFolders). */
export function staticDeclarations(envName, root = repo) {
  const customDomains = [];
  const routes = [];
  for (const dir of appFolders(root)) {
    let config;
    try {
      config = parseJsonc(readFileSync(join(root, dir, "wrangler.jsonc"), "utf8"));
    } catch (e) {
      throw new Error(`${dir}/wrangler.jsonc: ${e instanceof Error ? e.message : e}`, {
        cause: e,
      });
    }
    const block = envName === "production" ? config : config.env?.[envName];
    if (!block?.name) continue;
    const d = declarationsOf(block);
    customDomains.push(...d.customDomains);
    routes.push(...d.routes);
  }
  return { customDomains, routes };
}

/**
 * The ambiguities: [{ host, kind: "custom-domain" | "route", worker: string | null, detail }].
 * `owned`: the edge's owned route patterns; `customDomains`: [{ hostname, service }]; `routes`:
 * [{ pattern, script? }] (no `script` = a no-Worker exclusion); `edge`: the edge Worker's name.
 */
export function findAmbiguities({ owned, customDomains, routes, edge }) {
  const found = [];
  for (const pattern of owned) {
    const host = hostOf(pattern);
    const wildcard = host.includes("*");
    if (!wildcard)
      for (const d of customDomains)
        if (d.hostname.toLowerCase() === host && d.service !== edge)
          found.push({
            host,
            kind: "custom-domain",
            worker: d.service,
            detail: `${host} is also a Custom Domain of ${d.service}`,
          });
    for (const r of routes) {
      const same = r.pattern === pattern;
      const sameHost = !wildcard && hostOf(r.pattern) === host;
      if (!same && !sameHost) continue;
      const script = r.script || null;
      // A route of the edge itself on the host (the owned one, or another pattern) is harmless.
      if (script === edge) continue;
      found.push({
        host,
        kind: "route",
        worker: script,
        detail: same
          ? `the owned route ${pattern} points at ${script ?? "no Worker"}, not the edge`
          : `${r.pattern} (${script ?? "no Worker"}) is a second route on ${host}`,
      });
    }
  }
  return found;
}

/**
 * The verdict. `pending`: hosts whose Custom Domain is not detached yet (workers/platform/edge/src/functions/detach.function.ts).
 * `stale`: report a pending host that is no longer ambiguous (static mode: the declaration is gone,
 * so the list entry must go in the same change).
 * Returns { errors: string[], pending: string[] }.
 */
export function judgeAmbiguities({ found, pending, stale, owned }) {
  const errors = [];
  const waiting = [];
  const listed = new Set(pending);
  const ownedHosts = new Set(owned.map(hostOf));
  for (const host of listed)
    if (!ownedHosts.has(host))
      errors.push(`${host} is in the detach list but the edge does not own it`);
  const hostsFound = new Set();
  for (const f of found) {
    hostsFound.add(f.host);
    if (listed.has(f.host)) waiting.push(f.detail);
    else errors.push(`${f.detail}; detach it (runbook: One host, one owner)`);
  }
  if (stale)
    for (const host of listed)
      if (ownedHosts.has(host) && !hostsFound.has(host))
        errors.push(
          `${host} is no longer ambiguous: take it out of workers/platform/edge/src/functions/detach.function.ts`,
        );
  return { errors, pending: waiting };
}

/** Static check for one environment (the repository's declarations). */
export function checkStatic(envName, root = repo) {
  const owned = OWNED[envName];
  const { customDomains, routes } = staticDeclarations(envName, root);
  const found = findAmbiguities({ owned, customDomains, routes, edge: EDGE_WORKER[envName] });
  return judgeAmbiguities({ found, pending: DETACH_PENDING[envName], stale: true, owned });
}

/** Live check for one environment from what the zone has (inputs already read from the API). */
export function checkLive(envName, { customDomains, routes }) {
  const owned = OWNED[envName];
  const found = findAmbiguities({ owned, customDomains, routes, edge: EDGE_WORKER[envName] });
  return judgeAmbiguities({ found, pending: DETACH_PENDING[envName], stale: false, owned });
}

/** Every page of a Cloudflare list endpoint; `cf` is `(path) => Promise<json>`. */
export async function allPages(cf, path) {
  const out = [];
  for (let page = 1; ; page++) {
    const sep = path.includes("?") ? "&" : "?";
    const json = await cf(`${path}${sep}page=${page}&per_page=100`);
    out.push(...(json.result ?? []));
    const info = json.result_info;
    if (!info || page >= (info.total_pages ?? 1) || (json.result ?? []).length === 0) break;
  }
  return out;
}

/** The zone's Custom Domains and routes through `cf` (read only). */
export async function readZone(cf, accountId) {
  const zone = (await cf(zoneLookupPath(ZONE, accountId))).result?.[0];
  if (!zone || zone.account?.id !== accountId)
    throw new Error(`zone ${ZONE} not found in this account for this token`);
  const customDomains = await allPages(
    cf,
    `/accounts/${accountId}/workers/domains?zone_id=${zone.id}`,
  );
  const routes = await allPages(cf, `/zones/${zone.id}/workers/routes`);
  return {
    customDomains: customDomains.map((d) => ({ hostname: d.hostname, service: d.service })),
    routes: routes.map((r) => ({ pattern: r.pattern, script: r.script })),
  };
}

function report(label, verdict) {
  for (const line of verdict.pending)
    console.log(`pending ${line} (workers/platform/edge/src/functions/detach.function.ts)`);
  if (verdict.errors.length) {
    console.error(`edge-domain-check: ${label}: ${verdict.errors.length} problem(s):`);
    for (const e of verdict.errors) console.error(`  ${e}`);
    return 1;
  }
  console.log(
    `edge-domain-check: ${label}: ok (${verdict.pending.length} host(s) still waiting for their Custom Domain to be detached)`,
  );
  return 0;
}

async function main() {
  const [mode, envName] = process.argv.slice(2);
  if (!["static", "live"].includes(mode) || !["staging", "production"].includes(envName)) {
    console.error("usage: edge-domain-check.mjs <static|live> <staging|production>");
    process.exit(2);
  }
  if (mode === "static") process.exit(report(`${envName} (repository)`, checkStatic(envName)));
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !account) {
    console.error("edge-domain-check: CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are required");
    process.exit(2);
  }
  const cf = async (path) => {
    const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.success === false) {
      const why = (json.errors ?? []).map((e) => `${e.code} ${e.message}`).join("; ");
      throw new Error(
        `GET ${path.replace(/^\/zones\/[^/?]+/, "/zones/<zone>").replace(account, "<account>")}: HTTP ${res.status} ${why}`,
      );
    }
    return json;
  };
  let zone;
  try {
    zone = await readZone(cf, account);
  } catch (e) {
    console.error(`edge-domain-check: ${e instanceof Error ? e.message : e}`);
    process.exit(2);
  }
  process.exit(report(`${envName} (zone)`, checkLive(envName, zone)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
