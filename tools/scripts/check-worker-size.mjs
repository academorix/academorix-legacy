#!/usr/bin/env node
// Fails a frontends deploy BEFORE upload when a Worker is over its size budget (ACA-2031).
//
// Cloudflare refuses a Worker over 64 MiB uncompressed (error 10027), on every plan; there is no
// compressed limit ("Only the uncompressed bundle size counts", developers.cloudflare.com/workers/
// platform/limits, read 22 Nov 2026). The landing reached 84 MiB on 22 Nov because two dictionaries
// were bundled into every route; this check keeps a margin under the limit so growth fails CI, not
// the upload. The gzip size is printed for reference only.
//
// It measures what Cloudflare measures: `wrangler deploy --dry-run` bundles the Worker exactly as a
// deploy would and prints "Total Upload: <n> KiB / gzip: <m> KiB". No upload, no token needed.
//
// Usage (from the repo root, after the app's build):
//   node tools/scripts/check-worker-size.mjs <app-dir> [--env <wrangler-env>]
// Budget (KiB), overridable per run: WORKER_MAX_KIB (default 51200 = 50 MiB, 14 MiB under the limit).
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const [appDir, ...rest] = process.argv.slice(2);
if (!appDir) {
  console.error("usage: check-worker-size.mjs <app-dir> [--env <wrangler-env>]");
  process.exit(2);
}
const maxKiB = Number(process.env.WORKER_MAX_KIB ?? 51200);
if (!Number.isFinite(maxKiB) || maxKiB <= 0) {
  console.error(
    `check-worker-size: WORKER_MAX_KIB must be a positive number of KiB, got "${process.env.WORKER_MAX_KIB}"`,
  );
  process.exit(2);
}

/** "Total Upload: 86704.52 KiB / gzip: 16569.92 KiB" -> { raw, gzip } in KiB, or null. */
function parseTotal(text) {
  const m = /Total Upload:\s*([\d.]+)\s*KiB\s*\/\s*gzip:\s*([\d.]+)\s*KiB/.exec(text);
  return m ? { raw: Number(m[1]), gzip: Number(m[2]) } : null;
}

const out = mkdtempSync(join(tmpdir(), "worker-size-"));
try {
  const r = spawnSync(
    "pnpm",
    ["exec", "wrangler", "deploy", "--dry-run", "--outdir", out, ...rest],
    {
      cwd: resolve(appDir),
      encoding: "utf8",
      env: { ...process.env, CLOUDFLARE_API_TOKEN: "" }, // a dry run needs none; never send one
    },
  );
  const text = `${r.stdout ?? ""}\n${r.stderr ?? ""}`;
  const total = parseTotal(text);
  if (r.status !== 0 || !total) {
    console.error(`check-worker-size: wrangler dry run failed for ${appDir}\n${text.slice(-2000)}`);
    process.exitCode = 1;
  } else {
    report(total);
  }
} finally {
  // Always remove the dry-run bundle (tens of MB), on failure too.
  rmSync(out, { recursive: true, force: true });
}

function report(total) {
  const mib = (k) => (k / 1024).toFixed(1);
  const line = `${appDir}: ${mib(total.raw)} MiB uncompressed (budget ${mib(maxKiB)}, Cloudflare limit 64.0), ${mib(total.gzip)} MiB gzip (reference only)`;
  if (total.raw > maxKiB) {
    console.error(`check-worker-size: OVER BUDGET — ${line}`);
    process.exitCode = 1;
  } else {
    console.log(`check-worker-size: ok — ${line}`);
  }
}
