#!/usr/bin/env node
// Every app host on the zone answers with its own app, not the console (ACA-2032).
//
// Why: the console Worker claims two catch-all zone routes on purpose (apps/academorix/console/wrangler.jsonc):
// `*.academorix.com/*` for academy hosts (<slug>.academorix.com) and `*/*` for academies' own
// domains (Cloudflare for SaaS). In practice those routes win over another Worker's Custom Domain,
// so each app host also needs a zone route `<host>/*` with NO Worker, which lets its Custom Domain
// serve it. Those exclusions used to be made by hand; a host without one (staging.help on 22 Nov)
// silently showed the console sign-in page.
//
// What it does, after a frontends deploy (packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh):
//   1. lists the account's Workers Custom Domains on the zone;
//   2. for each one served by a Worker other than the console's, adds the `<host>/*` route with no
//      Worker when no route with exactly that pattern exists. It only ever adds: it never changes or
//      deletes a route, and a second run changes nothing;
//   3. fetches https://<host>/ for those hosts and fails when one answers from the console Worker
//      (its X-Academorix-App: console header, or the console's page title), retrying for route
//      propagation.
//
// Academy websites (ACA-2095): after a sites deploy, pass the sites zone and `--sites prod|staging`
// (`academorix.site --sites prod`, `academorix.online --sites staging`). Then only the sites check
// runs: the environment's wildcard route must exist and point at its own Worker
// (`*.academorix.site/*` -> academorix-sites, `*.academorix.online/*` -> academorix-sites-staging;
// a missing one is added unless --check-only, an existing one is never changed), and a slug host
// (`routecheck.<apex>`) must answer from the sites Worker, not a console
// (packages/academorix/cli/src/core/deploy/functions/sites-routes.function.mjs). The Custom Domain pass above is for the console's
// catch-all routes on academorix.com and does not run on a sites zone.
//
// Usage: node packages/academorix/cli/bin/academorix.mjs deploy cf-host-routes <zone> [--check-only] [--sites prod|staging]
// Needs CLOUDFLARE_API_TOKEN (the deploy's own token: Zone read, Workers Routes edit, Workers Scripts read) and
// CLOUDFLARE_ACCOUNT_ID (optional: the zone's account otherwise). Prints host names and route patterns only, never a token.
import {
  SITES_ENVS,
  sitesProbeProblems,
  sitesRouteProblems,
} from "../../deploy/functions/sites-routes.function.mjs";

const API = "https://api.cloudflare.com/client/v4";
const CONSOLE_WORKERS = /^academorix-console(-staging)?$/;
const CONSOLE_TITLE = "<title>Academorix Console";
const CONSOLE_HEADER = "x-academorix-app"; // every console Worker answer carries "console" (ACA-2032)

const argv = process.argv.slice(2);
const sitesAt = argv.indexOf("--sites");
// The zone is the one argument that is neither a flag nor the value of --sites.
const zoneName = argv.find((a, i) => !a.startsWith("--") && !(sitesAt >= 0 && i === sitesAt + 1));
const sitesEnv = sitesAt >= 0 ? argv[sitesAt + 1] : null;
if (!zoneName || (sitesAt >= 0 && !Object.hasOwn(SITES_ENVS, sitesEnv ?? ""))) {
  console.error("usage: cf-host-routes.mjs <zone> [--check-only] [--sites prod|staging]");
  process.exit(2);
}
if (sitesEnv && zoneName !== SITES_ENVS[sitesEnv].zone) {
  console.error(`cf-host-routes: --sites ${sitesEnv} is for the ${SITES_ENVS[sitesEnv].zone} zone`);
  process.exit(2);
}
const checkOnly = argv.includes("--check-only");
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

if (sitesEnv) {
  // The academy-websites zone (ACA-2095): this environment's route exists and belongs to its
  // Worker, then a slug host answers from that Worker. Only ever adds the route; never changes one.
  const want = SITES_ENVS[sitesEnv];
  const zoneRoutes = await all(`/zones/${zone.id}/workers/routes`);
  let problems = sitesRouteProblems(sitesEnv, zoneRoutes);
  let addedRoute = false;
  if (problems.length && problems.every((p) => p.startsWith("missing zone route")) && !checkOnly) {
    await cf("POST", `/zones/${zone.id}/workers/routes`, {
      pattern: want.pattern,
      script: want.worker,
    });
    zoneRoutes.push({ pattern: want.pattern, script: want.worker });
    addedRoute = true;
    console.log(`added zone route: ${want.pattern} -> ${want.worker}`);
    problems = sitesRouteProblems(sitesEnv, zoneRoutes);
  }
  if (problems.length === 0) {
    if (addedRoute) await sleep(30_000); // a route just added takes a little while to reach every edge
    let res = null;
    for (let attempt = 1; attempt <= 6; attempt++) {
      try {
        const r = await fetch(`https://${want.probeHost}/`, {
          redirect: "manual",
          signal: AbortSignal.timeout(15_000),
        });
        const body = r.status >= 300 && r.status < 400 ? "" : await r.text();
        res = { status: r.status, appHeader: r.headers.get(CONSOLE_HEADER), body };
      } catch {
        res = null;
      }
      if (sitesProbeProblems(want.probeHost, res).length === 0 || attempt === 6) break;
      await sleep(10_000);
    }
    problems = sitesProbeProblems(want.probeHost, res);
  }
  if (problems.length) {
    console.error(`cf-host-routes: academy websites on ${zoneName}:\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }
  console.log(
    `cf-host-routes: the ${sitesEnv} academy-website route on ${zoneName} and a slug host answer from ${want.worker}`,
  );
  process.exit(0);
}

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
