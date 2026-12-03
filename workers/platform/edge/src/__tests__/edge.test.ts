// ACA-2088: the edge Worker's host table, its routing and its config, under `node --test`.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { bindingOf, EDGE_HEADER, type Env, handle, sitesResolveLookup } from "../main.ts";
import { DETACH_PENDING } from "../functions/detach.function.ts";
import { OWNED } from "../functions/owned.function.ts";
import {
  type AppKey,
  BINDINGS,
  EDGE_ENVS,
  EDGE_WORKER,
  type EdgeEnv,
  patternHost,
  PENDING_WORKERS,
  looksLikeUs,
  punycodeLabel,
  resolveHost,
  ROUTES,
  TABLES,
  PLATFORM_SUFFIXES,
} from "../functions/table.function.ts";
// The one source of truth (ACA-3137 FLAG 9); this Worker imports no workspace package, so the test
// reads the source file itself.
import { PLATFORM_SUFFIXES as SOURCE_SUFFIXES } from "../../../../../packages/academorix/domain/src/core/platform/platform-hosts.ts";

/** The repository root: this file is workers/platform/edge/src/__tests__/. */
const repoRoot = join(import.meta.dirname, "..", "..", "..", "..", "..");

/** JSONC → JSON: comments out (strings respected), trailing commas out. */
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
  parseJsonc(readFileSync(join(repoRoot, dir, "wrangler.jsonc"), "utf8"));
const edge = wrangler("workers/platform/edge");
const edgeConfig = (e: EdgeEnv) => (e === "production" ? edge : edge.env[e]);

/** Each app's folder (repository-relative), and which wrangler block is its staging / production Worker on academorix.com. */
const APP_DIRS: Record<AppKey, { dir: string; production: string | null; staging: string | null }> =
  {
    console: { dir: "apps/academorix/console", production: "", staging: "staging" },
    docs: { dir: "apps/academorix/docs", production: "", staging: "staging" },
    ops: { dir: "apps/academorix/ops", production: "", staging: "staging" },
    web: { dir: "apps/academorix/landing", production: "", staging: "staging" },
    sites: { dir: "apps/sites/sites", production: "", staging: "staging" },
    // Oversight is "Beta, by invitation": no production Worker behind the edge (owner 29 Nov). Its staging
    // Worker is the one the staging edge binds; its demo address is not on the edge in any environment.
    oversight: { dir: "apps/oversight/oversight", production: null, staging: "staging" },
    pitch: { dir: "apps/academorix/pitch", production: "", staging: null },
  };
const block = (key: AppKey, e: EdgeEnv) => {
  const which = APP_DIRS[key][e];
  if (which === null) return null;
  const w = wrangler(APP_DIRS[key].dir);
  return which === "" ? w : w.env[which];
};

/** A stand-in binding that records what it was asked. */
function stub(name: string) {
  const seen: string[] = [];
  return {
    seen,
    fetch: async (req: Request) => {
      seen.push(req.url);
      return new Response(`from ${name}`, { status: 200, headers: { "X-From": name } });
    },
  };
}
function stubEnv(e: EdgeEnv, extra: Partial<Env> = {}) {
  const stubs = Object.fromEntries(Object.values(BINDINGS).map((b) => [b, stub(b)]));
  return { env: { EDGE_ENV: e, ...stubs, ...extra } as Env, stubs };
}
const never = async () => {
  throw new Error("lookup must not run");
};

// --- one test per host in each table -------------------------------------------------------------

for (const e of EDGE_ENVS) {
  for (const [host, app] of Object.entries(TABLES[e].exact)) {
    test(`${e}: ${host} → ${app} (binding ${BINDINGS[app]})`, async () => {
      assert.deepEqual(resolveHost(host, TABLES[e]), { kind: "app", app, binding: BINDINGS[app] });
      const { env, stubs } = stubEnv(e);
      const res = await handle(new Request(`https://${host}/some/path?q=1`), env, never);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("X-From"), BINDINGS[app], "answered by the app's binding");
      assert.equal(res.headers.get(EDGE_HEADER), app);
      assert.deepEqual(
        stubs[BINDINGS[app]].seen,
        [`https://${host}/some/path?q=1`],
        "URL passed unchanged",
      );
    });
  }
  for (const f of TABLES[e].families) {
    const tail = `${f.join ?? "."}${f.suffix}`;
    test(`${e}: <slug>${tail} → ${f.app}`, async () => {
      assert.equal((resolveHost(`oryx${tail}`, TABLES[e]) as { app: string }).app, f.app);
      assert.equal(resolveHost(`Oryx-FC${tail}.`, TABLES[e]).kind, "app", "case and trailing dot");
      assert.deepEqual(resolveHost(`a.b${tail}`, TABLES[e]), { kind: "unknown" }, "one label only");
      const { env } = stubEnv(e);
      const res = await handle(new Request(`https://oryx${tail}/`), env, never);
      assert.equal(res.headers.get(EDGE_HEADER), f.app);
    });
  }
}

test("ACA-2171: staging academy sites are one label under the zone, so Universal SSL covers them", () => {
  const t = TABLES.staging;
  for (const host of [
    "oryx-sites-staging.academorix.com",
    "al-noor-fc-sites-staging.academorix.com",
  ])
    assert.deepEqual(resolveHost(host, t), { kind: "app", app: "sites", binding: BINDINGS.sites });
  // Nothing that is not exactly `<one label>-sites-staging.academorix.com` reaches the sites app.
  for (const host of [
    "-sites-staging.academorix.com",
    "sites-staging.academorix.com",
    "a.b-sites-staging.academorix.com",
    "oryx-sites-staging.academorix.com.evil.example",
    "oryx-sites-staging.academorix.online",
  ])
    assert.notEqual((resolveHost(host, t) as { app?: string }).app, "sites", host);
  // The edge owns the single-level pattern, never the two-level one (no certificate covers it).
  assert.ok(OWNED.staging.includes("*-sites-staging.academorix.com/*"));
  assert.equal(OWNED.staging.includes("*.sites-staging.academorix.com/*"), false);
  const route = ROUTES.staging.find((r) => r.pattern === "*-sites-staging.academorix.com/*");
  assert.equal(route?.probe, "edge-check-sites-staging.academorix.com");
  assert.equal(route?.fallback, "academorix-sites-staging");
  // Production academy hosts: the interim apex and the sites' own domain (ACA-2095).
  assert.deepEqual(TABLES.production.families, [
    { suffix: "sites.academorix.com", app: "sites" },
    { suffix: "academorix.site", app: "sites" },
  ]);
});

// --- reserved hosts -------------------------------------------------------------------------------

test("production: support, crm and errors answer 404 from the edge (no app yet)", async () => {
  const { env, stubs } = stubEnv("production");
  for (const host of ["support.academorix.com", "crm.academorix.com", "errors.academorix.com"]) {
    assert.deepEqual(resolveHost(host, TABLES.production), { kind: "reserved" });
    const res = await handle(new Request(`https://${host}/`), env, never);
    assert.equal(res.status, 404);
    assert.equal(res.headers.get(EDGE_HEADER), "reserved");
    assert.equal(res.headers.get("X-Robots-Tag"), "noindex, nofollow");
  }
  for (const s of Object.values(stubs)) assert.deepEqual(s.seen, [], "no app was asked");
});

// --- unknown hosts --------------------------------------------------------------------------------

test("production: any other single label is an academy host, served by the console (today's catch-all)", async () => {
  assert.equal(
    (resolveHost("oryx.academorix.com", TABLES.production) as { app: string }).app,
    "console",
  );
  assert.equal(resolveHost("oryx.academorix.com", TABLES.production).kind, "slug");
  // Reserved words the console 404s itself (help-like labels) still go to the console; staging.
  // belongs to the staging edge and is reserved in production.
  assert.equal(resolveHost("www2.academorix.com", TABLES.production).kind, "slug");
  assert.deepEqual(resolveHost("staging.academorix.com", TABLES.production), { kind: "reserved" });
  const { env, stubs } = stubEnv("production");
  const res = await handle(new Request("https://oryx.academorix.com/sign-in"), env, never);
  assert.equal(res.headers.get(EDGE_HEADER), "console");
  assert.equal(stubs.CONSOLE.seen.length, 1);
});

test("unknown hosts answer 404: deeper hosts on the zone, staging's unknowns, bad labels, IPs", async () => {
  const cases: [EdgeEnv, string][] = [
    ["production", "a.b.academorix.com"],
    ["production", "staging.help.academorix.com"],
    ["production", "-bad-.academorix.com"],
    ["production", "academorix.online"],
    ["production", "app.academorix.online"],
    ["production", "x.workers.dev"],
    ["production", "localhost"],
    ["production", "203.0.113.7"],
    ["production", "[2001:db8::1]"],
    ["staging", "oryx.academorix.com"],
    ["staging", "help.academorix.com"],
    ["staging", "academorix.com"],
    ["staging", "portal.example-academy.com"],
  ];
  for (const [e, host] of cases) {
    assert.deepEqual(resolveHost(host, TABLES[e]), { kind: "unknown" }, `${e} ${host}`);
    const { env, stubs } = stubEnv(e);
    const res = await handle(new Request(`https://${host}/`), env, never);
    assert.equal(res.status, 404, `${e} ${host}`);
    assert.equal(res.headers.get(EDGE_HEADER), "unknown");
    for (const s of Object.values(stubs)) assert.deepEqual(s.seen, []);
  }
});

test("host normalising: port, case and trailing dot", () => {
  assert.equal(
    (resolveHost("HELP.Academorix.com.:443", TABLES.production) as { app: string }).app,
    "docs",
  );
});

test("a Worker without EDGE_ENV fails closed: 500, nothing is asked", async () => {
  const res = await handle(new Request("https://help.academorix.com/"), {} as Env, never);
  assert.equal(res.status, 500);
  assert.equal(res.headers.get(EDGE_HEADER), "error");
});

// ACA-2088 (staging deploy fix): a host whose app has no service binding in this environment answers the
// branded 404 (reason "unknown"), never a throw and never a 5xx, and no other app is asked.
for (const e of EDGE_ENVS) {
  test(`${e}: an app whose binding is absent answers the branded 404, never throws, never asks another app`, async () => {
    for (const [host, app] of Object.entries(TABLES[e].exact)) {
      const { env, stubs } = stubEnv(e, { [BINDINGS[app]]: undefined });
      const res = await handle(new Request(`https://${host}/sign-in?x=1`), env, never);
      assert.equal(res.status, 404, `${e}: ${host} without ${BINDINGS[app]}`);
      assert.equal(res.headers.get(EDGE_HEADER), "unknown", `${e}: ${host}`);
      assert.equal(res.headers.get("X-Robots-Tag"), "noindex, nofollow");
      assert.match(res.headers.get("Content-Type") ?? "", /^text\/html/);
      assert.match(await res.text(), /Page not found/);
      for (const [b, st] of Object.entries(stubs)) assert.deepEqual(st.seen, [], `${b} asked`);
    }
  });

  test(`${e}: a binding that is not a Fetcher counts as absent`, async () => {
    const [host, app] = Object.entries(TABLES[e].exact)[0];
    const { env } = stubEnv(e, { [BINDINGS[app]]: {} });
    assert.equal(bindingOf(env, app), null);
    const res = await handle(new Request(`https://${host}/`), env, never);
    assert.equal(res.status, 404);
    assert.equal(res.headers.get(EDGE_HEADER), "unknown");
  });

  test(`${e}: the real wrangler bindings serve every host of the table, except an app whose Worker is pending`, async () => {
    // The env the Worker really gets: one stand-in per service binding wrangler.jsonc declares.
    const declared = new Set<string>(
      (edgeConfig(e).services ?? []).map((x: { binding: string }) => x.binding),
    );
    const stubs = Object.fromEntries([...declared].map((b) => [b, stub(b)]));
    const env: Env = { EDGE_ENV: e, ...stubs };
    for (const [host, app] of Object.entries(TABLES[e].exact)) {
      const res = await handle(new Request(`https://${host}/`), env, never);
      if (PENDING_WORKERS[e].includes(app)) {
        assert.equal(declared.has(BINDINGS[app]), false, `${e}: ${BINDINGS[app]} is bound`);
        assert.equal(res.status, 404, `${e}: ${host}`);
        assert.equal(res.headers.get(EDGE_HEADER), "unknown", `${e}: ${host}`);
      } else {
        assert.ok(declared.has(BINDINGS[app]), `${e}: ${BINDINGS[app]} is not bound`);
        assert.equal(res.status, 200, `${e}: ${host}`);
        assert.equal(res.headers.get(EDGE_HEADER), app, `${e}: ${host}`);
      }
    }
  });
}

test("the oversight hosts answer the branded 404 in production and in staging when OVERSIGHT is not bound", async () => {
  const hosts: [EdgeEnv, string][] = [
    ["production", "oversight.academorix.com"],
    ["production", "oversight-demo.academorix.com"],
    ["production", "oversight-staging.academorix.com"],
    ["staging", "oversight-staging.academorix.com"],
  ];
  for (const [e, host] of hosts) {
    const { env, stubs } = stubEnv(e, { OVERSIGHT: undefined });
    const res = await handle(new Request(`https://${host}/`), env, never);
    assert.equal(res.status, 404, `${e}: ${host}`);
    assert.match(res.headers.get(EDGE_HEADER) ?? "", /^(unknown|reserved)$/, `${e}: ${host}`);
    for (const st of Object.values(stubs)) assert.deepEqual(st.seen, [], `${e}: ${host}`);
  }
  // Staging: the table keeps the host as Oversight's, the missing binding is what makes it a 404.
  assert.equal(resolveHost("oversight-staging.academorix.com", TABLES.staging).kind, "app");
  assert.equal(PENDING_WORKERS.staging.includes("oversight"), true);
  assert.equal(PENDING_WORKERS.production.length, 0);
});

test("an EDGE_ENV that is not staging or production (prod, Production, '') fails closed: 500", async () => {
  for (const EDGE_ENV of ["prod", "Production", "staging ", ""]) {
    const { env, stubs } = stubEnv("production", { EDGE_ENV });
    const res = await handle(new Request("https://help.academorix.com/"), env, never);
    assert.equal(res.status, 500, JSON.stringify(EDGE_ENV));
    assert.equal(res.headers.get(EDGE_HEADER), "error");
    for (const s of Object.values(stubs)) assert.deepEqual(s.seen, []);
  }
});

// --- spoofing -------------------------------------------------------------------------------------

test("spoofing: X-Forwarded-Host and Forwarded never choose the app; the request URL's host does", async () => {
  const forged = { "X-Forwarded-Host": "ops.academorix.com", Forwarded: "host=ops.academorix.com" };
  for (const e of EDGE_ENVS) {
    const { env, stubs } = stubEnv(e);
    const res = await handle(
      new Request("https://a.b.academorix.com/", { headers: forged }),
      env,
      never,
    );
    assert.equal(res.status, 404, `${e}: unknown host stays 404`);
    for (const s of Object.values(stubs)) assert.deepEqual(s.seen, []);
  }
  const { env, stubs } = stubEnv("production");
  const res = await handle(
    new Request("https://help.academorix.com/", { headers: forged }),
    env,
    never,
  );
  assert.equal(res.headers.get(EDGE_HEADER), "docs");
  assert.deepEqual(stubs.OPS.seen, []);
});

test("spoofing: hosts dressed up as ours are refused (404), never an academy domain", async () => {
  const fakes = [
    "academorix.com.evil.com",
    "console.academorix.com.evil.com",
    "evilacademorix.com",
    "academorix-login.com",
    "xn--cademorix-zyh.com", // Cyrillic a
    "app.xn--acadmorix-e4a.com", // e with an accent
    "acadernorix.com",
    "academ0rix.net",
  ];
  for (const e of EDGE_ENVS) {
    for (const host of fakes) {
      assert.deepEqual(resolveHost(host, TABLES[e]), { kind: "unknown" }, `${e} ${host}`);
      const { env, stubs } = stubEnv(e, { CUSTOM_HOST_LOOKUP: "sites-resolve" });
      const res = await handle(new Request(`https://${host}/`), env, never);
      assert.equal(res.status, 404, `${e} ${host}`);
      for (const s of Object.values(stubs)) assert.deepEqual(s.seen, [], `${e} ${host}`);
    }
  }
  assert.equal(punycodeLabel("xn--cademorix-zyh"), "\u0430cademorix");
  assert.equal(punycodeLabel("xn--mnchen-3ya"), "m\u00fcnchen");
  // ACA-2152: an overflowing or oversized label is never decoded and never throws.
  assert.equal(
    punycodeLabel("XN--cademorix-zyh"),
    "\u0430cademorix",
    "the prefix is case-insensitive",
  );
  const overflow = ["xn--" + "9".repeat(40), "xn--a-" + "9".repeat(30), "xn--" + "9".repeat(59)];
  for (const l of overflow) assert.equal(punycodeLabel(l), l, l);
  assert.equal(
    punycodeLabel("xn--" + "a".repeat(60)),
    "xn--" + "a".repeat(60),
    "over 63 characters",
  );
  for (const l of [...overflow, "xn--", "xn---", "xn--\u00e9", "xn--zzzzzzzzzz-zzzzzzzzzz"]) {
    assert.doesNotThrow(() => punycodeLabel(l), l);
    assert.doesNotThrow(() => looksLikeUs(`${l}.example.com`), l);
    assert.doesNotThrow(() => resolveHost(`${l}.example.com`, TABLES.production), l);
  }
  // An overflowing label in a host is answered like any unknown custom host, not with an error.
  assert.equal(resolveHost(`${overflow[0]}.example.com`, TABLES.production).kind, "custom");
  // More look-alike letters, and characters that draw nothing, still read as ours.
  for (const host of [
    "a\u1d04ademorix.example.com",
    "acad\u0454morix.example.com",
    "academ\u0585rix.example.com",
    "academo\u0433ix.example.com",
    "aca\u200bdemorix.example.com",
    "acade\u00admorix.example.com",
    "\uff41cademorix.example.com",
  ])
    assert.equal(resolveHost(host, TABLES.production).kind, "unknown", host);
  // Real academy domains, IDNs included, are untouched.
  for (const host of ["portal.example-academy.com", "xn--mnchen-3ya.de", "academy.ae"])
    assert.equal(resolveHost(host, TABLES.production).kind, "custom", host);
});

test("the edge's PLATFORM_SUFFIXES is a copy of @academorix/domain's (ACA-3137 FLAG 9)", () => {
  assert.deepEqual([...PLATFORM_SUFFIXES], [...SOURCE_SUFFIXES]);
});

test("a platform host under any suffix is never an academy's custom domain (ACA-3137 FLAG 9)", () => {
  for (const env of EDGE_ENVS)
    for (const suffix of PLATFORM_SUFFIXES) {
      if (suffix === "academorix.com") continue; // the edge's own zone: its own rows decide
      for (const host of [suffix, `falcons.${suffix}`, `a.b.${suffix}`])
        assert.notEqual(resolveHost(host, TABLES[env]).kind, "custom", `${env} ${host}`);
    }
  // The academy websites' domain (.site: its own family row) and staging-aws's (.online) are ours.
  assert.equal(resolveHost("falcons.academorix.site", TABLES.production).kind, "app");
  for (const host of ["falcons.sites.academorix.online", "console.academorix.online"])
    assert.equal(resolveHost(host, TABLES.production).kind, "unknown", host);
});

// --- custom domains (Cloudflare for SaaS) --------------------------------------------------------

test("production: an academy's own domain goes to the console when the lookup is off (today)", async () => {
  assert.equal(resolveHost("portal.example-academy.com", TABLES.production).kind, "custom");
  const { env } = stubEnv("production");
  const res = await handle(new Request("https://portal.example-academy.com/"), env, never);
  assert.equal(res.headers.get(EDGE_HEADER), "console");
});

test("production: with the lookup on, a verified website domain goes to sites, else the console", async () => {
  const asked: string[] = [];
  const lookup = async (host: string) => {
    asked.push(host);
    return host === "www.example-academy.com";
  };
  const { env } = stubEnv("production", { CUSTOM_HOST_LOOKUP: "sites-resolve" });
  const site = await handle(new Request("https://WWW.example-academy.com/"), env, lookup);
  assert.equal(site.headers.get(EDGE_HEADER), "sites");
  const app = await handle(new Request("https://portal.example-academy.com/"), env, lookup);
  assert.equal(app.headers.get(EDGE_HEADER), "console");
  assert.deepEqual(asked, ["www.example-academy.com", "portal.example-academy.com"]);
  // Our own hosts never trigger the lookup.
  await handle(new Request("https://help.academorix.com/"), env, never);
});

test("sitesResolveLookup: 200 = website domain; 404, errors and no API origin = not", async (t) => {
  const real = globalThis.fetch;
  t.after(() => void (globalThis.fetch = real));
  const urls: string[] = [];
  let answer: () => Promise<Response> = async () => new Response("{}", { status: 200 });
  globalThis.fetch = (async (u: string) => {
    urls.push(String(u));
    return answer();
  }) as typeof fetch;
  const env = { API_ORIGIN: "https://api.academorix.com/" } as Env;
  assert.equal(await sitesResolveLookup("www.example-academy.com", env), true);
  assert.deepEqual(urls, ["https://api.academorix.com/sites/resolve?host=www.example-academy.com"]);
  answer = async () => new Response("", { status: 404 });
  assert.equal(await sitesResolveLookup("x.example.com", env), false);
  answer = async () => {
    throw new Error("network");
  };
  assert.equal(await sitesResolveLookup("x.example.com", env), false);
  assert.equal(await sitesResolveLookup("x.example.com", {} as Env), false);
});

test("staging has no custom domains", () => {
  assert.deepEqual(resolveHost("portal.example-academy.com", TABLES.staging), { kind: "unknown" });
});

test("a WebSocket upgrade (101) passes through unwrapped", async () => {
  const upgraded = { status: 101, headers: new Headers() } as unknown as Response;
  const env = { EDGE_ENV: "production", CONSOLE: { fetch: async () => upgraded } } as Env;
  assert.equal(
    await handle(new Request("https://console.academorix.com/ws"), env, never),
    upgraded,
  );
});

// --- the table covers every host on the zone ------------------------------------------------------

/** What host a route pattern of an app's wrangler block stands for, as a resolvable sample. */
const sampleHost = (pattern: string) => {
  const host = patternHost(pattern);
  if (host === "*") return "portal.example-academy.com";
  // `*.<suffix>` → `edge-check.<suffix>`; `*-<suffix>` → `edge-check-<suffix>` (ACA-2171).
  return host.startsWith("*") ? `edge-check${host.slice(1)}` : host;
};

test("every app host on academorix.com (custom domains + zone routes, the ACA-2032 host check's list) is in the table, pointing at its own app", () => {
  let seen = 0;
  for (const key of Object.keys(APP_DIRS) as AppKey[]) {
    for (const e of EDGE_ENVS) {
      const b = block(key, e);
      for (const r of b?.routes ?? []) {
        const pattern = typeof r === "string" ? r : r.pattern;
        if (!r.custom_domain && r.zone_name !== "academorix.com") continue;
        if (!/(^|\.)academorix\.com(\/|$)|^\*\/\*$/.test(pattern)) continue;
        const got = resolveHost(sampleHost(pattern), TABLES[e]);
        // docs.academorix.com is the docs Worker's old Custom Domain: the edge answers it with a
        // permanent redirect to help.
        if (got.kind === "redirect") {
          assert.equal(key, "docs", `${e}: ${pattern}`);
          assert.equal(got.to, "help.academorix.com");
          seen++;
          continue;
        }
        assert.ok(
          got.kind !== "unknown" && got.kind !== "reserved" && got.kind !== "excluded",
          `${e}: ${pattern} (${key}) is not in the table`,
        );
        assert.equal(got.app, key, `${e}: ${pattern} must go to ${key}`);
        seen++;
      }
    }
  }
  assert.ok(seen >= 15, `read ${seen} app routes`);
});

test("the hosts of the 23 Nov host check are all in the production table", () => {
  const want: Record<string, string> = {
    "help.academorix.com": "docs",
    "oryx.sites.academorix.com": "sites",
    "ops.academorix.com": "ops",
    "pitch.academorix.com": "pitch",
    "academorix.com": "web",
    "www.academorix.com": "web",
    "console.academorix.com": "console",
  };
  for (const [host, app] of Object.entries(want))
    assert.equal((resolveHost(host, TABLES.production) as { app: string }).app, app, host);
  for (const host of [
    "support.academorix.com",
    "crm.academorix.com",
    "errors.academorix.com",
    // Oversight has no production Worker: its demo host is a branded 404, not a binding.
    "oversight-demo.academorix.com",
  ])
    assert.equal(resolveHost(host, TABLES.production).kind, "reserved");
  for (const host of [
    "staging.help.academorix.com",
    "staging.ops.academorix.com",
    "staging.academorix.com",
    "staging.console.academorix.com",
  ])
    assert.equal(resolveHost(host, TABLES.staging).kind, "app", host);
});

// --- routes the edge can own, and the per-environment move list -----------------------------------

for (const e of EDGE_ENVS) {
  test(`${e}: every route the edge can own resolves in its table, and its probe to the same app`, () => {
    const patterns = new Set<string>();
    for (const r of ROUTES[e]) {
      assert.ok(!patterns.has(r.pattern), `duplicate ${r.pattern}`);
      patterns.add(r.pattern);
      const a = resolveHost(sampleHost(r.pattern), TABLES[e]);
      const p = resolveHost(r.probe, TABLES[e]);
      assert.notEqual(a.kind, "unknown", r.pattern);
      if (r.expect === "404") assert.equal(p.kind, "reserved", r.probe);
      else if (r.pattern !== "*/*") assert.deepEqual(p, a, `${r.probe} vs ${r.pattern}`);
    }
  });

  test(`${e}: the owned list names only known routes, once each`, () => {
    const known = new Set(ROUTES[e].map((r) => r.pattern));
    assert.equal(new Set(OWNED[e]).size, OWNED[e].length);
    for (const p of OWNED[e]) assert.ok(known.has(p), `${p} is not a route of ${e}`);
  });

  test(`${e}: an app never declares a zone route the edge owns (its deploy would fail: route assigned to another Worker)`, () => {
    const owned = new Set(OWNED[e]);
    for (const key of Object.keys(APP_DIRS) as AppKey[]) {
      for (const r of block(key, e)?.routes ?? []) {
        if (r.custom_domain) continue; // a Custom Domain stays until the 24 h check (runbook)
        const pattern = typeof r === "string" ? r : r.pattern;
        assert.ok(
          !owned.has(pattern),
          `${key} still declares ${pattern}, which the edge owns in ${e}`,
        );
      }
    }
  });

  test(`${e}: a fallback Worker is a real app Worker of that environment`, () => {
    const names = new Set<string>();
    for (const key of Object.keys(APP_DIRS) as AppKey[]) {
      const b = block(key, e);
      if (b) names.add(b.name);
    }
    for (const r of ROUTES[e])
      if (r.fallback) assert.ok(names.has(r.fallback), `${r.pattern} → ${r.fallback}`);
  });
}

test("staging: the edge owns every staging host whose Worker exists, and no retired route", () => {
  // Oversight's staging Worker is missing (PENDING_WORKERS): its route is catalogued, not attached.
  const pending = ROUTES.staging
    .filter((r) => {
      const hit = resolveHost(r.probe, TABLES.staging);
      return hit.kind === "app" && PENDING_WORKERS.staging.includes(hit.app);
    })
    .map((r) => r.pattern);
  assert.deepEqual(pending, ["oversight-staging.academorix.com/*"]);
  assert.deepEqual(
    new Set(OWNED.staging),
    new Set(
      ROUTES.staging
        .filter((r) => !r.retired && !r.excluded && !pending.includes(r.pattern))
        .map((r) => r.pattern),
    ),
  );
  for (const e of EDGE_ENVS)
    for (const r of ROUTES[e].filter((x) => x.retired))
      assert.equal(OWNED[e].includes(r.pattern), false, `${e}: ${r.pattern} is retired`);
});

// ACA-2928 (CTO ruling 30 Nov; owner 1 Dec "yes, prod edge"): the maintenance move. Maintenance mode is
// answered by the edge, so the console's hosts console., auth. and go. may move first, ahead of help and
// sites; they never pull another host with them.
const MAINTENANCE_MOVE = [
  "console.academorix.com/*",
  "auth.academorix.com/*",
  "go.academorix.com/*",
];
// go. has no Custom Domain: the console's catch-all serves it, so its route hands back to the console.
const ROUTE_FALLBACK: Record<string, string | null> = {
  "console.academorix.com/*": null,
  "auth.academorix.com/*": null,
  "go.academorix.com/*": "academorix-console",
};

test("production moves follow the order help → sites → the rest (Oversight has no production route)", () => {
  assert.equal(
    ROUTES.production.some((r) => r.pattern.startsWith("oversight")),
    false,
  );
  const groups = [["help.academorix.com/*"], ["*.sites.academorix.com/*"]];
  const owned = new Set(OWNED.production.filter((p) => !MAINTENANCE_MOVE.includes(p)));
  const rest = ROUTES.production
    .map((r) => r.pattern)
    .filter((p) => !groups.flat().includes(p) && !MAINTENANCE_MOVE.includes(p));
  const stages = [...groups, rest];
  for (let i = 1; i < stages.length; i++) {
    if (!stages[i].some((p) => owned.has(p))) continue;
    for (const p of stages.slice(0, i).flat())
      assert.ok(owned.has(p), `${p} moves before ${stages[i].join(", ")}`);
  }
});

test("production: the maintenance move owns console., auth. and go. only; the two with a Custom Domain are on the 24-hour watch (ACA-2928)", () => {
  for (const p of MAINTENANCE_MOVE)
    assert.ok(
      ROUTES.production.some(
        (r) => r.pattern === p && r.fallback === ROUTE_FALLBACK[p] && !r.excluded,
      ),
      `${p} is a production route handed back to ${ROUTE_FALLBACK[p] ?? "its Custom Domain"}`,
    );
  // Nothing else is attached in production yet: ops., the academy hosts and the catch-alls move in
  // their own change, after the watch.
  assert.deepEqual([...OWNED.production].sort(), [...MAINTENANCE_MOVE].sort());
  assert.deepEqual(
    [...DETACH_PENDING.production].sort(),
    MAINTENANCE_MOVE.filter((p) => ROUTE_FALLBACK[p] === null)
      .map((p) => p.slice(0, -2))
      .sort(),
  );
  // The two catch-alls stay with the console: the edge never takes academy hosts by accident.
  for (const p of ["*.academorix.com/*", "*/*"])
    assert.equal(OWNED.production.includes(p), false, p);
  // The hosts resolve to their apps in the production table.
  for (const [host, app] of [
    ["console.academorix.com", "console"],
    ["auth.academorix.com", "console"],
    ["go.academorix.com", "console"],
  ] as const) {
    const hit = resolveHost(host, TABLES.production);
    assert.equal(hit.kind, "app", host);
    assert.equal((hit as { app: string }).app, app, host);
  }
});

// --- the edge's own wrangler config ----------------------------------------------------------------

for (const e of EDGE_ENVS) {
  test(`${e}: wrangler.jsonc names the Worker, its table, no routes of its own, and every binding the table needs`, () => {
    const c = edgeConfig(e);
    assert.equal(c.name, EDGE_WORKER[e]);
    assert.equal(c.vars?.EDGE_ENV, e);
    assert.deepEqual(
      c.routes,
      [],
      "zone routes are set by packages/academorix/cli/src/core/scripts/deploy/cf-edge-routes.script.mjs from src/functions/owned.function.ts",
    );
    assert.equal(c.workers_dev, false);
    const t = TABLES[e];
    const apps = new Set<AppKey>([
      ...Object.values(t.exact),
      ...t.families.map((f) => f.app),
      ...(t.slugApp ? [t.slugApp] : []),
      ...(t.customDomains ? [t.customDomains, "sites" as AppKey] : []),
    ]);
    const services = new Map<string, string>(
      (c.services ?? []).map((s: any) => [s.binding, s.service]),
    );
    for (const key of apps) {
      // An app whose Worker does not exist yet has no binding (a binding to a missing Worker fails the
      // deploy); its host answers the branded 404 until it does (PENDING_WORKERS).
      if (PENDING_WORKERS[e].includes(key)) {
        assert.equal(
          services.has(BINDINGS[key]),
          false,
          `${e}: ${BINDINGS[key]} must not be bound`,
        );
        continue;
      }
      assert.equal(
        services.get(BINDINGS[key]),
        block(key, e)?.name,
        `${e}: ${BINDINGS[key]} → ${key}'s Worker`,
      );
    }
    // Every binding wrangler.jsonc declares is a name the router reads (no dead binding).
    const known = new Set(Object.values(BINDINGS));
    for (const b of services.keys()) assert.ok(known.has(b), `${e}: ${b} is not a router binding`);
  });
}

test("edge logging is off in every wrangler block: no log keeps a full URL (?code=, ?token=)", () => {
  const blocks: [string, any][] = [
    ["(top level)", edge],
    ...Object.entries((edge.env ?? {}) as Record<string, any>),
  ];
  assert.ok(blocks.length >= 2, "production and staging");
  for (const [name, b] of blocks) {
    // Set in each block: wrangler does not inherit `observability` into an env.
    assert.equal(b.observability?.enabled, false, `${name}: observability.enabled must be false`);
    assert.notEqual(b.observability?.logs?.enabled, true, `${name}: no Workers Logs`);
    assert.notEqual(b.observability?.logs?.invocation_logs, true, `${name}: no invocation logs`);
    assert.equal(b.logpush, undefined, `${name}: no Logpush`);
    assert.equal(b.tail_consumers, undefined, `${name}: no tail Worker`);
  }
  // Every source file on the request path (index.ts, table.ts, owned.ts and any added later), not
  // only the entry point: a log in a helper is a log of the Worker (ACA-2152 item 3).
  const srcDir = join(import.meta.dirname, "..");
  const sources = readdirSync(srcDir, { recursive: true, encoding: "utf8" }).filter(
    (f) =>
      f.endsWith(".ts") &&
      !f.endsWith(".test.ts") &&
      !f.endsWith(".d.ts") &&
      !f.startsWith("__tests__"),
  );
  assert.ok(
    sources.includes("main.ts") && sources.includes("functions/table.function.ts"),
    "the Worker's sources",
  );
  for (const file of sources) {
    const src = readFileSync(join(srcDir, file), "utf8");
    assert.doesNotMatch(
      src,
      /\bconsole\s*\.\s*(log|info|warn|error|debug|trace|dir|table|assert)\s*\(/,
      `${file}: the Worker writes no log`,
    );
  }
});

test("the edge worker folder is on disk where the tests look", () => {
  assert.ok(readdirSync(join(repoRoot, "workers", "platform")).includes("edge"));
});

// --- ACA-2140: the Ops console only on hosts Cloudflare Access covers ------------------------------
//
// One Access application covers ops.academorix.com, staging.ops.academorix.com and
// ops.academorix.online (apps/academorix/docs/src/internal/runbooks/ops-access.md). The first two are on this zone and go through
// the edge; ops.academorix.online is on the academorix.online zone (staging-aws), which the edge does
// not serve, so the operator Worker's own zone route carries it.

/** The Access-covered Ops hosts the edge serves, per environment. Nothing else may reach OPS. */
const ACCESS_OPS_HOSTS: Readonly<Record<EdgeEnv, readonly string[]>> = {
  production: ["ops.academorix.com"],
  staging: ["staging.ops.academorix.com"],
};
/** Every host the one Access application covers (the edge's two plus academorix.online's). */
const ACCESS_APPLICATION_HOSTS = [
  "ops.academorix.com",
  "staging.ops.academorix.com",
  "ops.academorix.online",
];

for (const e of EDGE_ENVS) {
  test(`${e}: only the Access-covered Ops host resolves to ops; no family, slug or custom-domain path leads there`, () => {
    const t = TABLES[e];
    const exactOps = Object.entries(t.exact)
      .filter(([, a]) => a === "ops")
      .map(([h]) => h);
    assert.deepEqual(exactOps, ACCESS_OPS_HOSTS[e]);
    for (const f of t.families) assert.notEqual(f.app, "ops", `family *.${f.suffix}`);
    assert.notEqual(t.slugApp, "ops");
    assert.notEqual(t.customDomains, "ops");
    for (const host of ACCESS_OPS_HOSTS[e]) {
      assert.ok(ACCESS_APPLICATION_HOSTS.includes(host), `${host} is in the Access application`);
      assert.deepEqual(resolveHost(host, t), { kind: "app", app: "ops", binding: BINDINGS.ops });
    }
  });

  test(`${e}: hosts that look like Ops never reach the OPS binding`, async () => {
    const lookalikes = [
      "ops-x.academorix.com",
      "xops.academorix.com",
      "ops2.academorix.com",
      "a.ops.academorix.com",
      "ops.ops.academorix.com",
      "ops.academorix.com.example.com",
      "ops.academorix.co",
      e === "production" ? "staging.ops.academorix.com" : "ops.academorix.com",
      "ops.academorix.online",
      "staging.ops.academorix.online",
      "ops.academorix.app",
      "academorix-operator.academorix.workers.dev",
      "academorix-operator-staging.academorix.workers.dev",
      "academorix-operator-dev.academorix.workers.dev",
      "0a1b2c3d-academorix-operator.academorix.workers.dev",
      "ops.localhost",
      "ops",
      "203.0.113.7",
      "[2001:db8::1]",
    ];
    for (const host of lookalikes) {
      const got = resolveHost(host, TABLES[e]);
      assert.notEqual(
        (got as { app?: string }).app,
        "ops",
        `${e}: ${host} must not resolve to ops`,
      );
      const { env, stubs } = stubEnv(e);
      const res = await handle(new Request(`https://${host}/`), env, never);
      assert.notEqual(res.headers.get(EDGE_HEADER), "ops", `${e}: ${host}`);
      assert.deepEqual(stubs[BINDINGS.ops].seen, [], `${e}: ${host} reached OPS`);
    }
  });
}

test("the operator Worker has no workers.dev address and no preview URLs in any environment, and routes only Access-covered hosts", () => {
  const w = wrangler("apps/academorix/ops");
  const blocks: [string, any][] = [
    ["(top level)", w],
    ...Object.entries((w.env ?? {}) as Record<string, any>),
  ];
  assert.ok(blocks.length >= 4, "production, staging, staging-aws and dev");
  for (const [name, b] of blocks) {
    assert.equal(b.workers_dev, false, `${name}: workers_dev must be false`);
    assert.equal(b.preview_urls, false, `${name}: preview_urls must be false`);
    for (const r of b.routes ?? []) {
      const host = patternHost(typeof r === "string" ? r : r.pattern);
      assert.ok(
        ACCESS_APPLICATION_HOSTS.includes(host),
        `${name}: route ${host} is not covered by the Ops Access application`,
      );
    }
  }
});

test("ACA-2141: the operator Worker verifies the Access token in every environment that has a public host; only dev (no address) is off", () => {
  const w = wrangler("apps/academorix/ops");
  assert.equal(w.vars.ACCESS_MODE, "enforce", "production");
  for (const [name, b] of Object.entries((w.env ?? {}) as Record<string, any>))
    assert.equal(b.vars.ACCESS_MODE, name === "dev" ? "off" : "enforce", name);
  // Dev may only skip the check because it has no route and no workers.dev address.
  assert.deepEqual(w.env.dev.routes, []);
  assert.equal(w.env.dev.workers_dev, false);
});
