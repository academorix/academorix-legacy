#!/usr/bin/env node
// Console bundle-size budget. Run after `pnpm --filter @academorix/console build`.
//
//   node ci/scripts/console-bundle-budget.mjs            check against the budget (exit 1 if over)
//   node ci/scripts/console-bundle-budget.mjs --report   print sizes only
//
// Measures gzip size of the emitted JS and CSS in apps/console/dist/assets (source maps,
// the service worker and workbox runtime excluded). Three numbers:
//   - initial: what the first page load downloads, i.e. the entry script, its modulepreloads
//     and the stylesheets that dist/index.html references. This is the budget users feel.
//   - total: every JS + CSS asset, including route chunks that load on demand. A growth
//     tripwire only: route-level lazy() cannot lower it.
//   - largest: the single biggest JS chunk.
// Owner decision, 2026-09-29: budget the initial load (measured 980.6 KiB + 10%), keep a
// total ceiling of 2300 KiB and the largest-chunk budget from 2026-09-28. Raise a number only
// in a reviewed change that says why.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const BUDGET = {
  // gzip bytes downloaded by the first page load
  initialGzip: 1_373_184, // 1342 KiB: measured 1248.4 KiB (Oct 10) + 10%
  // total gzip bytes of every JS + CSS asset (tripwire)
  // 3129 KiB: measured 2844.1 KiB (Oct 10, after #9 translated the console: the ar / ru catalogs
  // grew ~2x; they now load on demand, outside the initial load) + 10%
  // 3455 KiB: measured 3141.0 KiB (Oct 12, after wave B's console screens — lazy route chunks
  // only; initial and largest stayed under budget) + 10%
  totalGzip: 3_537_920,
  // gzip bytes of the single largest JS chunk
  largestChunkGzip: 708_083, // measured 643_693 KiB (Oct 10, index chunk) + 10%
};

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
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
let totalRaw = 0;
let totalGzip = 0;
let initialGzip = 0;
let largest = { name: "", gzip: 0 };
for (const name of files) {
  const buf = readFileSync(join(assets, name));
  const gz = gzipSync(buf, { level: 9 }).length;
  totalRaw += buf.length;
  totalGzip += gz;
  if (initialNames.has(name)) initialGzip += gz;
  if (name.endsWith(".js") && gz > largest.gzip) largest = { name, gzip: gz };
}

const kib = (n) => `${(n / 1024).toFixed(1)} KiB`;
console.log(`console bundle: ${files.length} files (${initialNames.size} in the first load)`);
console.log(`  initial    gzip ${kib(initialGzip)}  (budget ${kib(BUDGET.initialGzip)})`);
console.log(
  `  total      raw ${kib(totalRaw)}  gzip ${kib(totalGzip)}  (budget ${kib(BUDGET.totalGzip)})`,
);
console.log(
  `  largest    ${largest.name}  gzip ${kib(largest.gzip)}  (budget ${kib(BUDGET.largestChunkGzip)})`,
);

if (process.argv.includes("--report")) process.exit(0);

const failures = [];
if (initialNames.size === 0) failures.push("found no entry assets in dist/index.html");
if (initialGzip > BUDGET.initialGzip)
  failures.push(`initial load gzip ${kib(initialGzip)} > ${kib(BUDGET.initialGzip)}`);
if (totalGzip > BUDGET.totalGzip)
  failures.push(`total gzip ${kib(totalGzip)} > ${kib(BUDGET.totalGzip)}`);
if (largest.gzip > BUDGET.largestChunkGzip)
  failures.push(
    `largest chunk ${largest.name} ${kib(largest.gzip)} > ${kib(BUDGET.largestChunkGzip)}`,
  );
if (failures.length) {
  console.error(`Over budget:\n  - ${failures.join("\n  - ")}`);
  process.exit(1);
}
console.log("Within budget.");
