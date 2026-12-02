// Edge needs from runway (ADR 0084 section 9, wave E; ACA-2962 plan, ACA-3024 build).
//
// Each runway unit declares what it needs from the edge in the optional `edge:` block of its own
// `runway.yaml` (schema: packages/academorix/cli/src/config/runway/runway.v2.schema.json). This module reads
// every block, checks that one host has one owner, and writes the generated files under
// `.generated/edge/`:
//
//   table.<env>.json          the host table, the routes and the maintenance sets of one environment
//   bindings.<env>.json       the service bindings the edge needs in that environment
//   attach-plan.<env>.json    what packages/academorix/cli/src/core/scripts/deploy/cf-edge-routes.script.mjs
//                             attaches: the route catalogue with its fallbacks, and the owned patterns
//   wrangler.declared.<env>.json  the `declared-<env>` block of workers/platform/edge/wrangler.jsonc
//   manifest.json             a version, a content hash, the owner of every host and pattern, the overlaps
//
// Pure: no network, no credential, no Cloudflare call. `edgeFindings` is the runway check (rules E1, E2),
// `buildEdge` the generator, `staleFiles` the `--check`. Nothing is written here; the script does that.
//
// Until an environment is switched (ADR 0084 section 11, wave E step 4) the edge still reads its hand
// tables (workers/platform/edge/src/functions/table.function.ts, owned.function.ts); the parity test
// (packages/academorix/cli/__tests__/deploy/edge-generated-parity.test.mjs) proves the generated files say the same.

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** The environments the edge has a table for. */
export const EDGE_ENVS = ["staging", "production"];

/** The apps behind the edge, each reached through a service binding of the same upper-case name. */
export const EDGE_APPS = ["console", "docs", "ops", "web", "sites", "oversight", "pitch"];

export const GENERATED_DIR = ".generated/edge";

/** The format version of the generated files (not the content: `manifest.json` carries the hash). */
export const FORMAT_VERSION = 1;

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const escapeRe = (s) => s.replace(/[.+^${}()|[\]\\?]/g, "\\$&");

/** The host part of a route pattern (`*.sites.academorix.com/*` is `*.sites.academorix.com`). */
export const patternHost = (pattern) => pattern.replace(/\/.*$/, "");

const envKey = (env) => env; // the unit's `environments.<key>` for a logical edge environment

/** { file, unit, doc, edge } for every version 2 unit with an `edge:` block, by unit name. */
export function edgeUnits(units) {
  return units
    .filter((u) => u.doc?.version === 2 && u.doc.edge && typeof u.doc.edge === "object")
    .map((u) => ({ file: u.file, unit: u.doc.unit, doc: u.doc, edge: u.doc.edge }))
    .sort((a, b) => (a.unit < b.unit ? -1 : a.unit > b.unit ? 1 : 0));
}

/** Every Worker name a unit deploys to in `env` (its `environments.<env>.target`), for the fallback check. */
function targetsOf(allUnits, env) {
  const out = new Set();
  for (const u of allUnits) {
    const t = u.doc?.environments?.[envKey(env)]?.target;
    if (typeof t === "string" && /^[a-z][a-z0-9-]*$/.test(t)) out.add(t);
  }
  return out;
}

/** The environment's block of a unit, with every list defaulted. */
function envBlock(u, env) {
  const e = u.edge[env] ?? {};
  return {
    hosts: {
      exact: e.hosts?.exact ?? [],
      families: e.hosts?.families ?? [],
      slug: e.hosts?.slug === true,
      customDomains: e.hosts?.customDomains === true,
    },
    routes: e.routes ?? [],
    redirects: e.redirects ?? {},
    reserved: e.reserved ?? [],
    excluded: e.excluded ?? [],
    neverSwitched: e.neverSwitched ?? [],
    except: e.except ?? [],
    headers: e.headers ?? [],
    cache: e.cache ?? [],
  };
}

const familyText = (f) => `*${f.join === "-" ? "-" : "."}${f.suffix}`;

/** Every host-ish thing one unit claims in one environment: { unit, kind, text }. */
function claimsOf(u, env) {
  const b = envBlock(u, env);
  const claims = [];
  const add = (kind, text) => claims.push({ unit: u.unit, kind, text });
  for (const h of b.hosts.exact) add("exact", h);
  for (const f of b.hosts.families) add("family", familyText(f));
  if (b.hosts.slug) add("slug", "*.@zone");
  if (b.hosts.customDomains) add("custom", "*");
  for (const r of b.routes) add("route", patternHost(r.pattern));
  for (const from of Object.keys(b.redirects)) add("redirect", from);
  for (const h of b.reserved) add("reserved", h);
  for (const h of b.excluded) add("excluded", h);
  return claims;
}

/** The engine-wide facts the unit named `edge` declares: the zone and the platform suffixes. */
function engineOf(eus) {
  const e = eus.find((u) => u.edge.zone || u.edge.platformSuffixes);
  return {
    file: e?.file ?? "workers/platform/edge/runway.yaml",
    zone: e?.edge.zone ?? "academorix.com",
    platformSuffixes: e?.edge.platformSuffixes ?? [],
  };
}

/** Does the wide claim `w` cover the narrower `c` of another unit? Cloudflare `*` matches any characters. */
function covers(w, c, { zone, platformSuffixes }) {
  if (w.unit === c.unit || w.text === c.text) return false;
  const text = (t) => t.replace("@zone", zone);
  const sample = text(c.text).replaceAll("*", "x");
  if (w.kind === "slug") return new RegExp(`^[^.]+\\.${escapeRe(zone)}$`).test(sample);
  if (w.kind === "custom")
    return !platformSuffixes.some((s) => sample === s || sample.endsWith(`.${s}`));
  if (w.kind === "family") {
    const tail = w.text.slice(1); // `.suffix` or `-suffix`
    if (!sample.endsWith(tail)) return false;
    return LABEL.test(sample.slice(0, -tail.length));
  }
  if (w.kind === "route" && w.text.includes("*"))
    return new RegExp(`^${w.text.split("*").map(escapeRe).join(".*")}$`).test(sample);
  return false;
}

const isWide = (c) => c.kind === "slug" || c.kind === "custom" || c.text.includes("*");

/**
 * Per environment: the claims, the overlaps a wide claim has with another unit's narrower claims, and the
 * findings (E1) for two owners and for an overlap its owner has not declared with `except`.
 */
function analyse(eus, env) {
  const findings = [];
  const eng = engineOf(eus);
  const find = (id, file, message) => findings.push({ id, file, message });
  const all = eus.flatMap((u) => claimsOf(u, env).map((c) => ({ ...c, file: u.file })));

  // One host, one owner: the same text claimed by two units; one slug and one custom-domain catch-all.
  const byText = new Map();
  for (const c of all) {
    const key = c.kind === "slug" || c.kind === "custom" ? `@${c.kind}` : c.text;
    if (!byText.has(key)) byText.set(key, new Map());
    const owners = byText.get(key);
    if (!owners.has(c.unit)) owners.set(c.unit, c);
  }
  for (const [key, owners] of byText) {
    if (owners.size < 2) continue;
    const names = [...owners.keys()].sort();
    const what =
      key === "@slug"
        ? "the academy-host catch-all (hosts.slug)"
        : key === "@custom"
          ? "the academies' own domains (hosts.customDomains)"
          : `\`${key}\``;
    find(
      "E1",
      owners.get(names[1]).file,
      `${env}: ${what} is claimed by ${names.join(" and ")}; one host, one owner. Keep it in one unit's edge.${env} block`,
    );
  }

  // Overlaps: a wide claim of one unit over a narrower claim of another must be listed in `except`.
  const required = new Map(); // `${wideUnit}|${owner}:${text}` -> { wide, narrow }
  for (const w of all.filter(isWide))
    for (const c of all)
      if (covers(w, c, eng)) {
        const k = `${w.unit}|${c.unit}:${c.text}`;
        if (!required.has(k)) required.set(k, { wide: w, narrow: c });
      }
  for (const u of eus) {
    const listed = new Set(envBlock(u, env).except);
    for (const { wide, narrow } of required.values()) {
      if (wide.unit !== u.unit) continue;
      const entry = `${narrow.unit}:${narrow.text}`;
      if (!listed.has(entry))
        find(
          "E1",
          u.file,
          `${env}: ${u.unit}'s \`${wide.text.replace("@zone", eng.zone)}\` also covers ${narrow.unit}'s \`${narrow.text}\`; ` +
            `Cloudflare answers with the most specific route, so declare it on purpose: add "${entry}" to edge.${env}.except`,
        );
      listed.delete(entry);
    }
    for (const stale of listed)
      find(
        "E1",
        u.file,
        `${env}: edge.${env}.except names "${stale}", which no wide claim of ${u.unit} covers (or its owner no longer declares); remove it`,
      );
  }
  const overlaps = [...required.values()]
    .map(({ wide, narrow }) => ({
      host: narrow.text,
      answers: narrow.unit,
      broader: wide.text.replace("@zone", eng.zone),
      broaderOwner: wide.unit,
      why: "the most specific zone route wins; a Custom Domain wins over a zone route on the same host (ACA-2032)",
    }))
    .sort((a, b) => (a.host + a.answers < b.host + b.answers ? -1 : 1));
  const uniqueOverlaps = overlaps.filter(
    (o, i) => i === 0 || o.host !== overlaps[i - 1].host || o.answers !== overlaps[i - 1].answers,
  );
  return { findings, overlaps: uniqueOverlaps, eng };
}

const sortStrings = (list) => [...new Set(list)].sort();

/** One environment's generated model, plus the E2 findings of its declarations. */
function modelOf(eus, allUnits, env) {
  const findings = [];
  const find = (id, file, message) => findings.push({ id, file, message });
  const eng = engineOf(eus);
  const targets = targetsOf(allUnits, env);
  const edgeUnit = eus.find((u) => u.unit === "edge");
  const edgeWorker = edgeUnit?.doc.environments?.[envKey(env)]?.target ?? null;

  const apps = new Map(); // app key -> unit
  for (const u of eus) {
    if (!u.edge.app) continue;
    if (apps.has(u.edge.app))
      find(
        "E2",
        u.file,
        `edge.app "${u.edge.app}" is also the app of unit ${apps.get(u.edge.app).unit}; one app per unit`,
      );
    else apps.set(u.edge.app, u);
  }

  const exact = {};
  const families = [];
  const redirects = {};
  const excluded = [];
  const reserved = [];
  const routes = [];
  let slugApp = null;
  let customDomains = null;
  const used = new Set();
  const neverSwitched = [];
  const byApp = new Map();

  for (const u of eus) {
    const b = envBlock(u, env);
    const serves =
      b.hosts.exact.length > 0 ||
      b.hosts.families.length > 0 ||
      b.hosts.slug ||
      b.hosts.customDomains;
    if (serves && !u.edge.app)
      find(
        "E2",
        u.file,
        `${env}: declares hosts but edge.app is missing (one of ${EDGE_APPS.join(", ")})`,
      );
    const app = u.edge.app;
    if (serves && app) used.add(app);
    for (const h of b.hosts.exact) exact[h] = app;
    for (const f of b.hosts.families)
      families.push({
        suffix: f.suffix,
        app,
        ...(f.join === "-" ? { join: "-" } : {}),
      });
    if (b.hosts.slug) slugApp = app ?? null;
    if (b.hosts.customDomains) customDomains = app ?? null;
    Object.assign(redirects, b.redirects);
    excluded.push(...b.excluded);
    reserved.push(...b.reserved);
    neverSwitched.push(...b.neverSwitched);

    const planned = u.doc.environments?.[envKey(env)];
    const pending = !planned || planned.state === "planned";
    if (app) byApp.set(app, { unit: u, pending, worker: planned?.target ?? null });

    for (const r of b.routes) {
      const host = patternHost(r.pattern);
      const fallback = r.fallback === "custom_domain" ? null : r.fallback;
      if (fallback && edgeWorker && fallback === edgeWorker)
        find("E2", u.file, `${env}: route ${r.pattern} falls back to the edge itself`);
      else if (fallback && targets.size > 0 && !targets.has(fallback))
        find(
          "E2",
          u.file,
          `${env}: route ${r.pattern} falls back to the Worker "${fallback}", which no unit targets in ${env}; name a unit's Worker or custom_domain`,
        );
      const probe = r.probe ?? (host.includes("*") ? null : host);
      if (!probe)
        find("E2", u.file, `${env}: route ${r.pattern} is a wildcard, so it needs a probe host`);
      if (r.state === "owned" && r.zone && r.zone !== eng.zone)
        find(
          "E2",
          u.file,
          `${env}: route ${r.pattern} is on the zone ${r.zone}; the edge only attaches routes on ${eng.zone}, so it stays declared`,
        );
      routes.push({
        pattern: r.pattern,
        fallback,
        probe: probe ?? host,
        expect: r.expect ?? "2xx-3xx",
        ...(r.state === "retired" ? { retired: true } : {}),
        ...(r.zone ? { zone: r.zone } : {}),
        state: r.state,
        unit: u.unit,
        app: app ?? null,
        pending,
      });
    }
    for (const c of b.cache)
      if (u.edge.access && u.edge.access !== "none")
        find(
          "E2",
          u.file,
          `${env}: cache rule for ${c.path} on a unit behind Access; never cache an authenticated path`,
        );
      else if (/^\/(api|auth|ops|ops-)/.test(c.path))
        find("E2", u.file, `${env}: cache rule for ${c.path}: never cache an authenticated path`);
  }
  for (const h of sortStrings(excluded))
    routes.push({
      pattern: `${h}/*`,
      fallback: null,
      probe: h,
      expect: "below-500",
      excluded: true,
      state: "excluded",
      unit: eus.find((u) => envBlock(u, env).excluded.includes(h))?.unit ?? null,
      app: null,
      pending: false,
    });

  // An attached route must not belong to an app whose Worker does not exist yet.
  for (const r of routes)
    if (r.state === "owned" && r.pending && r.app)
      find(
        "E2",
        eus.find((u) => u.unit === r.unit)?.file ?? "runway.yaml",
        `${env}: route ${r.pattern} is owned, but ${r.unit} has no running ${env} environment (its Worker is missing); keep it declared`,
      );

  const pendingWorkers = EDGE_APPS.filter((a) => used.has(a) && byApp.get(a)?.pending);
  const bindings = EDGE_APPS.filter((a) => used.has(a) && !byApp.get(a)?.pending).map((a) => {
    const info = byApp.get(a);
    if (!info.worker)
      find(
        "E2",
        info.unit.file,
        `${env}: app ${a} serves hosts but the unit has no environments.${env}.target`,
      );
    return { app: a, binding: info.unit.edge.binding ?? a.toUpperCase(), worker: info.worker };
  });

  const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  const rank = (p) => (p === "*/*" ? 3 : patternHost(p).startsWith("*") ? 2 : 1);
  routes.sort((a, b) => rank(a.pattern) - rank(b.pattern) || order(a.pattern, b.pattern));
  const tail = (f) => `${f.join ?? "."}${f.suffix}`;
  families.sort((a, b) => tail(b).length - tail(a).length || order(tail(a), tail(b)));

  const sortedExact = Object.fromEntries(Object.entries(exact).sort(([a], [b]) => order(a, b)));
  const sortedRedirects = Object.fromEntries(
    Object.entries(redirects).sort(([a], [b]) => order(a, b)),
  );
  const table = {
    exact: sortedExact,
    families,
    redirects: sortedRedirects,
    excluded: sortStrings(excluded),
    reserved: sortStrings(reserved),
    slugApp,
    customDomains,
  };
  const switchedApps = EDGE_APPS.filter((a) => apps.get(a)?.edge.maintenance === "switch");
  const appFacts = Object.fromEntries(
    EDGE_APPS.filter((a) => apps.has(a)).map((a) => {
      const u = apps.get(a);
      return [
        a,
        {
          unit: u.unit,
          maintenance: u.edge.maintenance ?? "never",
          access: u.edge.access ?? "none",
          pending: byApp.get(a)?.pending ?? true,
        },
      ];
    }),
  );
  const headers = eus.flatMap((u) =>
    envBlock(u, env).headers.map((h) => ({ unit: u.unit, app: u.edge.app ?? null, ...h })),
  );
  const cache = eus.flatMap((u) =>
    envBlock(u, env).cache.map((c) => ({ unit: u.unit, app: u.edge.app ?? null, ...c })),
  );
  const owned = routes.filter((r) => r.state === "owned").map((r) => r.pattern);
  const clean = (r) => ({
    pattern: r.pattern,
    fallback: r.fallback,
    probe: r.probe,
    expect: r.expect,
    ...(r.retired ? { retired: true } : {}),
    ...(r.excluded ? { excluded: true } : {}),
    ...(r.zone ? { zone: r.zone } : {}),
  });
  return {
    findings,
    env,
    zone: eng.zone,
    edgeWorker,
    table,
    routes,
    owned,
    pendingWorkers,
    bindings,
    platformSuffixes: eng.platformSuffixes,
    maintenance: { switchedApps, neverSwitched: sortStrings(neverSwitched) },
    apps: appFacts,
    headers,
    cache,
    clean,
  };
}

/** Stable JSON: object keys sorted, two-space indent, a final newline. */
export function stableJson(value) {
  const sort = (v) =>
    Array.isArray(v)
      ? v.map(sort)
      : v && typeof v === "object"
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, sort(v[k])]),
          )
        : v;
  return `${JSON.stringify(sort(value), null, 2)}\n`;
}

/**
 * The generated files and every finding. `units` is loadUnits() output (all of the repo's units, so a
 * Worker name can be checked). Without any `edge:` block the result is empty.
 */
export function buildEdge(units) {
  const eus = edgeUnits(units);
  const findings = [];
  const files = {};
  if (eus.length === 0) return { files, findings, models: {} };
  const owners = {};
  const overlapsByEnv = {};
  const models = {};
  for (const env of EDGE_ENVS) {
    const a = analyse(eus, env);
    findings.push(...a.findings);
    overlapsByEnv[env] = a.overlaps;
    const m = modelOf(eus, units, env);
    findings.push(...m.findings);
    models[env] = m;
    files[`table.${env}.json`] = stableJson({
      env,
      zone: m.zone,
      edgeWorker: m.edgeWorker,
      table: m.table,
      routes: m.routes.map(m.clean),
      pendingWorkers: m.pendingWorkers,
      platformSuffixes: m.platformSuffixes,
      maintenance: m.maintenance,
      apps: m.apps,
      headers: m.headers,
      cache: m.cache,
    });
    files[`bindings.${env}.json`] = stableJson({ env, bindings: m.bindings });
    files[`attach-plan.${env}.json`] = stableJson({
      env,
      edge: m.edgeWorker,
      zone: m.zone,
      catalogue: m.routes.map(m.clean),
      owned: m.owned,
    });
    files[`wrangler.declared.${env}.json`] = stableJson({
      block: `declared-${env}`,
      name: m.edgeWorker,
      vars: { EDGE_EXCLUDED_HOSTS: m.table.excluded.join(" ") },
      routes: m.routes
        .filter((r) => !r.retired && !r.excluded)
        .map((r) => ({ pattern: r.pattern, zone_name: r.zone ?? m.zone })),
    });
    owners[env] = {
      hosts: Object.fromEntries(
        eus
          .flatMap((u) =>
            claimsOf(u, env)
              .filter((c) => ["exact", "redirect", "reserved", "excluded"].includes(c.kind))
              .map((c) => [c.text, u.unit]),
          )
          .sort(([x], [y]) => (x < y ? -1 : 1)),
      ),
      patterns: Object.fromEntries(m.routes.map((r) => [r.pattern, r.unit])),
    };
  }
  const body = Object.entries(files)
    .map(([p, t]) => `${p}\n${t}`)
    .join("\n");
  const hash = createHash("sha256").update(body).digest("hex");
  files["manifest.json"] = stableJson({
    version: FORMAT_VERSION,
    hash,
    note: "Generated by `pnpm academorix gen edge` from every unit's runway.yaml `edge:` block (ADR 0084 section 9). Do not edit.",
    owners,
    overlaps: overlapsByEnv,
  });
  return { files, findings, models };
}

/** The runway check's view: rules E1 (one host, one owner, overlaps) and E2 (the declarations make sense). */
export function edgeFindings(units) {
  return buildEdge(units).findings;
}

/**
 * `--check`: the generated files that differ from what is on disk under `outDir`, and files on disk the
 * generator no longer makes. Empty means current.
 */
export function staleFiles(root, files, outDir = GENERATED_DIR) {
  const dir = join(root, outDir);
  const stale = [];
  for (const [name, text] of Object.entries(files)) {
    const p = join(dir, name);
    if (!existsSync(p) || readFileSync(p, "utf8") !== text) stale.push(`${outDir}/${name}`);
  }
  if (existsSync(dir))
    for (const name of readdirSync(dir))
      if (!(name in files)) stale.push(`${outDir}/${name} (not generated any more)`);
  return stale;
}

/** The route plan the edge job feeds `planRoutes`: the catalogue and owned patterns of one environment. */
export function attachPlanOf(files, env) {
  return JSON.parse(files[`attach-plan.${env}.json`]);
}

// ---------------------------------------------------------------------------------------------
// E3: hand-written host lists (ADR 0084 section 9.5). Report only until the production switch commit makes it blocking.

/** The files whose host lists the edge wave replaces (rows 27 to 33 of the ADR's inventory). */
export const HAND_LIST_FILES = [
  "workers/platform/edge/src/functions/table.function.ts",
  "workers/platform/edge/src/functions/owned.function.ts",
  "workers/platform/edge/src/functions/detach.function.ts",
  "workers/platform/edge/src/functions/maintenance.ts",
  "packages/academorix/cli/src/core/scripts/deploy/cf-edge-routes.script.mjs",
  "packages/academorix/cli/src/core/scripts/deploy/cf-edge-bindings.mjs",
  "packages/academorix/cli/src/core/scripts/deploy/edge-host-check.script.mjs",
  "packages/academorix/cli/src/core/scripts/deploy/edge-domain-check.script.mjs",
];

const LIST_NAMES =
  /\bexport\s+const\s+(OWNED|DETACH_PENDING|TABLES|ROUTES|EXCLUDED_HOSTS|PENDING_WORKERS|NEVER_SWITCHED)\b|\bconst\s+SWITCHED_APPS\b/g;
const ZONE_LITERAL = /["'`][^"'`\n]*\bacademorix\.(?:com|site|online|app|dev)\b[^"'`\n]*["'`]/g;

/** [{ file, literals, constants }] for the hand-list files that still hold zone hostnames or a list constant. */
export function handHostLists(root, files = HAND_LIST_FILES) {
  const out = [];
  for (const file of files) {
    const p = join(root, file);
    if (!existsSync(p)) continue;
    const text = readFileSync(p, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    const literals = (text.match(ZONE_LITERAL) ?? []).length;
    const constants = [...text.matchAll(LIST_NAMES)].map((m) => m[1] ?? "SWITCHED_APPS");
    if (literals || constants.length) out.push({ file, literals, constants });
  }
  return out;
}
