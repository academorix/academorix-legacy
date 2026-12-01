#!/usr/bin/env node
// Fails a frontends deploy BEFORE upload when a Worker is over its size budget (ACA-2031), or when
// the source maps the upload would carry are over theirs.
//
// Cloudflare refuses a Worker over 64 MiB uncompressed (error 10027), on every plan; there is no
// compressed limit ("Only the uncompressed bundle size counts", developers.cloudflare.com/workers/
// platform/limits, read 22 Nov 2026). The landing reached 84 MiB on 22 Nov because two dictionaries
// were bundled into every route; this check keeps a margin under the limit so growth fails CI, not
// the upload. The gzip size is printed for reference only.
//
// Source maps have their own limit: Cloudflare refuses an upload whose encoded source maps exceed
// 60 MiB (error 10021, "total sourcemap size is too large"). wrangler 4 uploads them by default
// (`upload_source_maps` unset = upload); the landing's map reached 61.6 MiB at train/staging-now-4
// (27 Nov) while its Worker was 48.4 MiB, so the Worker budget alone did not catch it. The landing
// now sets `upload_source_maps: false`; this guard catches any Worker whose maps would be uploaded
// and are near the limit.
//
// It measures what Cloudflare measures: `wrangler deploy --dry-run` bundles the Worker exactly as a
// deploy would and prints "Total Upload: <n> KiB / gzip: <m> KiB". No upload, no token needed. The
// same dry run writes the bundle's source map(s) into --outdir only when the config uploads them, so
// the *.map files there are what the upload would carry (their file size is a slight over-estimate of
// the encoded size Cloudflare counts: wrangler rewrites the `sources` paths before sending).
//
// Usage (from the repo root, after the app's build):
//   node packages/academorix/cli/bin/academorix.mjs deploy check-worker-size <app-dir> [--env <wrangler-env>]
// Budgets (KiB), overridable per run:
//   WORKER_MAX_KIB            default 51200 = 50 MiB (14 MiB under the 64 MiB limit)
//   WORKER_MAX_SOURCEMAP_KIB  default 56320 = 55 MiB (5 MiB under the 60 MiB source-map limit)
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const DEFAULT_MAX_KIB = 51200;
export const DEFAULT_MAX_SOURCEMAP_KIB = 56320;

/** "Total Upload: 86704.52 KiB / gzip: 16569.92 KiB" -> { raw, gzip } in KiB, or null. */
export function parseTotal(text) {
  const m = /Total Upload:\s*([\d.]+)\s*KiB\s*\/\s*gzip:\s*([\d.]+)\s*KiB/.exec(text);
  return m ? { raw: Number(m[1]), gzip: Number(m[2]) } : null;
}

/** A positive KiB budget from an env value (default when unset), or null when it is not one. */
export function budgetKiB(value, fallback) {
  const n = Number(value ?? fallback);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Total size in KiB of every *.map file under `dir` (recursive): the maps a dry run wrote. */
export function sourceMapKiB(dir) {
  let bytes = 0;
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".map")) {
      bytes += statSync(join(entry.parentPath ?? entry.path, entry.name)).size;
    }
  }
  return bytes / 1024;
}

/**
 * The verdict on one dry run: { ok, lines }. Each line is one budget's result ({ ok, text });
 * `ok` is false when the Worker or the source maps it would upload are over budget.
 */
export function verdict({ appDir, total, mapKiB, maxKiB, maxMapKiB }) {
  const mib = (k) => (k / 1024).toFixed(1);
  const workerOver = total.raw > maxKiB;
  const mapsOver = mapKiB > maxMapKiB;
  const worker = `${appDir}: ${mib(total.raw)} MiB uncompressed (budget ${mib(maxKiB)}, Cloudflare limit 64.0), ${mib(total.gzip)} MiB gzip (reference only)`;
  const maps =
    mapKiB > 0
      ? `${appDir}: ${mib(mapKiB)} MiB of source maps would be uploaded (budget ${mib(maxMapKiB)}, Cloudflare limit 60.0)`
      : `${appDir}: no source maps uploaded`;
  return {
    ok: !workerOver && !mapsOver,
    lines: [
      {
        ok: !workerOver,
        text: workerOver
          ? `check-worker-size: OVER BUDGET — ${worker}`
          : `check-worker-size: ok — ${worker}`,
      },
      {
        ok: !mapsOver,
        text: mapsOver
          ? `check-worker-size: SOURCE MAPS OVER BUDGET — ${maps}; set "upload_source_maps": false in its wrangler.jsonc or shrink the bundle`
          : `check-worker-size: ok — ${maps}`,
      },
    ],
  };
}

function main(argv) {
  const [appDir, ...rest] = argv;
  if (!appDir) {
    console.error("usage: check-worker-size.mjs <app-dir> [--env <wrangler-env>]");
    return 2;
  }
  const maxKiB = budgetKiB(process.env.WORKER_MAX_KIB, DEFAULT_MAX_KIB);
  const maxMapKiB = budgetKiB(process.env.WORKER_MAX_SOURCEMAP_KIB, DEFAULT_MAX_SOURCEMAP_KIB);
  for (const [name, value] of [
    ["WORKER_MAX_KIB", maxKiB],
    ["WORKER_MAX_SOURCEMAP_KIB", maxMapKiB],
  ]) {
    if (value === null) {
      console.error(
        `check-worker-size: ${name} must be a positive number of KiB, got "${process.env[name]}"`,
      );
      return 2;
    }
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
      console.error(
        `check-worker-size: wrangler dry run failed for ${appDir}\n${text.slice(-2000)}`,
      );
      return 1;
    }
    const result = verdict({ appDir, total, mapKiB: sourceMapKiB(out), maxKiB, maxMapKiB });
    for (const line of result.lines) (line.ok ? console.log : console.error)(line.text);
    return result.ok ? 0 : 1;
  } finally {
    // Always remove the dry-run bundle (tens of MB), on failure too.
    rmSync(out, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2));
}
