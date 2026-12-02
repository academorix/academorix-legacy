// ACA-2088 step 2: the host-to-app matrix for the box 2 browser runner. src/__tests__/host-matrix.json lists every
// staging host with its app and the security headers that app sets; src/__tests__/browser/<host>.json is the
// runner's spec for the host (/work/browser-runner/run-job.mjs). This file keeps the matrix, the staging
// table and the apps' own header files in step, and keeps the specs inside what the runner reads and
// what it may touch (staging hosts, no account, no secret). Pure: reads files (node --test).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { OWNED } from "../functions/owned.function.ts";
import { patternHost, PENDING_WORKERS, resolveHost, TABLES } from "../functions/table.function.ts";

const edgeDir = join(import.meta.dirname, "../..");
const repoRoot = join(edgeDir, "..", "..", "..");

interface Entry {
  host: string;
  app: string;
  edge: string;
  access: boolean;
  statuses: number[];
  headers: { name: string; value: string; source: string }[];
}
const matrix: { env: string; hosts: Entry[] } = JSON.parse(
  readFileSync(join(edgeDir, "src", "__tests__", "host-matrix.json"), "utf8"),
);

test("the matrix is a staging matrix, and every staging host of the table is in it, with its app", () => {
  assert.equal(matrix.env, "staging");
  const byHost = new Map(matrix.hosts.map((h) => [h.host, h]));
  assert.equal(byHost.size, matrix.hosts.length, "no host twice");
  // An app whose staging Worker is missing (PENDING_WORKERS) is not on the edge, so it is not in the matrix.
  const pending = new Set<string>(PENDING_WORKERS.staging);
  for (const [host, app] of Object.entries(TABLES.staging.exact)) {
    if (pending.has(app)) assert.equal(byHost.has(host), false, `${host}: its Worker is missing`);
    else assert.equal(byHost.get(host)?.app, app, `${host} is in the matrix as ${app}`);
  }
  // The staging academy-site family is in it through a slug no academy has.
  const sites = matrix.hosts.filter((h) => h.app === "sites");
  assert.equal(sites.length, 1);
  assert.match(sites[0].host, /^edge-check-sites-staging\.academorix\.com$/);
  // The apps store is in it (ACA-2088 step 2). Oversight is not, until its staging Worker exists (ACA-2088
  // staging deploy fix): the table keeps the host, the edge has no binding and answers the branded 404.
  assert.equal(byHost.get("apps-staging.academorix.com")?.app, "web");
  assert.deepEqual(PENDING_WORKERS.staging, ["oversight"]);
  assert.equal(byHost.has("oversight-staging.academorix.com"), false);
  const hit = resolveHost("oversight-staging.academorix.com", TABLES.staging);
  assert.equal(hit.kind, "app");
  assert.equal(hit.kind === "app" ? hit.app : null, "oversight");
});

test("each matrix host resolves, on the staging edge, to the app the matrix names, and is on the edge", () => {
  const owned = OWNED.staging.map(patternHost);
  for (const h of matrix.hosts) {
    const r = resolveHost(h.host, TABLES.staging);
    assert.ok(r.kind === "app", `${h.host}: ${r.kind}`);
    assert.equal(r.app, h.app, h.host);
    assert.equal(h.edge, h.app, `${h.host}: the edge header names the app`);
    assert.ok(
      owned.some((p) => p === h.host || (p.startsWith("*") && h.host.endsWith(p.slice(1)))),
      `${h.host} is not owned by the staging edge`,
    );
    // Staging only: the production edge never serves these hosts.
    assert.notEqual(resolveHost(h.host, TABLES.production).kind, "app", `${h.host}`);
  }
});

test("every header the matrix expects is one the app sets in the file it names", () => {
  let checked = 0;
  for (const h of matrix.hosts) {
    for (const hdr of h.headers) {
      const text = readFileSync(join(repoRoot, hdr.source), "utf8");
      assert.ok(
        text.toLowerCase().includes(hdr.name.toLowerCase()),
        `${h.host}: ${hdr.source} does not set ${hdr.name}`,
      );
      assert.ok(
        text.includes(hdr.value),
        `${h.host}: ${hdr.source} does not carry ${hdr.name}: ${hdr.value}`,
      );
      checked++;
    }
  }
  // 25 with Oversight's seven (its row is out while its staging Worker is missing, PENDING_WORKERS).
  assert.ok(checked >= 18, `read ${checked} header expectations`);
  // The security headers asked for are covered for the apps that set them: CSP / frame-ancestors, HSTS,
  // framing, referrer and permissions policy.
  const names = new Set(matrix.hosts.flatMap((h) => h.headers.map((x) => x.name)));
  for (const n of [
    "Content-Security-Policy",
    "Strict-Transport-Security",
    "X-Frame-Options",
    "Referrer-Policy",
    "Permissions-Policy",
  ])
    assert.ok(names.has(n), `${n} is checked on at least one host`);
});

test("a host behind Cloudflare Access expects no edge or app header, any other host does answer", () => {
  for (const h of matrix.hosts) {
    if (h.access) {
      assert.equal(h.app, "ops");
      assert.deepEqual(h.headers, []);
    }
    assert.ok(h.statuses.length > 0);
  }
});

test("each host has a browser-runner spec under src/__tests__/browser, in the runner's own format", () => {
  const dir = join(edgeDir, "src", "__tests__", "browser");
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  assert.deepEqual(
    new Set(files),
    new Set(matrix.hosts.map((h) => `${h.host}.json`)),
    "one spec per matrix host, named after it",
  );
  const KEYS = new Set([
    "name",
    "target",
    "pages",
    "widths",
    "themes",
    "locales",
    "actions",
    "expect",
    "fullPage",
  ]);
  const names = new Set<string>();
  for (const f of files) {
    const spec = JSON.parse(readFileSync(join(dir, f), "utf8"));
    for (const k of Object.keys(spec))
      assert.ok(KEYS.has(k), `${f}: key ${k} is not in the runner's format`);
    assert.equal(spec.target.url, `https://${f.replace(/\.json$/, "")}`, f);
    assert.deepEqual(
      Object.keys(spec.target),
      ["url"],
      `${f}: a staging URL, never a served bundle`,
    );
    assert.match(spec.name, /^edge-2088-[a-z0-9-]+$/);
    assert.ok(!names.has(spec.name), `${f}: job name is unique`);
    names.add(spec.name);
    assert.ok(spec.pages.every((p: string) => p.startsWith("/")));
    assert.ok(spec.expect.length > 0, `${f}: expects something`);
    for (const e of spec.expect) assert.ok(e.text || e.noText || e.selector, `${f}: an expect`);
    // No account, no secret: the specs only look, they never sign in or type.
    assert.equal(spec.actions, undefined, `${f}: no actions`);
    // Staging hosts only.
    assert.ok(
      matrix.hosts.some((h) => spec.target.url === `https://${h.host}`),
      f,
    );
  }
});

test("the header probe is staging-only and reads the same matrix", () => {
  const script = readFileSync(join(edgeDir, "src", "__tests__", "staging-headers.mjs"), "utf8");
  assert.match(script, /host-matrix\.json/);
  assert.match(script, /not a staging host; refusing/);
  // It never sends a credential.
  assert.equal(/authorization|bearer/i.test(script), false);
});
