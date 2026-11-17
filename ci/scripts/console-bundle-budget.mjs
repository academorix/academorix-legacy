#!/usr/bin/env node
// Console bundle-size budget. Run after `pnpm --filter @academorix/console build`.
//
//   node ci/scripts/console-bundle-budget.mjs            check against the budget (exit 1 if over)
//   node ci/scripts/console-bundle-budget.mjs --report   print sizes only
//   node ci/scripts/console-bundle-budget.mjs --lock     set the initial budget to the measured size
//   node ci/scripts/console-bundle-budget.mjs --ratchet  after a console version bump: initial budget -5%
//
// Measures gzip size of the emitted JS and CSS in apps/console/dist/assets (source maps,
// the service worker and workbox runtime excluded). Three numbers:
//   - initial: what the first page load downloads, i.e. the entry script, its modulepreloads
//     and the stylesheets that dist/index.html references. This is the budget users feel.
//   - total: every JS + CSS asset, including route chunks that load on demand. A growth
//     tripwire only: route-level lazy() cannot lower it, so it does not ratchet.
//   - largest: the single biggest JS chunk.
//   - venue3d: the gzip size of the JS chunks that hold three.js (any chunk whose text contains
//     `WebGLRenderer`), the lazy 3D of the Venue pages (ADR 0058, G12). It has its own limit
//     (`venue3dGzip`) and a hard rule beside it: no file of the first load (the entry, its
//     modulepreloads) may hold three.js, so the console's first page never pays for 3D.
// The numbers live in console-bundle-budget.json (with their history). Owner decision 2026-10-18
// (row 3.8): the initial budget is locked at the current size and goes down 5% per console release.
// `pnpm version-packages` runs --ratchet, so the "Version Packages" PR carries the new, lower
// budget and its `build` check enforces it. Raise a number only in a reviewed change that says why.
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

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
  if (!t || date <= t.until) return budget;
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

/** The marker of three.js in a built chunk: its error and log strings name the renderer even when minified. */
export const THREE_MARKER = "WebGLRenderer";
/** The lazy 3D panes of the Venue pages: Vite names a chunk after its file. */
export const PANE_CHUNK = /^(venue-3d-pane|live-3d-pane|wall-3d-pane)-.+\.js$/;

/**
 * The 3D guard over measured files: `{ name, gzip, initial, three }` each. The first-load files that hold
 * three.js (must be none) and the gzip size of every JS chunk that holds it (the `venue3d` number).
 */
export function venue3d(files) {
  const withThree = files.filter((f) => f.three && f.name.endsWith(".js"));
  return {
    entryLeaks: withThree.filter((f) => f.initial).map((f) => f.name),
    names: withThree.map((f) => f.name),
    gzip: withThree.reduce((n, f) => n + f.gzip, 0),
    // the lazy 3D panes by their chunk names: when they exist but no chunk holds three.js, the marker no longer
    // finds it and the guard above would pass silently
    panes: files.filter((f) => PANE_CHUNK.test(f.name)).map((f) => f.name),
  };
}

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const budgetFile = join(root, "ci", "scripts", "console-bundle-budget.json");
const today = () => new Date().toISOString().slice(0, 10);
const save = (b) => writeFileSync(budgetFile, `${JSON.stringify(b, null, 2)}\n`);

function measure() {
  const assets = join(root, "apps", "console", "dist", "assets");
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
  const measured = [];
  for (const name of files) {
    const buf = readFileSync(join(assets, name));
    const gz = gzipSync(buf, { level: 9 }).length;
    measured.push({
      name,
      gzip: gz,
      initial: initialNames.has(name),
      three: name.endsWith(".js") && buf.includes(THREE_MARKER),
    });
    m.totalRaw += buf.length;
    m.totalGzip += gz;
    if (initialNames.has(name)) m.initialGzip += gz;
    if (name.endsWith(".js") && gz > m.largest.gzip) m.largest = { name, gzip: gz };
  }
  m.venue3d = venue3d(measured);
  return m;
}

function main() {
  const kib = (n) => `${(n / 1024).toFixed(1)} KiB`;
  const STORED = JSON.parse(readFileSync(budgetFile, "utf8"));
  const BUDGET = effective(STORED, today());

  if (process.argv.includes("--ratchet")) {
    const pkg = JSON.parse(readFileSync(join(root, "apps", "console", "package.json"), "utf8"));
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
    `  total      raw ${kib(m.totalRaw)}  gzip ${kib(m.totalGzip)}  (budget ${kib(BUDGET.totalGzip)})`,
  );
  console.log(
    `  largest    ${m.largest.name}  gzip ${kib(m.largest.gzip)}  (budget ${kib(BUDGET.largestChunkGzip)})`,
  );

  const three = m.venue3d;
  const budget3d = BUDGET.venue3dGzip;
  console.log(
    `  venue3d    ${three.names.length} chunk(s) hold three.js  gzip ${kib(three.gzip)}  (budget ${budget3d === undefined ? "none" : kib(budget3d)})`,
  );
  if (three.names.length) console.log(`             ${three.names.join(", ")}`);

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
  if (m.initialNames.size === 0) failures.push("found no entry assets in dist/index.html");
  if (m.initialGzip > BUDGET.initialGzip)
    failures.push(`initial load gzip ${kib(m.initialGzip)} > ${kib(BUDGET.initialGzip)}`);
  if (m.totalGzip > BUDGET.totalGzip)
    failures.push(`total gzip ${kib(m.totalGzip)} > ${kib(BUDGET.totalGzip)}`);
  if (m.largest.gzip > BUDGET.largestChunkGzip)
    failures.push(
      `largest chunk ${m.largest.name} ${kib(m.largest.gzip)} > ${kib(BUDGET.largestChunkGzip)}`,
    );
  if (three.entryLeaks.length)
    failures.push(
      `three.js is in the first load (${three.entryLeaks.join(", ")}): the 3D must stay in its lazy chunk (ADR 0058, G12)`,
    );
  if (three.panes.length && !three.names.length)
    failures.push(
      `the 3D pane chunks exist (${three.panes.join(", ")}) but none holds three.js: the marker "${THREE_MARKER}" may no longer find it`,
    );
  if (budget3d !== undefined && three.gzip > budget3d)
    failures.push(`venue3d gzip ${kib(three.gzip)} > ${kib(budget3d)}`);
  if (failures.length) {
    console.error(`Over budget:\n  - ${failures.join("\n  - ")}`);
    return 1;
  }
  console.log("Within budget.");
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exit(main());
