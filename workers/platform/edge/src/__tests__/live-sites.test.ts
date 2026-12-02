// ACA-2928 wave 3: the landing, help and status sites stay LIVE while the maintenance switch is on.
// Done-when line: "The landing, help and status sites stay live while the switch is on." Proved
// here against the edge's own switch logic (no deploy, no network): with the switch on by hand
// (Ops, `maintenance:manual`), on automatically (the cron after 3 failed `/health` checks) or with
// both on, every landing and help host of both environments is handed to its own Worker unchanged
// (any path, any method, any language), the status page's hosts never get the outage page, and
// none of these hosts even reads the switch: a broken or slow KV can never touch them. Each case
// also checks a console host in the same environment answers the outage page, so the switch was
// really on. Runbook: apps/academorix/docs/src/internal/runbooks/incident-annex-academorix.md section 4.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, test } from "node:test";

import { EDGE_HEADER, type Env, type Fetcher, handle } from "../main.ts";
import {
  effective,
  MAINTENANCE_KEYS,
  type MaintenanceKv,
  NEVER_SWITCHED,
  readMaintenance,
  resetMaintenanceCache,
  runMaintenanceCron,
  switchedHost,
} from "../functions/maintenance.ts";
import {
  type AppKey,
  BINDINGS,
  type EdgeEnv,
  type Resolution,
  TABLES,
} from "../functions/table.function.ts";
import { parseJsonc } from "./jsonc.ts";

const edgeDir = join(import.meta.dirname, "..", "..");
const wrangler = parseJsonc(readFileSync(join(edgeDir, "wrangler.jsonc"), "utf8"));

/** The apps whose hosts must stay live: the landing (`web`: apex, www, apps store) and help (`docs`). */
const LIVE_APPS: ReadonlySet<AppKey> = new Set<AppKey>(["web", "docs"]);

/** The status page's hosts (a DNS-only record to Better Stack; never the outage page). */
const STATUS_HOSTS = ["status.academorix.com", "staging.status.academorix.com"] as const;

/** Hosts that stay out of the edge (assets, downloads, the API): never the outage page either. */
const OUTSIDE_HOSTS = [
  "assets.academorix.com",
  "downloads.academorix.com",
  "api.academorix.com",
] as const;

/** The console host of each environment: the control that proves the switch is on. */
const CONSOLE_HOST: Readonly<Record<EdgeEnv, string>> = {
  production: "console.academorix.com",
  staging: "staging.console.academorix.com",
};

const ENVS: readonly EdgeEnv[] = ["production", "staging"];

/** The landing and help hosts of an environment, read from the host table (a new one is covered). */
function liveHosts(e: EdgeEnv): string[] {
  const hosts = Object.entries(TABLES[e].exact)
    .filter(([, app]) => LIVE_APPS.has(app))
    .map(([host]) => host);
  assert.ok(hosts.length >= 2, `${e}: the table lists no landing / help host`);
  return hosts;
}

/** Paths a visitor or a crawler asks for, including ones the switched hosts treat specially. */
const PATHS = [
  "/",
  "/pricing",
  "/ar/features?plan=club",
  "/en/articles/getting-started",
  "/_status.json",
  "/maintenance",
  "/api/demo-booking",
  "/assets/index-abc123.js",
  "/robots.txt",
] as const;

const METHODS = ["GET", "HEAD", "POST"] as const;

/** An in-memory KV namespace that counts reads (gets). */
function memoryKv(seed: Record<string, string> = {}) {
  const data = new Map(Object.entries(seed));
  const kv = {
    reads: 0,
    data,
    async get(key: string) {
      kv.reads++;
      return data.get(key) ?? null;
    },
    async put(key: string, value: string) {
      data.set(key, value);
    },
    async delete(key: string) {
      data.delete(key);
    },
  };
  return kv;
}

/** A manual switch that is on for another hour from the real clock (`handle` reads Date.now()). */
const manualOn = (): string => {
  const now = Date.now();
  return JSON.stringify({
    on: true,
    until: new Date(now + 3600_000).toISOString(),
    reason: "Database upgrade",
    by: "Ops",
    at: new Date(now).toISOString(),
    audited: true,
  });
};

/** What each app Worker received: the edge must hand the request on unchanged. */
interface Seen {
  readonly binding: string;
  readonly url: string;
  readonly method: string;
}

/** An env with every binding the environment's wrangler block declares, each one recording. */
function envWith(e: EdgeEnv, kv: MaintenanceKv, seen: Seen[]): Env {
  const block = e === "production" ? wrangler : wrangler.env[e];
  const fetchers = Object.fromEntries(
    (block.services as { binding: string }[]).map((s): [string, Fetcher] => [
      s.binding,
      {
        fetch: async (req: Request) => {
          seen.push({ binding: s.binding, url: req.url, method: req.method });
          return new Response(req.method === "HEAD" ? null : s.binding, { status: 200 });
        },
      },
    ]),
  );
  return { EDGE_ENV: e, ...fetchers, MAINTENANCE: kv };
}

const never = async (): Promise<boolean> => {
  throw new Error("the custom-domain lookup must not run for these hosts");
};

/** The three ways the switch can be on. */
type Mode = "manual" | "automatic" | "manual and automatic";
const MODES: readonly Mode[] = ["manual", "automatic", "manual and automatic"];

/** Failing `/health` (the API is down): a network error, as the cron sees it during an outage. */
const deadApi = async (): Promise<Response> => {
  throw new Error("connect ECONNREFUSED");
};

/** A KV namespace with the switch on in `mode`; the automatic one is set by the real cron. */
async function switchedOn(mode: Mode) {
  const kv = memoryKv(mode === "automatic" ? {} : { [MAINTENANCE_KEYS.manual]: manualOn() });
  if (mode !== "manual") {
    const t0 = Date.now() - 180_000;
    const env = { MAINTENANCE: kv, API_ORIGIN: "https://api.academorix.com" };
    for (let m = 0; m < 3; m++) await runMaintenanceCron(env, t0 + m * 60_000, deadApi);
    assert.equal(
      JSON.parse(kv.data.get(MAINTENANCE_KEYS.auto)!).on,
      true,
      "cron did not switch on",
    );
  }
  resetMaintenanceCache();
  const state = effective(await readMaintenance(kv, Date.now()), Date.now());
  assert.equal(state.on, true, `${mode}: the switch must be on`);
  resetMaintenanceCache();
  kv.reads = 0;
  return kv;
}

beforeEach(() => resetMaintenanceCache());

for (const e of ENVS) {
  for (const mode of MODES) {
    test(`${e}, switch on (${mode}): every landing and help host is handed to its own Worker, unchanged, on every path and method`, async () => {
      const kv = await switchedOn(mode);
      const seen: Seen[] = [];
      const env = envWith(e, kv, seen);
      for (const host of liveHosts(e)) {
        const app = TABLES[e].exact[host]!;
        for (const path of PATHS) {
          for (const method of METHODS) {
            const url = `https://${host}${path}`;
            const res = await handle(
              new Request(url, {
                method,
                headers: { "Accept-Language": "ar-AE,ar;q=0.9" },
                ...(method === "POST" ? { body: "{}" } : {}),
              }),
              env,
              never,
            );
            const what = `${e} ${mode}: ${method} ${url}`;
            assert.equal(res.status, 200, `${what} must stay live`);
            assert.equal(res.headers.get(EDGE_HEADER), app, `${what} must reach ${app}`);
            assert.equal(res.headers.get("Retry-After"), null, what);
            assert.deepEqual(seen.at(-1), { binding: BINDINGS[app], url, method }, what);
          }
        }
      }
      // None of them read the switch: a broken or slow KV can never touch the landing or help.
      assert.equal(kv.reads, 0, `${e} ${mode}: a live host read the switch`);
      // The control: the console in the same environment answers the outage page.
      const control = await handle(new Request(`https://${CONSOLE_HOST[e]}/`), env, never);
      assert.equal(control.status, 503, `${e} ${mode}: the switch was not on`);
      assert.equal(control.headers.get(EDGE_HEADER), "maintenance");
      assert.ok(kv.reads > 0);
    });
  }

  test(`${e}, switch on: help's old name (docs.) still redirects, never the outage page`, async () => {
    const env = envWith(e, await switchedOn("manual and automatic"), []);
    for (const [from, to] of Object.entries(TABLES[e].redirects ?? {})) {
      const res = await handle(new Request(`https://${from}/articles/x?y=1`), env, never);
      assert.equal(res.status, 301, from);
      assert.equal(res.headers.get("Location"), `https://${to}/articles/x?y=1`);
    }
  });

  test(`${e}, switch on: the status page's hosts and the hosts outside the edge never get the outage page`, async () => {
    const kv = await switchedOn("manual and automatic");
    const env = envWith(e, kv, []);
    for (const host of [...STATUS_HOSTS, ...OUTSIDE_HOSTS]) {
      for (const path of ["/", "/feed.rss", "/incident/123"]) {
        resetMaintenanceCache();
        const res = await handle(new Request(`https://${host}${path}`), env, never);
        assert.notEqual(res.status, 503, `${e}: ${host}${path}`);
        assert.notEqual(res.headers.get(EDGE_HEADER), "maintenance", `${e}: ${host}${path}`);
      }
    }
    assert.equal(kv.reads, 0, `${e}: the status page or an outside host read the switch`);
  });

  test(`${e}, switch on and the KV failing: the landing and help still answer`, async () => {
    const broken: MaintenanceKv = {
      get: async () => {
        throw new Error("kv down");
      },
      put: async () => undefined,
      delete: async () => undefined,
    };
    const env = envWith(e, broken, []);
    for (const host of liveHosts(e)) {
      const res = await handle(new Request(`https://${host}/`), env, never);
      assert.equal(res.status, 200, `${e}: ${host}`);
    }
  });
}

test("the status page's hosts never switch, whatever the table would make of them", () => {
  const kinds = ["app", "slug", "custom"] as const;
  for (const host of STATUS_HOSTS) {
    assert.ok(NEVER_SWITCHED.has(host), `${host} is not in NEVER_SWITCHED`);
    for (const kind of kinds)
      for (const app of Object.keys(BINDINGS) as AppKey[]) {
        const r: Resolution = { kind, app, binding: BINDINGS[app] };
        assert.equal(switchedHost(host, r, app), false, `${host} as ${kind} → ${app}`);
      }
  }
});

test("the landing, help, pitch and academy websites never switch on any host the table could give them", () => {
  const kinds = ["app", "slug", "custom"] as const;
  const neverApps: AppKey[] = ["web", "docs", "pitch", "sites"];
  for (const app of neverApps)
    for (const kind of kinds)
      for (const host of ["academorix.com", "help.academorix.com", "acme.academorix.site", "x.y"]) {
        const r: Resolution = { kind, app, binding: BINDINGS[app] };
        assert.equal(switchedHost(host, r, app), false, `${host} as ${kind} → ${app}`);
      }
});
