#!/usr/bin/env node
// Console bundle-size budget. Run after `pnpm --filter @academorix/console build`.
//
//   node packages/academorix/cli/bin/academorix.mjs check console-budget            check against the budget (exit 1 if over)
//   node packages/academorix/cli/bin/academorix.mjs check console-budget --report   print sizes only
//   node packages/academorix/cli/bin/academorix.mjs check console-budget --lock     set the initial budget to the measured size
//   node packages/academorix/cli/bin/academorix.mjs check console-budget --ratchet  after a console version bump: initial budget -5%
//
// Measures gzip size of the emitted JS and CSS in apps/academorix/console/dist/assets (source maps,
// the service worker and workbox runtime excluded). Three numbers:
//   - initial: what the first page load downloads, i.e. the entry script, its modulepreloads
//     and the stylesheets that dist/index.html references. This is the budget users feel.
//   - total: every JS + CSS asset, including route chunks that load on demand, with ONE
//     translation (see "Language catalogues" below). A growth tripwire only: route-level lazy()
//     cannot lower it, so it does not ratchet.
//   - largest: the single biggest JS chunk.
//
// Language catalogues (27 Nov 2026). The console speaks fifteen languages and a member reads ONE:
// the total counts one language's download, the largest, and leaves the other languages out. A
// language's download is its own strings (main catalogue, help, stories and lazy parts together)
// plus English's: English is every key's fallback, and a translation's chunk imports English's
// (its values are laid out in English's key order; vite.config.ts indexedCatalogs). So the total
// counts English and the largest other language, never the thirteen others. Adding a language
// does not move the total; a translation that outgrows the largest one does. Which chunk is which
// language's strings comes from the build itself, never from a file name:
// apps/academorix/console/src/build/bundle-meta.plugin.ts writes every chunk's imports and, when all of a chunk's modules
// are one language's catalogue modules, that language (CHUNK_META below; outside dist/, never
// deployed). An asset only one language loads is part of that language's download too (CTO ruling,
// 28 Nov 2026): the Noto Sans SC stylesheet, loaded with zh-Hans only, counts as zh-Hans's, never in
// the shared total (bundle-meta.ts `LANGUAGE_ASSETS` lists it with its language; no budget number
// changed). No metadata, or metadata from another build: the check fails. Separately, the strings
// load by namespace (2 Dec 2026, ACA-3042; apps/academorix/console/src/build/catalog-namespaces.plugin.ts):
// exactly one catalogue chunk is in the first load, English's shell namespace (`ns:shell`, what the
// first screen paints with; index.html modulepreloads it, so it counts in the initial size), and it
// must be there, so English paints with no round trip after the entry. Every other catalogue chunk
// (the route namespaces, every other language, help, stories) loads on demand: none may be in the
// first load (dist/index.html) or reachable from the entry by static imports.
// The numbers live in console-bundle-budget.json (with their history). Owner decision 2026-10-18
// (row 3.8): the initial budget is locked at the current size and goes down 5% per console release.
// `pnpm academorix release version` runs --ratchet, so the "Version Packages" PR carries the new, lower
// budget and its `build` check enforces it. Raise a number only in a reviewed change that says why.
//
// Deploy-like (console bundle diet, gate fix, 28 Nov 2026). The deploy builds with the public keys (PostHog, Sentry,
// Google, Turnstile, ads, web push); without them their code folds away and the bundle is smaller (posthog-js alone is
// ≈115 KiB gzip), so a keyless gate passed builds the deploy then failed. The build records which of the variables in
// packages/academorix/cli/src/config/ci/console-deploy-env.json it had (booleans only; bundle-meta.ts), every run prints `deploy-like yes|no`, and
// in CI (CI set) a measurement without every public key FAILS. The gates export the list's inert values first
// (`eval "$(node packages/academorix/cli/bin/academorix.mjs ci console-deploy-env --sh)"`); deploy-frontends.sh sets CONSOLE_BUDGET_DEPLOY=1, so a dev
// or preview deploy whose key is really unset still passes (its bundle is smaller, never under-measured).
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

import { deployLike, keylessProblem, readDeployEnv } from "../ci/console-deploy-env.script.mjs";

export const RATCHET = 0.95;

/** The budget after a release: initial -5% once per console version change; otherwise unchanged. */
export function ratchet(budget, version, date) {
  if (budget.version === version) return budget;
  const initialGzip = Math.floor(budget.initialGzip * RATCHET);
  return {
    ...budget,
    version,
    initialGzip,
    history: [
      ...budget.history,
      { version, date, initialGzip, note: `ratchet -5% on release ${version}` },
    ],
  };
}

/**
 * The budget in force on `date`: a `temporary` block (owner-approved, with an end date) holds its limits
 * until that date, then its `restore` values apply again. Extending it means changing `until`.
 */
export function effective(budget, date) {
  const t = budget.temporary;
  if (!t) return budget;
  // Fail closed: a temporary block that cannot say when it ends or what comes back must not keep the raised budget.
  const real = (d) => {
    if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
    const day = new Date(`${d}T00:00:00Z`);
    // Round trip: Date.parse accepts a day that does not exist (2026-02-30 becomes 2 March).
    return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === d;
  };
  const num = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
  if (!real(t.until) || !num(t.restore?.initialGzip) || !num(t.restore?.totalGzip))
    throw new Error(
      "temporary budget: `until` must be a YYYY-MM-DD date and `restore` must hold numeric initialGzip and totalGzip",
    );
  if (date <= t.until) return budget;
  return { ...budget, ...t.restore };
}

/** The budget locked to a measured initial size (only ever lowers it). */
export function lock(budget, measuredInitialGzip, date) {
  const initialGzip = Math.ceil(measuredInitialGzip / 1024) * 1024; // round up to whole KiB
  if (initialGzip >= budget.initialGzip) return budget;
  return {
    ...budget,
    initialGzip,
    history: [
      ...budget.history,
      { version: budget.version, date, initialGzip, note: "locked to the measured build" },
    ],
  };
}

/** The language every key falls back to: every member downloads it with their own language. */
export const SOURCE_LANGUAGE = "en";

/** The chunk metadata apps/academorix/console/src/build/bundle-meta.plugin.ts writes after each build (repo-relative). */
export const CHUNK_META = "apps/academorix/console/node_modules/.cache/console-bundle/chunks.json";

/** `assets/x.js` (the bundle's name) and `x.js` (dist/assets) name the same file. */
const bare = (file) => file.replace(/^assets\//, "");

/** The chunks the entry reaches by static imports (the first-load graph), as dist/assets names. */
export function staticGraph(meta) {
  const seen = new Set();
  const stack = [meta.entry];
  while (stack.length) {
    const file = stack.pop();
    if (!file || seen.has(bare(file))) continue;
    seen.add(bare(file));
    stack.push(...(meta.chunks[file]?.imports ?? []));
  }
  return seen;
}

/**
 * The catalogue chunks by language, and which the total counts: the source language's and the
 * largest other language's (gzip of all its chunks together). `gzipOf(name)` is a chunk's gzip size.
 */
export function catalogAccount(meta, gzipOf) {
  const byLang = new Map();
  for (const [file, chunk] of Object.entries(meta.chunks)) {
    if (!chunk.catalog) continue;
    const group = byLang.get(chunk.catalog.lang) ?? {
      lang: chunk.catalog.lang,
      gzip: 0,
      files: [],
    };
    group.gzip += gzipOf(bare(file));
    group.files.push(bare(file));
    byLang.set(chunk.catalog.lang, group);
  }
  const groups = [...byLang.values()].sort(
    (a, b) => b.gzip - a.gzip || a.lang.localeCompare(b.lang),
  );
  const source = byLang.get(SOURCE_LANGUAGE) ?? null;
  const largest = groups.find((g) => g.lang !== SOURCE_LANGUAGE) ?? null;
  const left = groups.filter((g) => g !== source && g !== largest);
  return {
    groups,
    source,
    largest,
    leftOut: left,
    leftOutFiles: new Set(left.flatMap((g) => g.files)),
    leftOutGzip: left.reduce((s, g) => s + g.gzip, 0),
  };
}

/** The one catalogue chunk the first load carries: English's shell namespace. */
export const FIRST_LOAD_CATALOG = { lang: SOURCE_LANGUAGE, kinds: ["ns:shell"] };

const isFirstLoadCatalog = (catalog) =>
  catalog.lang === FIRST_LOAD_CATALOG.lang &&
  catalog.kinds.length === FIRST_LOAD_CATALOG.kinds.length &&
  catalog.kinds.every((k, i) => k === FIRST_LOAD_CATALOG.kinds[i]);

/**
 * Catalogue chunks in the wrong place: any catalogue in the first load but English's shell
 * namespace, or English's shell namespace NOT in the first load (index.html must preload it). Also
 * fails when the metadata names no catalogue at all (bundle-meta.plugin.ts no longer recognises them).
 */
export function catalogProblems(meta, initialNames) {
  const graph = staticGraph(meta);
  const problems = [];
  const catalogs = Object.entries(meta.chunks).filter(([, c]) => c.catalog);
  if (catalogs.length === 0)
    problems.push(
      "no language catalogue chunk found in the bundle metadata (build/bundle-meta.ts)",
    );
  for (const [file, { catalog }] of catalogs) {
    const name = bare(file);
    const first = initialNames.has(name) || graph.has(name);
    const label = `${name} (${catalog.lang} ${catalog.kinds.join("+")})`;
    if (isFirstLoadCatalog(catalog)) {
      if (!initialNames.has(name))
        problems.push(`${label} is not preloaded by index.html (English's first paint would wait)`);
    } else if (first) problems.push(`${label} is in the first load`);
  }
  return problems;
}

/**
 * ADR 0079 decision 6: no module of a product app that has its own build (Venue, three.js) in any console chunk.
 * The build records the module ids under the products' paths (apps/academorix/console/src/build/product-guards.ts,
 * `productModules`), by path and never by chunk name (`venue-map-*.js` is the console's MapLibre map and passes).
 * A record that is missing fails closed, like missing metadata: the check cannot say the bundle is clean.
 */
export function productProblems(meta) {
  if (!meta || !Array.isArray(meta.productModules))
    return [
      "the bundle metadata has no product module record (build/product-guards.ts): run the console build",
    ];
  return meta.productModules.map((id) => `a product app's module is in the console bundle: ${id}`);
}

/**
 * English's string namespaces by size (gzip): the shell (first load) and the largest route
 * namespace, for the report.
 */
export function namespaceSizes(meta, gzipOf) {
  const rows = Object.entries(meta.chunks)
    .filter(([, c]) => c.catalog?.lang === SOURCE_LANGUAGE)
    .flatMap(([file, c]) =>
      c.catalog.kinds.length === 1 && c.catalog.kinds[0].startsWith("ns:")
        ? [{ ns: c.catalog.kinds[0].slice(3), file: bare(file), gzip: gzipOf(bare(file)) }]
        : [],
    )
    .sort((a, b) => b.gzip - a.gzip || a.ns.localeCompare(b.ns));
  return {
    count: rows.length,
    shell: rows.find((r) => r.ns === "shell") ?? null,
    largestRoute: rows.find((r) => r.ns !== "shell") ?? null,
  };
}

/** Why `meta` cannot describe this dist/ (another build's, or none): null when it does. */
export function metaProblem(meta, files, initialNames) {
  if (!meta)
    return `no bundle metadata at ${CHUNK_META}: run the console build (vite.config.ts writes it)`;
  if (meta.version !== 1 || !meta.entry || !meta.chunks) return "unreadable bundle metadata";
  if (!initialNames.has(bare(meta.entry)))
    return `bundle metadata is from another build (entry ${bare(meta.entry)} is not in dist/index.html)`;
  const present = new Set(files);
  const missing = Object.keys(meta.chunks).filter((f) => !present.has(bare(f)));
  if (missing.length)
    return `bundle metadata names ${missing.length} chunk(s) dist/assets lacks (${bare(missing[0])})`;
  return null;
}

const root = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
);
const budgetFile = join(
  root,
  "packages",
  "academorix",
  "cli",
  "src",
  "config",
  "check",
  "console-bundle-budget.json",
);
const today = () => new Date().toISOString().slice(0, 10);
const save = (b) => writeFileSync(budgetFile, `${JSON.stringify(b, null, 2)}\n`);

function measure() {
  const assets = join(root, "apps", "academorix", "console", "dist", "assets");
  if (!existsSync(assets)) {
    console.error(`No build output at ${assets}. Run: pnpm --filter @academorix/console build`);
    process.exit(2);
  }
  const files = readdirSync(assets).filter((f) => /\.(js|css)$/.test(f));
  const html = readFileSync(join(assets, "..", "index.html"), "utf8");
  const initialNames = new Set(
    [...html.matchAll(/(?:src|href)="\/assets\/([^"]+\.(?:js|css))"/g)].map((m) => m[1]),
  );
  const m = { files: files.length, initialNames, totalRaw: 0, totalGzip: 0, initialGzip: 0 };
  m.largest = { name: "", gzip: 0 };
  m.sizes = new Map();
  for (const name of files) {
    const buf = readFileSync(join(assets, name));
    const gz = gzipSync(buf, { level: 9 }).length;
    m.sizes.set(name, gz);
    m.totalRaw += buf.length;
    m.totalGzip += gz;
    if (initialNames.has(name)) m.initialGzip += gz;
    if (name.endsWith(".js") && gz > m.largest.gzip) m.largest = { name, gzip: gz };
  }
  m.routeSections = routeSectionProblems(assets, files, initialNames);
  const metaFile = join(root, CHUNK_META);
  let meta = null;
  try {
    meta = existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, "utf8")) : null;
  } catch {
    meta = { version: 0 };
  }
  m.metaProblem = metaProblem(meta, files, initialNames);
  // What the build recorded about its public build variables (bundle-meta.ts), for this build's metadata only.
  m.build = m.metaProblem ? undefined : meta.build;
  // Without metadata for this build nothing is left out: the total counts every language.
  m.catalogs = m.metaProblem ? null : catalogAccount(meta, (name) => m.sizes.get(name) ?? 0);
  m.catalogProblems = m.metaProblem ? [] : catalogProblems(meta, initialNames);
  m.productProblems = m.metaProblem ? [] : productProblems(meta);
  m.namespaces = m.metaProblem ? null : namespaceSizes(meta, (name) => m.sizes.get(name) ?? 0);
  m.countedGzip = m.totalGzip - (m.catalogs?.leftOutGzip ?? 0);
  return m;
}

/**
 * ACA-2021: the route sections hold on the real build, not only on synthetic graphs. A
 * `route-<section>` chunk never loads first, and never statically imports another section's chunk
 * (a dynamic `import()` is fine: that is a route opening).
 */
export function routeSectionProblems(assets, files, initialNames) {
  const section = (f) => f.replace(/-[\w-]{8}\.js$/, "");
  const problems = [];
  for (const f of initialNames)
    if (f.startsWith("route-")) problems.push(`${f} is in the first load`);
  for (const f of files.filter((n) => /^route-.*\.js$/.test(n))) {
    const code = readFileSync(join(assets, f), "utf8");
    for (const [, dep] of code.matchAll(/(?:from|import)\s*"\.\/(route-[^"]+\.js)"/g))
      if (section(dep) !== section(f)) problems.push(`${f} imports ${dep}`);
  }
  return problems;
}

function main() {
  const kib = (n) => `${(n / 1024).toFixed(1)} KiB`;
  const STORED = JSON.parse(readFileSync(budgetFile, "utf8"));
  const BUDGET = effective(STORED, today());

  if (process.argv.includes("--ratchet")) {
    const pkg = JSON.parse(
      readFileSync(join(root, "apps", "academorix", "console", "package.json"), "utf8"),
    );
    const next = ratchet(STORED, pkg.version, today());
    if (next === STORED) console.log(`console ${pkg.version}: budget unchanged.`);
    else {
      save(next);
      console.log(
        `console ${pkg.version}: initial budget ${kib(STORED.initialGzip)} -> ${kib(next.initialGzip)}`,
      );
    }
    return 0;
  }

  const m = measure();
  console.log(`console bundle: ${m.files} files (${m.initialNames.size} in the first load)`);
  console.log(`  initial    gzip ${kib(m.initialGzip)}  (budget ${kib(BUDGET.initialGzip)})`);
  console.log(
    `  total      gzip ${kib(m.countedGzip)}  (budget ${kib(BUDGET.totalGzip)}; every file: raw ${kib(m.totalRaw)}, gzip ${kib(m.totalGzip)})`,
  );
  if (m.catalogs) {
    const c = m.catalogs;
    const one = (g) => (g ? `${g.lang} ${kib(g.gzip)} in ${g.files.length} files` : "none");
    console.log(
      `  languages  ${c.groups.length}: counted ${one(c.source)} + largest other ${one(c.largest)}; ` +
        `${c.leftOut.length} left out (${kib(c.leftOutGzip)}: ${c.leftOut.map((g) => g.lang).join(", ")})`,
    );
  } else console.log(`  languages  every catalogue counted: ${m.metaProblem}`);
  if (m.namespaces?.count) {
    const n = m.namespaces;
    const row = (r) => (r ? `${r.ns} ${kib(r.gzip)} (${r.file})` : "none");
    console.log(
      `  strings    en: ${n.count} namespaces; shell ${row(n.shell)}; largest route namespace ${row(n.largestRoute)}`,
    );
  }
  console.log(
    `  largest    ${m.largest.name}  gzip ${kib(m.largest.gzip)}  (budget ${kib(BUDGET.largestChunkGzip)})`,
  );
  const deployEnv = readDeployEnv();
  const deploy = deployLike(m.build, deployEnv);
  console.log(
    `  deploy-like ${deploy.recorded && deploy.missing.length === 0 ? "yes" : "no"} (${deploy.present}/${deploy.keys} public keys` +
      `${deploy.appEnv ? `, VITE_APP_ENV=${deploy.appEnv}` : ""}${deploy.missing.length ? `; unset: ${deploy.missing.join(", ")}` : ""})`,
  );
  const top = [...m.sizes].sort((a, b) => b[1] - a[1]).slice(0, 12);
  console.log("  biggest files (I = first load, - = translation left out of the total):");
  for (const [name, gz] of top) {
    const flag = m.initialNames.has(name) ? "I" : m.catalogs?.leftOutFiles.has(name) ? "-" : " ";
    console.log(`    ${kib(gz).padStart(11)} ${flag} ${name}`);
  }

  if (process.argv.includes("--report")) return 0;
  if (process.argv.includes("--lock")) {
    if (m.initialNames.size === 0) {
      console.error("found no entry assets in dist/index.html");
      return 1;
    }
    const next = lock(STORED, m.initialGzip, today());
    if (next !== STORED) save(next);
    console.log(`initial budget: ${kib(next.initialGzip)}`);
    return 0;
  }

  const failures = [];
  const keyless = keylessProblem(deploy, deployEnv);
  if (keyless) failures.push(keyless);
  if (m.initialNames.size === 0) failures.push("found no entry assets in dist/index.html");
  for (const p of m.routeSections) failures.push(`route sections: ${p}`);
  if (m.metaProblem) failures.push(`language catalogues: ${m.metaProblem}`);
  for (const p of m.catalogProblems) failures.push(`language catalogues: ${p}`);
  for (const p of m.productProblems) failures.push(`product apps: ${p}`);
  if (m.initialGzip > BUDGET.initialGzip)
    failures.push(`initial load gzip ${kib(m.initialGzip)} > ${kib(BUDGET.initialGzip)}`);
  if (m.countedGzip > BUDGET.totalGzip)
    failures.push(`total gzip ${kib(m.countedGzip)} > ${kib(BUDGET.totalGzip)}`);
  if (m.largest.gzip > BUDGET.largestChunkGzip)
    failures.push(
      `largest chunk ${m.largest.name} ${kib(m.largest.gzip)} > ${kib(BUDGET.largestChunkGzip)}`,
    );
  if (failures.length) {
    console.error(`Over budget:\n  - ${failures.join("\n  - ")}`);
    return 1;
  }
  console.log(
    "Within budget; route sections hold (none loads first, none imports another); only English's shell strings load first; no product app's code (Venue, three.js) is in the console bundle.",
  );
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exit(main());
