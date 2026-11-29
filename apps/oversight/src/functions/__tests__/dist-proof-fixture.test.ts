import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { build, defaultClientConditions } from "vite";

/*
 * The build check against a real production bundle (ACA-917): a fixture entry that imports the demo's device
 * proofs (`scripts/fixtures/leaks-demo-proof.ts`) is built by Vite under NODE_ENV=production, and
 * `check-no-fixtures.mjs --dist --mode production` must FAIL on the result, naming the demo proofs. The control
 * (`scripts/fixtures/clean-entry.ts`), built the same way, must pass, so the failure is the proofs and nothing
 * else of the harness.
 */

const app = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const check = join(app, "scripts/check-no-fixtures.mjs");
const work = mkdtempSync(join(tmpdir(), "oversight-dist-proof-"));

async function productionBundle(entry: string, outDir: string): Promise<void> {
  const before_ = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    await build({
      configFile: false,
      root: app,
      mode: "production",
      logLevel: "silent",
      publicDir: false,
      resolve: { conditions: ["academorix-source", ...defaultClientConditions] },
      build: {
        outDir,
        emptyOutDir: true,
        sourcemap: false,
        rollupOptions: { input: join(app, "scripts/fixtures", entry) },
      },
    });
  } finally {
    if (before_ === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = before_;
  }
  // What a production build writes beside its scripts, so the only thing the check can find is the bundle.
  writeFileSync(join(outDir, "build.json"), JSON.stringify({ mode: "production", id: "fixture" }));
  writeFileSync(
    join(outDir, "index.html"),
    "<!doctype html><html><head></head><body></body></html>",
  );
}

function runCheck(outDir: string) {
  const env = { ...process.env, NODE_ENV: "production", VITE_OVERSIGHT_MODE: "production" };
  for (const key of Object.keys(env))
    if (key.startsWith("VITE_OVERSIGHT_MOCK")) delete env[key as keyof typeof env];
  return spawnSync(
    process.execPath,
    [check, "--dist", "--mode", "production", "--dist-dir", outDir],
    { encoding: "utf8", env },
  );
}

describe("the build check on a production bundle", () => {
  const leaking = join(work, "leaking");
  const clean = join(work, "clean");

  before(async () => {
    await productionBundle("leaks-demo-proof.ts", leaking);
    await productionBundle("clean-entry.ts", clean);
  });
  after(() => rmSync(work, { recursive: true, force: true }));

  it("fails a production build that imports a demo proof, and names it", () => {
    const run = runCheck(leaking);
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.match(run.stderr, /the production build holds the demo/);
    assert.match(run.stderr, /holds "demo-(assertion|proof):"/);
  });

  it("passes the same build without the import (the control)", () => {
    const run = runCheck(clean);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stdout, /dist ok \(production/);
  });
});
