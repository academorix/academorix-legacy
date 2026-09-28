#!/usr/bin/env node
// Console bundle-size budget. Run after `pnpm --filter @academorix/console build`.
//
//   node ci/scripts/console-bundle-budget.mjs            check against the budget (exit 1 if over)
//   node ci/scripts/console-bundle-budget.mjs --report   print sizes only
//
// Measures gzip size of the emitted JS and CSS in apps/console/dist/assets (source maps,
// the service worker and workbox runtime excluded). Budgets were set on 2026-09-28 at the
// measured size + 10%. Raise them only in a reviewed change that says why; the fix for an
// over-budget build is usually a route-level lazy import, not a bigger number.
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const BUDGET = {
  // total gzip bytes of every JS + CSS asset
  totalGzip: 1_546_113, // measured 1_405_557 (1372.6 KiB) + 10%
  // gzip bytes of the single largest JS chunk
  largestChunkGzip: 451_351, // measured 410_319 (400.7 KiB, ui-kit chunk) + 10%
};

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const assets = join(root, "apps", "console", "dist", "assets");
if (!existsSync(assets)) {
  console.error(`No build output at ${assets}. Run: pnpm --filter @academorix/console build`);
  process.exit(2);
}

const files = readdirSync(assets).filter((f) => /\.(js|css)$/.test(f));
let totalRaw = 0;
let totalGzip = 0;
let largest = { name: "", gzip: 0 };
for (const name of files) {
  const buf = readFileSync(join(assets, name));
  const gz = gzipSync(buf, { level: 9 }).length;
  totalRaw += buf.length;
  totalGzip += gz;
  if (name.endsWith(".js") && gz > largest.gzip) largest = { name, gzip: gz };
}

const kib = (n) => `${(n / 1024).toFixed(1)} KiB`;
console.log(`console bundle: ${files.length} files`);
console.log(
  `  total      raw ${kib(totalRaw)}  gzip ${kib(totalGzip)}  (budget ${kib(BUDGET.totalGzip)})`,
);
console.log(
  `  largest    ${largest.name}  gzip ${kib(largest.gzip)}  (budget ${kib(BUDGET.largestChunkGzip)})`,
);

if (process.argv.includes("--report")) process.exit(0);

const failures = [];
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
