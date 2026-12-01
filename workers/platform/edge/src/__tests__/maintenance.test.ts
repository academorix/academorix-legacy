// ACA-2928: maintenance mode at the edge. The host matrix (switched vs never switched, both
// environments), the outage answer's headers and page, the cron's failure streak, manual expiry, the
// in-isolate read cache, and the copies this Worker keeps of other apps' files (the outage words, the
// Ops Worker's keys, the shared KV namespace ids).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, test } from "node:test";

import * as opsSwitch from "../../../../../apps/academorix/ops/src/worker/maintenance.ts";
import { EDGE_HEADER, type Env, type Fetcher, handle } from "../main.ts";
import {
  autoChanged,
  effective,
  FAIL_STREAK_ON,
  MAINTENANCE_KEYS,
  type MaintenanceKv,
  nextAuto,
  opsPassThrough,
  READ_CACHE_MS,
  readMaintenance,
  resetMaintenanceCache,
  runMaintenanceCron,
} from "../functions/maintenance.ts";
import { outageLang } from "../functions/outage.ts";
import { BINDINGS, type EdgeEnv, PENDING_WORKERS, TABLES } from "../functions/table.function.ts";

const appsDir = join(import.meta.dirname, "..", "..", "..", "..", "..", "apps");
// Window B layout: the edge lives in workers/platform/edge, the Ops Worker in apps/academorix/ops.
const WRANGLER_DIRS: Record<string, string> = {
  edge: join(import.meta.dirname, "..", ".."),
  operator: join(appsDir, "academorix", "ops"),
};

/** JSONC → JSON (comments and trailing commas out; strings respected). */
function parseJsonc(text: string): any {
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
      i = text.indexOf("*/", i + 2) + 1;
    } else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}
const wrangler = (dir: string) =>
  parseJsonc(
    readFileSync(join(WRANGLER_DIRS[dir] ?? join(appsDir, dir), "wrangler.jsonc"), "utf8"),
  );

/** An in-memory KV namespace that counts reads. */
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

const NOW = Date.parse("2026-11-30T20:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const manualOn = (until = NOW + 3600_000) =>
  JSON.stringify({
    on: true,
    until: iso(until),
    reason: "Database upgrade",
    by: "Ops",
    at: iso(NOW),
    audited: true,
  });

const stub = (name: string): Fetcher => ({
  fetch: async () => new Response(name, { status: 200 }),
});
const never = async () => {
  throw new Error("lookup must not run");
};

/**
 * An env with every binding the wrangler block declares, and the switch on (manual). `handle` reads
 * the real clock, so this record ends an hour after the real now (a fixed NOW expired at 21:00Z).
 */
function envOn(
  e: EdgeEnv,
  kv: MaintenanceKv = memoryKv({ [MAINTENANCE_KEYS.manual]: manualOn(Date.now() + 3600_000) }),
): Env {
  const block = e === "production" ? wrangler("edge") : wrangler("edge").env[e];
  const stubs = Object.fromEntries(
    (block.services as { binding: string }[]).map((s) => [s.binding, stub(s.binding)]),
  );
  return { EDGE_ENV: e, ...stubs, MAINTENANCE: kv };
}

beforeEach(() => resetMaintenanceCache());

// --- the host matrix ----------------------------------------------------------------------------

const SWITCHED_APPS = new Set(["console", "ops", "oversight"]);

for (const e of ["production", "staging"] as const) {
  test(`${e}: with maintenance on, every console / Ops / Oversight host answers the outage page; no other host does`, async () => {
    for (const [host, app] of Object.entries(TABLES[e].exact)) {
      resetMaintenanceCache();
      const res = await handle(new Request(`https://${host}/`), envOn(e), never);
      if (SWITCHED_APPS.has(app)) {
        assert.equal(res.status, 503, `${e}: ${host} (${app}) must switch`);
        assert.equal(res.headers.get(EDGE_HEADER), "maintenance", `${e}: ${host}`);
      } else {
        assert.notEqual(res.status, 503, `${e}: ${host} (${app}) must never switch`);
        if (!PENDING_WORKERS[e].includes(app)) assert.equal(res.headers.get(EDGE_HEADER), app);
      }
    }
  });

  test(`${e}: with maintenance off (or no binding), nothing switches`, async () => {
    for (const env of [
      { ...envOn(e), MAINTENANCE: memoryKv() },
      { ...envOn(e), MAINTENANCE: undefined },
    ]) {
      for (const [host, app] of Object.entries(TABLES[e].exact)) {
        resetMaintenanceCache();
        const res = await handle(new Request(`https://${host}/`), env, never);
        assert.notEqual(res.status, 503, `${e}: ${host}`);
        if (!PENDING_WORKERS[e].includes(app)) assert.equal(res.status, 200, `${e}: ${host}`);
      }
    }
  });
}

test("production: academy hosts and custom hostnames that reach the console switch; websites, help, status, api never do", async () => {
  const env = envOn("production");
  const cases: [string, number][] = [
    ["acme.academorix.com", 503], // <slug>.academorix.com → console
    ["www.example-academy.com", 503], // a custom hostname → console
    ["console.academorix.com", 503],
    ["auth.academorix.com", 503],
    ["go.academorix.com", 503],
    ["ops.academorix.com", 503],
    ["academorix.com", 200],
    ["www.academorix.com", 200],
    ["help.academorix.com", 200],
    ["apps.academorix.com", 200],
    ["pitch.academorix.com", 200],
    ["acme.sites.academorix.com", 200], // academy website: its own outage page
    ["acme.academorix.site", 200],
    ["api.academorix.com", 404], // stays out of the edge
    ["assets.academorix.com", 404],
    ["downloads.academorix.com", 404],
    ["docs.academorix.com", 301],
    ["oversight.academorix.com", 404], // reserved in production
  ];
  for (const [host, status] of cases) {
    resetMaintenanceCache();
    const res = await handle(new Request(`https://${host}/x`), env, never);
    assert.equal(res.status, status, host);
  }
  // The status page never switches, even if a request for it ever reached the edge.
  resetMaintenanceCache();
  const status = await handle(new Request("https://status.academorix.com/"), env, never);
  assert.notEqual(status.status, 503);
});

test("production: a custom hostname the lookup sends to the academy websites never switches", async () => {
  const env = { ...envOn("production"), CUSTOM_HOST_LOOKUP: "sites-resolve" };
  const res = await handle(new Request("https://www.example-academy.com/"), env, async () => true);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get(EDGE_HEADER), "sites");
});

test("staging: the site hosts never switch; Oversight's host switches even without its Worker", async () => {
  const env = envOn("staging");
  for (const [host, status] of [
    ["acme-sites-staging.academorix.com", 200],
    ["staging.help.academorix.com", 200],
    ["staging.academorix.com", 200],
    ["oversight-staging.academorix.com", 503],
    ["staging.console.academorix.com", 503],
  ] as const) {
    resetMaintenanceCache();
    const res = await handle(new Request(`https://${host}/`), env, never);
    assert.equal(res.status, status, host);
  }
});

test("Ops keeps sign-in, the switch, the API proxy and its files while maintenance is on; every other page switches", async () => {
  const env = envOn("staging");
  for (const [path, status] of [
    ["/maintenance", 200],
    ["/ops-maintenance", 200],
    ["/ops-maintenance/break-glass", 200],
    ["/api/support/session", 200],
    ["/sign-in", 200],
    ["/sign-in/link", 200],
    ["/assets/index-abc123.js", 200],
    ["/favicon.svg", 200],
    ["/", 503],
    ["/tenants", 503],
    ["/maintenance-other", 503],
  ] as const) {
    resetMaintenanceCache();
    const res = await handle(new Request(`https://staging.ops.academorix.com${path}`), env, never);
    assert.equal(res.status, status, path);
  }
  // The pass-through is Ops only: the console's own /api and /sign-in are switched.
  assert.equal(opsPassThrough("/api/x"), true);
  resetMaintenanceCache();
  const consoleApi = await handle(
    new Request("https://staging.console.academorix.com/api/me"),
    env,
    never,
  );
  assert.equal(consoleApi.status, 503);
});

// --- the answer -----------------------------------------------------------------------------------

test("the outage answer: 503, Retry-After, no-store, noindex, the edge's CSP, no script, Try again and the status page", async () => {
  const res = await handle(
    new Request("https://console.academorix.com//evil.example/path?q=1"),
    envOn("production"),
    never,
  );
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("Retry-After"), "60");
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.match(res.headers.get("X-Robots-Tag") ?? "", /noindex/);
  assert.match(res.headers.get("Content-Security-Policy") ?? "", /default-src 'none'/);
  assert.equal(res.headers.get("Content-Type"), "text/html; charset=utf-8");
  assert.equal(res.headers.get("Set-Cookie"), null);
  const html = await res.text();
  assert.doesNotMatch(html, /<script/i);
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.match(html, /This site is taking a short break/);
  // "Try again" opens this address; a `//host` path can't carry the visitor away.
  assert.match(html, /<a href="\/evil.example\/path\?q=1">Try again<\/a>/);
  assert.match(html, /href="https:\/\/status.academorix.com"[^>]*>status.academorix.com<\/a>/);
});

test("the outage page speaks the visitor's language, right to left where it should; HEAD gets no body", async () => {
  const ar = await handle(
    new Request("https://console.academorix.com/", {
      headers: { "Accept-Language": "ar-AE,ar;q=0.9" },
    }),
    envOn("production"),
    never,
  );
  const html = await ar.text();
  assert.match(html, /<html lang="ar" dir="rtl">/);
  assert.match(html, /الموقع متوقف لحظات/);
  assert.equal(outageLang("zh-CN"), "zh-Hans");
  assert.equal(outageLang("zh-TW,fr"), "fr");
  assert.equal(outageLang("pt-PT"), "pt-BR");
  assert.equal(outageLang("xx"), "en");
  resetMaintenanceCache();
  const head = await handle(
    new Request("https://console.academorix.com/", { method: "HEAD" }),
    envOn("production"),
    never,
  );
  assert.equal(head.status, 503);
  assert.equal(await head.text(), "");
});

test("the outage words are the academy-sites Worker's shipped copy, byte for byte", () => {
  assert.equal(
    readFileSync(join(import.meta.dirname, "../functions/outage-words.json"), "utf8"),
    readFileSync(join(appsDir, "sites", "sites", "src", "content", "outage", "words.json"), "utf8"),
  );
});

// --- the switch -----------------------------------------------------------------------------------

test("manual wins; manual past its end time is off (auto-expiry); manual off never fights automatic", () => {
  const auto = { on: true, streak: 4, since: iso(NOW - 60_000), checkedAt: iso(NOW) };
  const manual = {
    on: true as const,
    until: iso(NOW + 1000),
    reason: "r",
    by: "b",
    at: iso(NOW),
    audited: true,
  };
  assert.deepEqual(effective({ manual, auto: null }, NOW), { on: true, mode: "manual" });
  assert.deepEqual(effective({ manual, auto }, NOW), { on: true, mode: "manual" });
  assert.deepEqual(effective({ manual, auto: null }, NOW + 1000), { on: false, mode: null });
  assert.deepEqual(effective({ manual: null, auto }, NOW), { on: true, mode: "auto" });
  assert.deepEqual(effective({ manual: null, auto: { ...auto, on: false } }, NOW), {
    on: false,
    mode: null,
  });
});

test("the cron's streak: on at the third failure in a row, off at the first healthy check", () => {
  let a = nextAuto(null, false, NOW);
  assert.deepEqual([a.on, a.streak], [false, 1]);
  a = nextAuto(a, false, NOW + 60_000);
  assert.deepEqual([a.on, a.streak], [false, 2]);
  a = nextAuto(a, false, NOW + 120_000);
  assert.equal(FAIL_STREAK_ON, 3);
  assert.deepEqual([a.on, a.streak, a.since], [true, 3, iso(NOW + 120_000)]);
  const later = nextAuto(a, false, NOW + 180_000);
  assert.deepEqual([later.on, later.streak, later.since], [true, 4, iso(NOW + 120_000)]);
  const back = nextAuto(later, true, NOW + 240_000);
  assert.deepEqual([back.on, back.streak, back.since], [false, 0, null]);
  // A failure, then a healthy check, resets the run: two more failures do not switch on.
  let b = nextAuto(nextAuto(nextAuto(null, false, NOW), false, NOW), true, NOW);
  b = nextAuto(nextAuto(b, false, NOW), false, NOW);
  assert.equal(b.on, false);
  // Healthy after healthy writes nothing.
  assert.equal(autoChanged(back, nextAuto(back, true, NOW + 300_000)), false);
  assert.equal(autoChanged(null, nextAuto(null, true, NOW)), false);
  assert.equal(autoChanged(null, nextAuto(null, false, NOW)), true);
});

test("the cron run: 3 failing minutes switch on (journalled), the first healthy one switches off", async () => {
  const kv = memoryKv();
  let healthy = false;
  const urls: string[] = [];
  const f = async (url: string) => {
    urls.push(url);
    return new Response(null, { status: healthy ? 200 : 503 });
  };
  const env = { MAINTENANCE: kv, API_ORIGIN: "https://staging.api.academorix.com/" };
  for (let m = 0; m < 3; m++) await runMaintenanceCron(env, NOW + m * 60_000, f);
  assert.equal(urls[0], "https://staging.api.academorix.com/health");
  assert.equal(JSON.parse(kv.data.get(MAINTENANCE_KEYS.auto)!).on, true);
  const journal = () => [...kv.data.keys()].filter((k) => k.startsWith(MAINTENANCE_KEYS.journal));
  assert.equal(journal().length, 1);
  healthy = true;
  await runMaintenanceCron(env, NOW + 180_000, f);
  assert.equal(JSON.parse(kv.data.get(MAINTENANCE_KEYS.auto)!).on, false);
  assert.equal(journal().length, 2);
  // A network error or a timeout counts as a failure.
  const kv2 = memoryKv();
  const boom = async () => {
    throw new Error("timeout");
  };
  for (let m = 0; m < 3; m++) await runMaintenanceCron({ ...env, MAINTENANCE: kv2 }, NOW + m, boom);
  assert.equal(JSON.parse(kv2.data.get(MAINTENANCE_KEYS.auto)!).on, true);
});

test("the cron clears a manual switch past its end time and journals it; one still running stays", async () => {
  const ok = async () => new Response("{}", { status: 200 });
  const env = { API_ORIGIN: "https://api.academorix.com" };
  const running = memoryKv({ [MAINTENANCE_KEYS.manual]: manualOn(NOW + 60_000) });
  await runMaintenanceCron({ ...env, MAINTENANCE: running }, NOW, ok);
  assert.ok(running.data.has(MAINTENANCE_KEYS.manual));
  const ended = memoryKv({ [MAINTENANCE_KEYS.manual]: manualOn(NOW - 1) });
  await runMaintenanceCron({ ...env, MAINTENANCE: ended }, NOW, ok);
  assert.equal(ended.data.has(MAINTENANCE_KEYS.manual), false);
  const entries = [...ended.data.entries()].filter(([k]) => k.startsWith(MAINTENANCE_KEYS.journal));
  assert.equal(entries.length, 1);
  assert.equal(JSON.parse(entries[0]![1]).kind, "expired");
});

test("the switch is read at most once per READ_CACHE_MS per isolate; a KV failure keeps the last answer", async () => {
  const kv = memoryKv({ [MAINTENANCE_KEYS.manual]: manualOn() });
  await readMaintenance(kv, NOW);
  await readMaintenance(kv, NOW + READ_CACHE_MS - 1);
  assert.equal(kv.reads, 2); // two keys, one read each
  await readMaintenance(kv, NOW + READ_CACHE_MS);
  assert.equal(kv.reads, 4);
  const broken: MaintenanceKv = {
    get: async () => {
      throw new Error("kv down");
    },
    put: async () => undefined,
    delete: async () => undefined,
  };
  const kept = await readMaintenance(broken, NOW + 2 * READ_CACHE_MS);
  assert.equal(effective(kept, NOW).on, true);
  resetMaintenanceCache();
  assert.equal(effective(await readMaintenance(broken, NOW), NOW).on, false);
});

// --- the copies and the shared namespace -----------------------------------------------------------

test("the Ops Worker writes the edge's keys and record shape", () => {
  assert.deepEqual(opsSwitch.MAINTENANCE_KEYS, MAINTENANCE_KEYS);
  const record = opsSwitch.manualRecord(
    { on: true, until: iso(NOW + 1000), reason: " why it is down " },
    "Ops",
    iso(NOW),
    true,
  );
  resetMaintenanceCache();
  const kv = memoryKv({ [MAINTENANCE_KEYS.manual]: JSON.stringify(record) });
  return readMaintenance(kv, NOW).then((s) => {
    assert.deepEqual(effective(s, NOW), { on: true, mode: "manual" });
    assert.equal(s.manual?.reason, "why it is down");
  });
});

test("the edge and the Ops Worker bind the SAME maintenance namespace per environment, and the cron runs in both edge blocks", () => {
  const edge = wrangler("edge");
  const ops = wrangler("operator");
  const kvOf = (block: any) =>
    (block.kv_namespaces ?? []).find((k: { binding: string }) => k.binding === "MAINTENANCE")?.id;
  for (const [edgeBlock, opsBlock, e] of [
    [edge, ops, "production"],
    [edge.env.staging, ops.env.staging, "staging"],
  ] as const) {
    assert.ok(kvOf(edgeBlock), `${e}: the edge has no MAINTENANCE binding`);
    assert.equal(
      kvOf(opsBlock),
      kvOf(edgeBlock),
      `${e}: Ops and the edge must share one namespace`,
    );
    assert.deepEqual(edgeBlock.triggers?.crons, ["* * * * *"], `${e}: the health-check cron`);
  }
  assert.notEqual(
    kvOf(edge),
    kvOf(edge.env.staging),
    "production and staging never share a switch",
  );
  // The binding name is not a service binding of the router.
  assert.equal(Object.values(BINDINGS).includes("MAINTENANCE"), false);
});
