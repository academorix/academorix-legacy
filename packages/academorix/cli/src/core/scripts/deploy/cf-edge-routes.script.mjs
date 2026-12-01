#!/usr/bin/env node
// Point the zone routes the edge Worker owns at it, and hand back the ones it no longer owns
// (ACA-2088; runbook apps/academorix/docs/src/internal/runbooks/edge.md).
//
// The list of owned route patterns is workers/platform/edge/src/functions/owned.function.ts, per environment; every pattern the edge
// can own, with its fallback, is ROUTES in workers/platform/edge/src/functions/table.function.ts. After the edge Worker is deployed:
//   - an owned pattern whose route is missing is created for the edge Worker; one that points
//     elsewhere (a no-Worker exclusion of ACA-2032, or the app's Worker) is pointed at the edge;
//   - a pattern of ROUTES that is NOT owned but still points at the edge goes back to its fallback:
//     no Worker (the app's Custom Domain serves the host again) or the named app Worker.
// It never deletes a route, never touches a route outside ROUTES, and a second run changes nothing.
// A move or a rollback is therefore one line in owned.ts and one deploy.
//
// Usage: node packages/academorix/cli/bin/academorix.mjs deploy cf-edge-routes <staging|production> [--check-only]
// --check-only prints the plan and writes nothing. The staging run refuses (exit 1, no write) when its
// plan, or its owned list, touches a production pattern or Worker (refuseProductionTouch). The box's
// edge deploy (packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh staging edge) runs staging --check-only first and the
// real run only when that passed; production never runs here until the cutover (apps/academorix/docs/src/internal/runbooks/edge.md).
// Needs CLOUDFLARE_API_TOKEN (Zone read, Workers Routes edit) and CLOUDFLARE_ACCOUNT_ID (the edge
// job's GitHub Environment sets both): the zone is looked up by name AND account, so a token that
// also sees a same-named zone in another account can never move that zone's routes.
// Prints route patterns and Worker names only, never a token or the account id.
import { fileURLToPath } from "node:url";

import { OWNED } from "../../../../../../../workers/platform/edge/src/functions/owned.function.ts";
import {
  EDGE_WORKER,
  ROUTES,
  ZONE,
} from "../../../../../../../workers/platform/edge/src/functions/table.function.ts";

/** The routes of the zone this script manages; a pattern of another zone (`*.academorix.site/*`) is declared, not applied. */
export const routesOfZone = (routes) => routes.filter((r) => (r.zone ?? ZONE) === ZONE);

const API = "https://api.cloudflare.com/client/v4";

/** The zone lookup: by name and by account, never by name alone. */
export function zoneLookupPath(zoneName, accountId) {
  if (!accountId) throw new Error("an account id is required for the zone lookup");
  return `/zones?name=${encodeURIComponent(zoneName)}&account.id=${encodeURIComponent(accountId)}`;
}

/**
 * What to change. `zoneRoutes`: the zone's routes ({ id, pattern, script? }). Returns
 * { changes: [{ op: "create" | "update", id?, pattern, script: string | null, why }], errors: [] }.
 */
export function planRoutes({ zoneRoutes, catalogue, owned, edge }) {
  const errors = [];
  const changes = [];
  const known = new Map(catalogue.map((r) => [r.pattern, r]));
  for (const p of owned)
    if (!known.has(p))
      errors.push(
        `${p} is owned but not a route the edge can own (workers/platform/edge/src/functions/table.function.ts ROUTES)`,
      );
  const byPattern = new Map();
  for (const r of zoneRoutes) {
    if (byPattern.has(r.pattern)) errors.push(`two zone routes with the pattern ${r.pattern}`);
    byPattern.set(r.pattern, r);
  }
  if (errors.length) return { changes, errors };
  const ownedSet = new Set(owned);
  for (const route of catalogue) {
    const current = byPattern.get(route.pattern);
    const script = current?.script || null;
    if (ownedSet.has(route.pattern)) {
      if (!current)
        changes.push({
          op: "create",
          pattern: route.pattern,
          script: edge,
          why: "moved to the edge",
        });
      else if (script !== edge)
        changes.push({
          op: "update",
          id: current.id,
          pattern: route.pattern,
          script: edge,
          why: `moved to the edge (was ${script ?? "no Worker"})`,
        });
    } else if (current && script === edge) {
      changes.push({
        op: "update",
        id: current.id,
        pattern: route.pattern,
        script: route.fallback,
        why: `handed back to ${route.fallback ?? "no Worker (the app's Custom Domain)"}`,
      });
    }
  }
  return { changes, errors };
}

/**
 * The staging run's guard (ACA-2088): staging never touches a production route. A production
 * pattern is any pattern production's catalogue lists (its hosts, its catch-alls, and the
 * excluded hosts both tables share); a production Worker is the production edge or any Worker a
 * production route falls back to. Returns the refusals: an owned pattern that is a production
 * pattern, a change to one, and a change that would point a route at a production Worker. Empty
 * means the plan stays inside staging. It runs for --check-only and for the real run alike, before
 * any write.
 */
export function refuseProductionTouch({ changes, owned, productionPatterns, productionWorkers }) {
  const errors = [];
  for (const p of owned)
    if (productionPatterns.has(p))
      errors.push(`${p} is a production pattern: the staging route step never owns it`);
  for (const c of changes) {
    if (productionPatterns.has(c.pattern))
      errors.push(`${c.op} ${c.pattern} would touch a production pattern`);
    if (c.script && productionWorkers.has(c.script))
      errors.push(`${c.op} ${c.pattern} would point at the production Worker ${c.script}`);
  }
  return errors;
}

/** Production's patterns and Workers, as `refuseProductionTouch` wants them. */
export function productionScope(productionRoutes, productionEdge) {
  return {
    productionPatterns: new Set(productionRoutes.map((r) => r.pattern)),
    productionWorkers: new Set(
      [productionEdge, ...productionRoutes.map((r) => r.fallback)].filter(Boolean),
    ),
  };
}

async function main() {
  const [envName, flag] = process.argv.slice(2);
  if (envName !== "staging" && envName !== "production") {
    console.error("usage: cf-edge-routes.mjs <staging|production> [--check-only]");
    process.exit(2);
  }
  const checkOnly = flag === "--check-only";
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !account) {
    console.error("cf-edge-routes: CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are required");
    process.exit(2);
  }
  const cf = async (method, path, body) => {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.success === false) {
      const why = (json.errors ?? []).map((e) => `${e.code} ${e.message}`).join("; ");
      throw new Error(
        `${method} ${path.replace(/^\/zones\/[^/?]+/, "/zones/<zone>").replace(account, "<account>")}: HTTP ${res.status} ${why}`,
      );
    }
    return json;
  };
  const zone = (await cf("GET", zoneLookupPath(ZONE, account))).result?.[0];
  if (!zone || zone.account?.id !== account) {
    console.error(`cf-edge-routes: zone ${ZONE} not found in this account for this token`);
    process.exit(1);
  }
  const zoneRoutes = [];
  for (let page = 1; ; page++) {
    const json = await cf("GET", `/zones/${zone.id}/workers/routes?page=${page}&per_page=100`);
    zoneRoutes.push(...(json.result ?? []));
    const info = json.result_info;
    if (!info || page >= (info.total_pages ?? 1) || (json.result ?? []).length === 0) break;
  }
  const edge = EDGE_WORKER[envName];
  const { changes, errors } = planRoutes({
    zoneRoutes,
    catalogue: routesOfZone(ROUTES[envName]),
    owned: OWNED[envName],
    edge,
  });
  // Staging never touches a production route (also in --check-only, so the box's check-first step
  // refuses before anything is written). The production run is the cutover's own, through CI.
  if (envName === "staging")
    errors.push(
      ...refuseProductionTouch({
        changes,
        owned: OWNED.staging,
        ...productionScope(ROUTES.production, EDGE_WORKER.production),
      }),
    );
  if (errors.length) {
    console.error(`cf-edge-routes: refused:\n  ${errors.join("\n  ")}`);
    process.exit(1);
  }
  for (const c of changes) {
    console.log(
      `${checkOnly ? "would " : ""}${c.op} ${c.pattern} → ${c.script ?? "no Worker"} (${c.why})`,
    );
    if (checkOnly) continue;
    const body = c.script ? { pattern: c.pattern, script: c.script } : { pattern: c.pattern };
    if (c.op === "create") await cf("POST", `/zones/${zone.id}/workers/routes`, body);
    else await cf("PUT", `/zones/${zone.id}/workers/routes/${c.id}`, body);
  }
  console.log(
    `cf-edge-routes: ${envName}: the edge (${edge}) owns ${OWNED[envName].length} of ${routesOfZone(ROUTES[envName]).length} routes; ` +
      `${changes.length} change(s)${checkOnly ? " to make" : " made"}`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
