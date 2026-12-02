// ACA-2088 steps 1-2: what the router answers. The host table per environment, the branded 404, the
// 301 from docs., the hosts that stay out of the edge, Oversight's absence from production and the
// X-Tenant-Hint rule. Pure: stand-in bindings, no network (node --test).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  EDGE_HEADER,
  EDGE_SECURITY_HEADERS,
  type Env,
  handle,
  TENANT_HINT_HEADER,
} from "../main.ts";
import { OWNED } from "../functions/owned.function.ts";
import { EDGE_ART, EDGE_WORDS } from "../functions/edge-pages.generated.ts";
import { edgeLang } from "../functions/language.function.ts";
import {
  type AppKey,
  BINDINGS,
  EDGE_ENVS,
  EXCLUDED_HOSTS,
  type EdgeEnv,
  patternHost,
  PENDING_WORKERS,
  resolveHost,
  ROUTES,
  TABLES,
} from "../functions/table.function.ts";

const appsDir = join(import.meta.dirname, "..", "..", "..", "..", "..", "apps");

/** A stand-in binding that records the requests it was asked. */
function stub(name: string) {
  const seen: Request[] = [];
  return {
    seen,
    fetch: async (req: Request) => {
      seen.push(req);
      return new Response(`from ${name}`, { status: 200 });
    },
  };
}
function stubEnv(e: EdgeEnv, only?: readonly string[], extra: Partial<Env> = {}) {
  const names = only ?? Object.values(BINDINGS);
  const stubs = Object.fromEntries(names.map((b) => [b, stub(b)]));
  const env: Env = { EDGE_ENV: e, ...stubs, ...extra };
  return { env, stubs };
}
const never = async () => {
  throw new Error("lookup must not run");
};

// --- the host table, per environment ----------------------------------------------------------------

const PRODUCTION: Record<string, AppKey> = {
  "academorix.com": "web",
  "www.academorix.com": "web",
  "apps.academorix.com": "web",
  "help.academorix.com": "docs",
  "ops.academorix.com": "ops",
  "pitch.academorix.com": "pitch",
  "auth.academorix.com": "console",
  "console.academorix.com": "console",
  "go.academorix.com": "console",
  "oryx.sites.academorix.com": "sites",
  "oryx.academorix.site": "sites",
  "oryx.academorix.com": "console",
};
const STAGING: Record<string, AppKey> = {
  "staging.academorix.com": "web",
  "apps-staging.academorix.com": "web",
  "staging.help.academorix.com": "docs",
  "staging.ops.academorix.com": "ops",
  "staging.console.academorix.com": "console",
  "oversight-staging.academorix.com": "oversight",
  "oryx-sites-staging.academorix.com": "sites",
};
const TABLE_CASES: Record<EdgeEnv, Record<string, AppKey>> = {
  production: PRODUCTION,
  staging: STAGING,
};

for (const e of EDGE_ENVS) {
  for (const [host, app] of Object.entries(TABLE_CASES[e])) {
    test(`${e}: ${host} goes to ${app}`, async () => {
      const r = resolveHost(host, TABLES[e]);
      assert.ok(r.kind === "app" || r.kind === "slug", `${host}: ${r.kind}`);
      assert.equal(r.app, app);
      const { env, stubs } = stubEnv(e);
      const res = await handle(new Request(`https://${host}/x`), env, never);
      assert.equal(res.headers.get(EDGE_HEADER), app);
      assert.equal(stubs[BINDINGS[app]].seen.length, 1);
    });
  }
}

test("production binds the six real Workers and names the apps store and the .site domain", () => {
  assert.equal(resolveHost("apps.academorix.com", TABLES.production).kind, "app");
  assert.equal(resolveHost("oryx.academorix.site", TABLES.production).kind, "app");
  // One label only, and never the bare domain: neither is an academy site.
  assert.equal(resolveHost("a.b.academorix.site", TABLES.production).kind, "unknown");
  assert.equal(resolveHost("academorix.site", TABLES.production).kind, "unknown");
  // The staging edge has no .site hosts.
  assert.equal(resolveHost("oryx.academorix.site", TABLES.staging).kind, "unknown");
});

test("staging: every host of the staging table whose Worker exists is on the edge's owned list", () => {
  const owned = new Set(OWNED.staging.map(patternHost));
  const pending = new Set<string>(PENDING_WORKERS.staging);
  const hosts = Object.keys(TABLES.staging.exact);
  assert.ok(hosts.includes("apps-staging.academorix.com"));
  assert.ok(hosts.includes("oversight-staging.academorix.com"));
  for (const h of hosts) {
    const app = TABLES.staging.exact[h];
    if (pending.has(app)) assert.equal(owned.has(h), false, `${h}: its Worker is missing`);
    else assert.ok(owned.has(h), `${h} is not owned by the staging edge`);
  }
  assert.ok(owned.has("*-sites-staging.academorix.com"));
  // Oversight's staging Worker is missing: the host stays in the table, is not attached, and (with no
  // OVERSIGHT binding, as in wrangler.jsonc) answers the branded 404 if a request ever reaches the edge.
  assert.equal(owned.has("oversight-staging.academorix.com"), false);
});

test("staging without an OVERSIGHT binding: the oversight host answers the branded 404, everything else is served", async () => {
  const { env, stubs } = stubEnv(
    "staging",
    Object.values(BINDINGS).filter((b) => b !== "OVERSIGHT" && b !== "PITCH"),
  );
  assert.equal(resolveHost("oversight-staging.academorix.com", TABLES.staging).kind, "app");
  const res = await handle(new Request("https://oversight-staging.academorix.com/"), env, never);
  assert.equal(res.status, 404);
  assert.equal(res.headers.get(EDGE_HEADER), "unknown");
  assert.equal(res.headers.get("X-Robots-Tag"), "noindex, nofollow");
  for (const s of Object.values(stubs)) assert.deepEqual(s.seen, [], "no app, and not the console");
  const ok = await handle(new Request("https://staging.console.academorix.com/"), env, never);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get(EDGE_HEADER), "console");
});

// --- Oversight is not in production -------------------------------------------------------------------

test("production without Oversight: no app, no binding, and its hosts answer the branded 404", async () => {
  // No production table entry leads to the oversight app, by any path.
  const t = TABLES.production;
  const apps = new Set<string>([
    ...Object.values(t.exact),
    ...t.families.map((f) => f.app),
    ...(t.slugApp ? [t.slugApp] : []),
    ...(t.customDomains ? [t.customDomains] : []),
  ]);
  assert.equal(apps.has("oversight"), false);
  // An environment with no OVERSIGHT binding at all (the production wrangler) serves everything else
  // and answers its hosts 404: never a 502 for a missing binding.
  const { env, stubs } = stubEnv(
    "production",
    Object.values(BINDINGS).filter((b) => b !== "OVERSIGHT"),
  );
  for (const host of ["oversight-demo.academorix.com", "oversight.academorix.com"]) {
    assert.deepEqual(resolveHost(host, t), { kind: "reserved" });
    const res = await handle(new Request(`https://${host}/`), env, never);
    assert.equal(res.status, 404);
    assert.equal(res.headers.get(EDGE_HEADER), "reserved");
  }
  for (const s of Object.values(stubs)) assert.deepEqual(s.seen, [], "no app, and not the console");
  // ... and even with a binding present, the production edge never calls it.
  const withBinding = stubEnv("production");
  await handle(new Request("https://oversight-demo.academorix.com/"), withBinding.env, never);
  assert.deepEqual(withBinding.stubs.OVERSIGHT.seen, []);
  // The staging hosts of Oversight and the apps store belong to the staging edge only.
  for (const host of ["oversight-staging.academorix.com", "apps-staging.academorix.com"])
    assert.deepEqual(resolveHost(host, t), { kind: "reserved" });
});

test("production with a binding missing: that app's hosts answer the branded 404, the others are served", async () => {
  const { env, stubs } = stubEnv(
    "production",
    Object.values(BINDINGS).filter((b) => b !== "PITCH"),
  );
  const res = await handle(new Request("https://pitch.academorix.com/"), env, never);
  assert.equal(res.status, 404);
  assert.equal(res.headers.get(EDGE_HEADER), "unknown");
  for (const s of Object.values(stubs)) assert.deepEqual(s.seen, []);
  const ok = await handle(new Request("https://help.academorix.com/"), env, never);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get(EDGE_HEADER), "docs");
});

// --- the branded 404 -----------------------------------------------------------------------------------

const UNKNOWN_HOSTS: [EdgeEnv, string][] = [
  ["production", "a.b.academorix.com"],
  ["production", "oversight-demo.academorix.com"],
  ["production", "academorix.com.evil.example"],
  ["production", "203.0.113.7"],
  ["staging", "oryx.academorix.com"],
  ["staging", "help.academorix.com"],
];

test("unknown, reserved and excluded hosts get a branded 404 page, never the console", async () => {
  for (const [e, host] of UNKNOWN_HOSTS) {
    const { env, stubs } = stubEnv(e);
    const res = await handle(new Request(`https://${host}/sign-in`), env, never);
    assert.equal(res.status, 404, `${e} ${host}`);
    assert.match(res.headers.get("Content-Type") ?? "", /^text\/html/);
    const html = await res.text();
    assert.match(html, /<h1>Page not found<\/h1>/);
    assert.match(html, /<svg/, "carries the brand drawing");
    assert.match(html, /aria-hidden="true"/, "the drawing is decorative");
    assert.match(html, /prefers-color-scheme:dark/, "light and dark");
    assert.equal(res.headers.get("X-Robots-Tag"), "noindex, nofollow");
    for (const s of Object.values(stubs)) assert.deepEqual(s.seen, [], `${e} ${host}: no app`);
    // The page never echoes the requested host or path.
    assert.equal(html.includes(host), false);
    assert.equal(html.includes("sign-in"), false);
  }
});

test("the 404 page carries the security headers (CSP with frame-ancestors, HSTS, framing, referrer, permissions)", async () => {
  const { env } = stubEnv("production");
  const res = await handle(new Request("https://a.b.academorix.com/"), env, never);
  for (const [name, value] of Object.entries(EDGE_SECURITY_HEADERS))
    assert.equal(res.headers.get(name), value, name);
  const csp = res.headers.get("Content-Security-Policy") ?? "";
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /default-src 'none'/);
  assert.equal(res.headers.get("X-Frame-Options"), "DENY");
  assert.match(res.headers.get("Strict-Transport-Security") ?? "", /max-age=\d+/);
  assert.equal(res.headers.get("Referrer-Policy"), "strict-origin-when-cross-origin");
  assert.match(res.headers.get("Permissions-Policy") ?? "", /camera=\(\)/);
  assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
});

test("the 404 page speaks the visitor's language (one of the fifteen), right to left in Arabic", async () => {
  const { env } = stubEnv("production");
  const en = await handle(new Request("https://a.b.academorix.com/"), env, never);
  const enHtml = await en.text();
  assert.match(enHtml, /<html lang="en" dir="ltr">/);
  assert.ok(enHtml.includes(EDGE_WORDS.en["edge.page.notFound.title"]!));
  assert.equal(en.headers.get("Vary"), "Accept-Language");
  const ar = await handle(
    new Request("https://a.b.academorix.com/", {
      headers: { "Accept-Language": "ar-AE,ar;q=0.9" },
    }),
    env,
    never,
  );
  const arHtml = await ar.text();
  assert.match(arHtml, /<html lang="ar" dir="rtl">/);
  assert.ok(arHtml.includes(EDGE_WORDS.ar["edge.page.notFound.title"]!));
  assert.ok(arHtml.includes(EDGE_ART.error.rtl), "the mirrored drawing");
  assert.ok(enHtml.includes(EDGE_ART.error.ltr));
  const fr = await handle(
    new Request("https://a.b.academorix.com/", {
      headers: { "Accept-Language": "fr-FR,fr;q=0.9" },
    }),
    env,
    never,
  );
  const frHtml = await fr.text();
  assert.match(frHtml, /<html lang="fr" dir="ltr">/);
  assert.ok(frHtml.includes(EDGE_WORDS.fr["edge.page.notFound.title"]!));
  assert.equal(edgeLang("sw, fr;q=0.5"), "fr", "the first supported language decides");
  assert.equal(edgeLang(null), "en");
  assert.equal(edgeLang("AR"), "ar");
});

test("the 404 page's drawing is the brand set's `error` drawing, as the sites Worker draws it", () => {
  const sites = JSON.parse(
    readFileSync(join(appsDir, "sites", "sites", "src", "content", "outage", "art.json"), "utf8"),
  );
  assert.deepEqual(EDGE_ART.error, { ltr: sites.art.error.ltr, rtl: sites.art.error.rtl });
});

// --- docs. -> help. -----------------------------------------------------------------------------------

test("docs.academorix.com answers a permanent redirect to help, path and query kept", async () => {
  const { env, stubs } = stubEnv("production");
  const res = await handle(
    new Request("https://docs.academorix.com/en/guides/start?q=1&x=%2F"),
    env,
    never,
  );
  assert.equal(res.status, 301);
  assert.equal(
    res.headers.get("Location"),
    "https://help.academorix.com/en/guides/start?q=1&x=%2F",
  );
  assert.equal(res.headers.get(EDGE_HEADER), "redirect");
  assert.equal(res.headers.get("X-Frame-Options"), "DENY");
  for (const s of Object.values(stubs)) assert.deepEqual(s.seen, []);
  // A request that tries to send the visitor elsewhere still lands on help.
  const sneaky = await handle(
    new Request("https://docs.academorix.com//evil.example/"),
    env,
    never,
  );
  assert.ok(sneaky.headers.get("Location")?.startsWith("https://help.academorix.com/"));
  // Only the production table has it.
  assert.equal(resolveHost("docs.academorix.com", TABLES.staging).kind, "unknown");
  // The route is one of the edge's, with its probe on the same resolution.
  const route = ROUTES.production.find((r) => r.pattern === "docs.academorix.com/*");
  assert.deepEqual(resolveHost(route?.probe ?? "", TABLES.production), {
    kind: "redirect",
    to: "help.academorix.com",
  });
});

// --- the hosts that stay out of the edge ------------------------------------------------------------------

test("api., staging.api., downloads., assets. and investors. stay out of the edge", async () => {
  assert.deepEqual(
    [...EXCLUDED_HOSTS],
    [
      "api.academorix.com",
      "staging.api.academorix.com",
      "downloads.academorix.com",
      "assets.academorix.com",
      "investors.academorix.com",
    ],
  );
  for (const e of EDGE_ENVS) {
    const { env, stubs } = stubEnv(e);
    for (const host of EXCLUDED_HOSTS) {
      // Not an academy slug (production's catch-all), not an app, not the console.
      assert.deepEqual(resolveHost(host, TABLES[e]), { kind: "excluded" }, `${e} ${host}`);
      const res = await handle(new Request(`https://${host}/anything`), env, never);
      assert.equal(res.status, 404, `${e} ${host}`);
      assert.equal(res.headers.get(EDGE_HEADER), "excluded");
      // A look-alike label of an excluded host is a different host.
      assert.notEqual(resolveHost(`x.${host}`, TABLES[e]).kind, "app");
    }
    for (const s of Object.values(stubs)) assert.deepEqual(s.seen, [], e);
  }
  // No route is ever owned for them, in either environment, and each is catalogued as excluded.
  for (const e of EDGE_ENVS) {
    for (const host of EXCLUDED_HOSTS) {
      const route = ROUTES[e].find((r) => r.pattern === `${host}/*`);
      assert.equal(route?.excluded, true, `${e}: ${host} is catalogued as excluded`);
      assert.equal(route?.fallback, null, `${e}: ${host} has no Worker to fall back to`);
      assert.equal(OWNED[e].includes(`${host}/*`), false, `${e}: ${host} is never owned`);
    }
    for (const r of ROUTES[e])
      if (r.excluded) assert.ok(EXCLUDED_HOSTS.includes(patternHost(r.pattern)), r.pattern);
  }
});

// --- X-Tenant-Hint (ADR 0014 §5) ----------------------------------------------------------------------------

const HINT = "ten_9f2c";
function withHint(host: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  headers.set(TENANT_HINT_HEADER, HINT);
  return new Request(`https://${host}/`, { ...init, headers });
}

test("X-Tenant-Hint reaches the console on academy hosts only", async () => {
  const academy = ["oryx.academorix.com", "kouta-sandbox.academorix.com"];
  for (const host of academy) {
    const { env, stubs } = stubEnv("production");
    await handle(withHint(host), env, never);
    assert.equal(stubs.CONSOLE.seen[0].headers.get(TENANT_HINT_HEADER), HINT, host);
  }
  // An academy's own domain (production, lookup off) is the console too.
  const custom = stubEnv("production");
  await handle(withHint("portal.example-academy.com"), custom.env, never);
  assert.equal(custom.stubs.CONSOLE.seen[0].headers.get(TENANT_HINT_HEADER), HINT);
});

test("X-Tenant-Hint is dropped on every host that is not an academy host", async () => {
  const hosts: [EdgeEnv, string, string][] = [
    ["production", "academorix.com", "WEB"],
    ["production", "apps.academorix.com", "WEB"],
    ["production", "help.academorix.com", "DOCS"],
    ["production", "ops.academorix.com", "OPS"],
    ["production", "pitch.academorix.com", "PITCH"],
    ["production", "console.academorix.com", "CONSOLE"],
    ["production", "auth.academorix.com", "CONSOLE"],
    ["production", "go.academorix.com", "CONSOLE"],
    ["production", "oryx.sites.academorix.com", "SITES"],
    ["production", "oryx.academorix.site", "SITES"],
    ["staging", "staging.academorix.com", "WEB"],
    ["staging", "staging.console.academorix.com", "CONSOLE"],
    ["staging", "staging.help.academorix.com", "DOCS"],
    ["staging", "staging.ops.academorix.com", "OPS"],
    ["staging", "oversight-staging.academorix.com", "OVERSIGHT"],
    ["staging", "oryx-sites-staging.academorix.com", "SITES"],
  ];
  for (const [e, host, binding] of hosts) {
    const { env, stubs } = stubEnv(e);
    await handle(withHint(host), env, never);
    assert.equal(stubs[binding].seen.length, 1, host);
    assert.equal(stubs[binding].seen[0].headers.has(TENANT_HINT_HEADER), false, `${e} ${host}`);
  }
  // A verified website domain goes to sites, which is not an academy console: no hint there either.
  const lookedUp = stubEnv("production", undefined, { CUSTOM_HOST_LOOKUP: "sites-resolve" });
  await handle(withHint("www.example-academy.com"), lookedUp.env, async () => true);
  assert.equal(lookedUp.stubs.SITES.seen[0].headers.has(TENANT_HINT_HEADER), false);
});

test("the edge adds no X-Tenant-Hint of its own, and drops a hint without touching the rest of the request", async () => {
  // Academy host, no hint sent: none is added (the edge knows a slug, never the tenant id).
  const a = stubEnv("production");
  await handle(new Request("https://oryx.academorix.com/"), a.env, never);
  assert.equal(a.stubs.CONSOLE.seen[0].headers.has(TENANT_HINT_HEADER), false);
  // Another host, no hint: the very same request object reaches the app, untouched.
  const b = stubEnv("production");
  const req = new Request("https://help.academorix.com/en");
  await handle(req, b.env, never);
  assert.equal(b.stubs.DOCS.seen[0], req);
  // A dropped hint keeps the URL, the method, the other headers and the body.
  const c = stubEnv("production");
  await handle(
    withHint("help.academorix.com", {
      method: "POST",
      body: "payload",
      headers: { "Content-Type": "text/plain", Cookie: "a=b" },
    }),
    c.env,
    never,
  );
  const got = c.stubs.DOCS.seen[0];
  assert.equal(got.url, "https://help.academorix.com/");
  assert.equal(got.method, "POST");
  assert.equal(got.headers.get("Content-Type"), "text/plain");
  assert.equal(got.headers.get("Cookie"), "a=b");
  assert.equal(await got.text(), "payload");
});
