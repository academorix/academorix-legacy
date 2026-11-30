// Smoke-run a built OpenNext Worker under local workerd (`wrangler dev`), before a deploy.
//
// Why: a Worker bundle can build cleanly and still answer 500 on every page (Next 16.4.1 with
// OpenNext 1.20.11: "Unexpected loadManifest(/.next/server/preview-props.json) call!"). Only
// running the bundle shows it. This starts the app's built Worker locally, fetches a few paths
// and fails when one does not answer as expected. No network, no Cloudflare account, nothing
// deployed; it stops only the processes it started.
//
// Each app has a small `scripts/worker-smoke.mjs` that calls `runWorkerSmoke` with its checks
// (`pnpm --filter <app> smoke:cf`, after `build:cf`). packages/academorix/cli/src/core/scripts/deploy/deploy-frontends.sh runs it
// between the build and the deploy; SKIP_WORKER_SMOKE=1 skips it there.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";

/** A free local port. */
function freePort() {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {object} o
 * @param {string} o.appDir       the app folder (holds wrangler.jsonc and `.open-next/`)
 * @param {string} [o.upstream]   the Host the Worker sees (`wrangler dev --local-upstream`)
 * @param {Record<string,string>} [o.vars]  runtime vars to override (`--var`)
 * @param {boolean} [o.populateCache]  fill the local page cache first (`opennextjs-cloudflare populateCache local`):
 *        an app whose OpenNext config uses a KV page cache or a D1 tag cache needs it, as the real deploy
 *        and OpenNext's own preview do; without it every page answers 500 ("no such table: revalidations")
 * @param {(port: number) => Promise<{ vars?: Record<string,string>, close: () => void }>} [o.before]
 *        start a local stand-in (a fake API) before the Worker; its `vars` are added
 * @param {{ path: string, headers?: Record<string,string>, expect: (res: { status: number, headers: Headers, body: string }) => string | null }[]} o.checks
 *        `expect` returns a problem, or null when the answer is right
 * @returns {Promise<string[]>} problems (empty = the Worker serves)
 */
export async function runWorkerSmoke(o) {
  if (!existsSync(join(o.appDir, ".open-next", "worker.js")))
    return [`${o.appDir}/.open-next/worker.js is missing: run build:cf first`];
  if (o.populateCache) {
    const r = spawnSync("pnpm", ["exec", "opennextjs-cloudflare", "populateCache", "local"], {
      cwd: o.appDir,
      env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" },
      encoding: "utf8",
    });
    if (r.status !== 0)
      return [
        `populateCache local failed (exit ${r.status}):\n${`${r.stdout ?? ""}${r.stderr ?? ""}`.slice(-1500)}`,
      ];
  }
  const port = await freePort();
  const side = o.before ? await o.before(port) : null;
  const vars = { ...o.vars, ...side?.vars };
  const args = [
    "exec",
    "wrangler",
    "dev",
    "--env=",
    "--port",
    String(port),
    "--ip",
    "127.0.0.1",
    "--show-interactive-dev-session=false",
    ...(o.upstream ? ["--local-upstream", o.upstream] : []),
    ...Object.entries(vars).flatMap(([k, v]) => ["--var", `${k}:${v}`]),
  ];
  let log = "";
  const child = spawn("pnpm", args, {
    cwd: o.appDir,
    env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true, // its own process group, so the workerd child stops with it
  });
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  const stop = () => {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      /* already gone */
    }
    side?.close();
  };
  const problems = [];
  try {
    // Ready when the port answers anything.
    const deadline = Date.now() + 90_000;
    for (;;) {
      if (child.exitCode !== null) return [`wrangler dev exited early:\n${log.slice(-1500)}`];
      try {
        await fetch(`http://127.0.0.1:${port}/__smoke_ready`, {
          signal: AbortSignal.timeout(3000),
        });
        break;
      } catch {
        if (Date.now() > deadline) return [`wrangler dev did not start:\n${log.slice(-1500)}`];
        await sleep(500);
      }
    }
    for (const c of o.checks) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}${c.path}`, {
          headers: c.headers,
          redirect: "manual",
          signal: AbortSignal.timeout(60_000),
        });
        const problem = c.expect({
          status: res.status,
          headers: res.headers,
          body: await res.text(),
        });
        if (problem) problems.push(`${c.path}: ${problem}`);
      } catch (e) {
        problems.push(`${c.path}: request failed (${e instanceof Error ? e.message : e})`);
      }
    }
    if (problems.length) {
      const errors = log
        .split("\n")
        .filter((l) => /Error:/.test(l))
        .slice(0, 5);
      if (errors.length) problems.push(`Worker log:\n    ${errors.join("\n    ")}`);
    }
  } finally {
    stop();
  }
  return problems;
}

/** Run, print, and set the exit code (for the per-app scripts). */
export async function smokeMain(name, options) {
  if (process.env.SKIP_WORKER_SMOKE === "1") {
    console.log(`${name}: Worker smoke run skipped (SKIP_WORKER_SMOKE=1)`);
    return;
  }
  const problems = await runWorkerSmoke(options);
  if (problems.length) {
    console.error(
      `${name}: the built Worker does not serve under workerd:\n  ${problems.join("\n  ")}`,
    );
    process.exit(1);
  }
  console.log(
    `${name}: the built Worker serves ${options.checks.length} checked paths under workerd`,
  );
  process.exit(0);
}

/** `expect` helper: a status, and optionally text the body must contain. */
export const answers =
  (status, ...contains) =>
  (res) => {
    if (res.status !== status) return `answered ${res.status}, expected ${status}`;
    for (const text of contains)
      if (!res.body.includes(text))
        return `the ${status} answer does not contain ${JSON.stringify(text)}`;
    return null;
  };
