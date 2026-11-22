#!/usr/bin/env node
// Every app host on the zone answers with its own app, not the console (ACA-2032).
//
// Why: the console Worker claims two catch-all zone routes on purpose (apps/console/wrangler.jsonc):
// `*.academorix.com/*` for academy hosts (<slug>.academorix.com) and `*/*` for academies' own
// domains (Cloudflare for SaaS). In practice those routes win over another Worker's Custom Domain,
// so each app host also needs a zone route `<host>/*` with NO Worker, which lets its Custom Domain
// serve it. Those exclusions used to be made by hand; a host without one (staging.help on 22 Nov)
// silently showed the console sign-in page.
//
// What it does, after a frontends deploy (tools/scripts/deploy-frontends.sh):
//   1. lists the account's Workers Custom Domains on the zone;
//   2. for each one served by a Worker other than the console's, adds the `<host>/*` route with no
//      Worker when no route with exactly that pattern exists. It only ever adds: it never changes or
//      deletes a route, and a second run changes nothing;
//   3. fetches https://<host>/ for those hosts and fails when one answers from the console Worker
//      (its X-Academorix-App: console header, or the console's page title), retrying for route
//      propagation.
//
// Usage: node tools/scripts/cf-host-routes.mjs <zone> [--check-only]
// Needs CLOUDFLARE_API_TOKEN (the deploy's own token: Zone read, Workers Routes edit, Workers Scripts read) and
// CLOUDFLARE_ACCOUNT_ID (optional: the zone's account otherwise). Prints host names and route patterns only, never a token.
const API = "https://api.cloudflare.com/client/v4";
const CONSOLE_WORKERS = /^academorix-console(-staging)?$/;
const CONSOLE_TITLE = "<title>Academorix Console";
const CONSOLE_HEADER = "x-academorix-app"; // every console Worker answer carries "console" (ACA-2032)

const [zoneName, flag] = process.argv.slice(2);
if (!zoneName) {
  console.error("usage: cf-host-routes.mjs <zone> [--check-only]");
  process.exit(2);
}
const checkOnly = flag === "--check-only";
const token = process.env.CLOUDFLARE_API_TOKEN;
let account = process.env.CLOUDFLARE_ACCOUNT_ID;
if (!token) {
  console.error("cf-host-routes: CLOUDFLARE_API_TOKEN is required");
  process.exit(2);
}

async function cf(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    const why = (json.errors ?? []).map((e) => `${e.code} ${e.message}`).join("; ");
    throw new Error(
      `${method} ${account ? path.replace(account, "<account>") : path}: HTTP ${res.status} ${why}`,
    );
  }
  return json;
}

/** Every page of a list endpoint. */
async function all(path) {
  const out = [];
  for (let page = 1; ; page++) {
    const sep = path.includes("?") ? "&" : "?";
    const json = await cf("GET", `${path}${sep}page=${page}&per_page=100`);
    out.push(...(json.result ?? []));
    const info = json.result_info;
    if (!info || page >= (info.total_pages ?? 1) || (json.result ?? []).length === 0) break;
  }
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const zones = await cf("GET", `/zones?name=${encodeURIComponent(zoneName)}`);
const zone = zones.result?.[0];
if (!zone) {
  console.error(`cf-host-routes: zone ${zoneName} not found for this token`);
  process.exit(1);
}
account ||= zone.account?.id; // the zone's own account when CLOUDFLARE_ACCOUNT_ID is not set

const domains = (await all(`/accounts/${account}/workers/domains?zone_id=${zone.id}`)).filter(
  (d) => !CONSOLE_WORKERS.test(d.service),
);
const routes = await all(`/zones/${zone.id}/workers/routes`);
const patterns = new Set(routes.map((r) => r.pattern));

let added = 0;
for (const d of domains) {
  const pattern = `${d.hostname}/*`;
  if (patterns.has(pattern)) continue;
  if (checkOnly) {
    console.log(`missing exclusion: ${pattern} (Custom Domain of ${d.service})`);
    continue;
  }
  await cf("POST", `/zones/${zone.id}/workers/routes`, { pattern });
  patterns.add(pattern);
  added++;
  console.log(`added exclusion: ${pattern} (no Worker; Custom Domain of ${d.service} serves it)`);
}
console.log(
  `cf-host-routes: ${domains.length} non-console Custom Domains on ${zoneName}; ${added} exclusion(s) added`,
);

const wrong = [];
// A route just added can take a little while to reach every edge: wait longer before the first look.
if (added > 0) await sleep(30_000);
for (const d of domains) {
  let hit = null;
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const res = await fetch(`https://${d.hostname}/`, {
        redirect: "manual",
        signal: AbortSignal.timeout(15_000),
      });
      // The console marks every answer with a header; its sign-in page also carries its title.
      const marked = res.headers.get(CONSOLE_HEADER) === "console";
      const body = res.status >= 300 && res.status < 400 ? "" : await res.text();
      hit =
        marked || body.includes(CONSOLE_TITLE)
          ? `answers from the console Worker (HTTP ${res.status})`
          : null;
    } catch (e) {
      hit = null; // unreachable is not this check's concern (the app's own smoke covers serving)
      console.log(`note: ${d.hostname} did not answer (${e instanceof Error ? e.message : e})`);
    }
    if (!hit || attempt === 6) break;
    await sleep(10_000);
  }
  if (hit) wrong.push(`${d.hostname} (${d.service}) ${hit}`);
}
if (wrong.length) {
  console.error(`cf-host-routes: hosts served by the wrong app:\n  ${wrong.join("\n  ")}`);
  process.exit(1);
}
console.log(
  `cf-host-routes: every non-console Custom Domain on ${zoneName} answers with its own app`,
);
