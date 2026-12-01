#!/usr/bin/env node
/*
 * `pnpm academorix ci local` — the checks of .github/workflows/*.yml, run natively on this machine, in order,
 * with PASS / FAIL / SKIP per step and a summary. Runbook: apps/academorix/help/src/internal/runbooks/staging.md → "Local CI".
 *
 *   pnpm academorix ci local                       every step
 *   pnpm academorix ci local --fast                no builds, no e2e, no backend suite
 *   pnpm academorix ci local --only lint,unit      just these (repeatable, comma-separated)
 *   pnpm academorix ci local --skip backend        everything but these
 *   pnpm academorix ci local --bail                stop at the first failure
 *   pnpm academorix ci local --list                print the steps
 *
 * Needs no secret. It assumes `pnpm install` already ran here (the paid packages' postinstall needs
 * HEROUI_AUTH_TOKEN / UNIWIND_AUTH_TOKEN only at install time). The console e2e signs in with a
 * throwaway demo password generated for the run (the local seed is loaded with it); it is never
 * printed or written anywhere.
 *
 * Fixed ports the suites use (checked up front; the step fails with the port named if taken):
 * :4000 local Encore API (the console's development default), :4100 landing (`next start`),
 * :4200 console (`vite preview`). The dev servers' :3100 / :3200 are never touched.
 *
 * Google Fonts: the web builds run under `packages/academorix/cli/src/core/scripts/ci/google-fonts-mock.script.cjs --run` (stylesheets and
 * font files fetched once into .cache/ci-local, served from loopback), because this machine's route
 * to fonts.googleapis.com is flaky. CI_LOCAL_FONTS=live disables it. Real CI never uses it.
 */
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, openSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
);
const services = path.join(root, "services");
const consoleDir = path.join(root, "apps/academorix/console");
const web = path.join(root, "apps/academorix/landing");
const cacheDir = path.join(root, ".cache/ci-local");
const LHCI = "@lhci/cli@0.14.0";

const color = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code, s) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
const bold = (s) => paint("1", s);
const green = (s) => paint("32", s);
const red = (s) => paint("31", s);
const yellow = (s) => paint("33", s);
const dim = (s) => paint("2", s);

// ── helpers ────────────────────────────────────────────────────────────────────────────────────

class StepFailure extends Error {}
class StepSkip extends Error {}

/** Runs a command with inherited output; throws StepFailure on a non-zero exit. */
function run(cmd, args, { cwd = root, env = {} } = {}) {
  const rel = path.relative(root, cwd) || ".";
  console.log(dim(`$ ${cmd} ${args.join(" ")}   (${rel})`));
  const r = spawnSync(cmd, args, { cwd, stdio: "inherit", env: { ...process.env, ...env } });
  if (r.error) throw new StepFailure(`${cmd}: ${r.error.message}`);
  if (r.status !== 0)
    throw new StepFailure(`${cmd} ${args.slice(0, 4).join(" ")} … exited ${r.status ?? r.signal}`);
}

function has(cmd) {
  return spawnSync("sh", ["-c", `command -v ${cmd}`], { stdio: "ignore" }).status === 0;
}

function dockerUp() {
  return (
    spawnSync("docker", ["info", "--format", "{{.ServerVersion}}"], { stdio: "ignore" }).status ===
    0
  );
}

function portFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once("error", () => resolve(false));
    srv.listen({ port, host: "0.0.0.0", exclusive: true }, () => srv.close(() => resolve(true)));
  });
}

async function requirePorts(ports, why) {
  for (const p of ports) {
    if (!(await portFree(p)))
      throw new StepFailure(
        `port ${p} is in use (${why}); stop whatever listens there (lsof -nP -iTCP:${p} -sTCP:LISTEN)`,
      );
  }
}

/** Background processes started by steps; killed (whole process group) when the step ends. */
const servers = [];
function startServer(name, cmd, args, { cwd, env = {} }) {
  mkdirSync(cacheDir, { recursive: true });
  const log = path.join(cacheDir, `${name}.log`);
  const fd = openSync(log, "w");
  console.log(dim(`$ ${cmd} ${args.join(" ")} &   (log: ${path.relative(root, log)})`));
  const child = spawn(cmd, args, {
    cwd,
    env: { ...process.env, ...env },
    stdio: ["ignore", fd, fd],
    detached: true,
  });
  servers.push(child);
  return { child, log };
}
function stopServers() {
  for (const child of servers.splice(0)) {
    if (child.exitCode !== null || child.signalCode !== null) continue;
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      /* already gone */
    }
  }
}

/** Files a step changes for the length of the step only (restored on exit and on Ctrl-C). */
const restores = [];
function restoreFiles() {
  for (const [file, content] of restores.splice(0)) writeFileSync(file, content);
}
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    stopServers();
    restoreFiles();
    process.exit(130);
  });
}
process.on("exit", () => {
  stopServers();
  restoreFiles();
});

async function waitFor(url, { timeoutMs, anyStatus = false, server }) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (server && server.child.exitCode !== null) break;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      // anyStatus: any answer from the app itself (a 502 / 503 is the gateway before the app is up).
      if (anyStatus ? res.status < 500 : res.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (server) console.log(dim(readFileSync(server.log, "utf8").split("\n").slice(-40).join("\n")));
  throw new StepFailure(`${url} did not answer within ${Math.round(timeoutMs / 1000)}s`);
}

/**
 * Runs a command that builds apps/academorix/landing with next/font/google served from the local cache
 * (packages/academorix/cli/src/core/scripts/ci/google-fonts-mock.script.cjs --run): this machine's route to fonts.googleapis.com is flaky,
 * and one failed stylesheet fails the build. CI_LOCAL_FONTS=live runs it against Google instead.
 */
function runWeb(cmd, args, opts) {
  if (process.env.CI_LOCAL_FONTS === "live" || process.env.NEXT_FONT_GOOGLE_MOCKED_RESPONSES)
    return run(cmd, args, opts);
  return run(
    "node",
    [
      "packages/academorix/cli/src/core/scripts/ci/google-fonts-mock.script.cjs",
      "--run",
      "--",
      cmd,
      ...args,
    ],
    opts,
  );
}

/**
 * The Landing's Lighthouse budgets are data in apps/academorix/landing/lighthouse.config.json (they lived in
 * the retired apps/academorix/landing/figentra.yaml, and before that in apps/academorix/landing/lighthouserc.json). The
 * workflows run no Lighthouse job today, so locally the same urls, runs, preset and budgets are
 * measured against `next start` on :4100. A budgeted category is an error under its score; an
 * unbudgeted one warns under 0.9. Writes .cache/ci-local/lighthouserc.json.
 */
function landingLighthouseConfig() {
  const {
    urls = ["/"],
    runs = 3,
    preset = "mobile",
    budgets: raw = {},
  } = JSON.parse(readFileSync(path.join(web, "lighthouse.config.json"), "utf8"));
  const budgets = Object.fromEntries(
    Object.entries(raw).map(([k, v]) => [k.replace(/_/g, "-"), Number(v) / 100]),
  );
  const assertions = Object.fromEntries(
    ["performance", "accessibility", "best-practices", "seo"].map((c) => [
      `categories:${c}`,
      c in budgets ? ["error", { minScore: budgets[c] }] : ["warn", { minScore: 0.9 }],
    ]),
  );
  const config = {
    ci: {
      collect: {
        startServerCommand: "pnpm exec next start -p 4100",
        startServerReadyPattern: "Ready",
        startServerReadyTimeout: 60000,
        url: urls.map((u) => new URL(u, "http://localhost:4100").href),
        numberOfRuns: Number(runs),
        // Lighthouse's default is the mobile profile; only another preset needs naming.
        ...(preset === "mobile" ? {} : { settings: { preset } }),
      },
      assert: { assertions },
    },
  };
  mkdirSync(cacheDir, { recursive: true });
  const file = path.join(cacheDir, "lighthouserc.json");
  writeFileSync(file, JSON.stringify(config, null, 2) + "\n");
  return file;
}

/**
 * backend.yml unlinks the app for `encore test` (a linked app fetches its secrets from Encore
 * Cloud; tests need none). Same here, for the step only.
 */
function unlinkEncoreApp() {
  const file = path.join(services, "encore.app");
  const original = readFileSync(file, "utf8");
  restores.push([file, original]);
  writeFileSync(file, original.replace(/"id":\s*"[^"]*"/, '"id": ""'));
}

/** `encore run` on :4000 with the demo world loaded; returns the demo password for the run. */
async function startLocalBackend() {
  if (!has("encore"))
    throw new StepFailure("the Encore CLI is required (https://encore.dev/docs/install)");
  if (!dockerUp())
    throw new StepFailure(
      "Docker is not running (encore run needs it; start OrbStack / Docker Desktop)",
    );
  await requirePorts([4000], "the console's development API origin is http://localhost:4000");
  const server = startServer("encore-run", "encore", ["run", "--port", "4000"], { cwd: services });
  await waitFor("http://localhost:4000/dev/demo-accounts", {
    timeoutMs: 600_000,
    anyStatus: true,
    server,
  });
  // Throwaway, per run, never printed: the seed sets it on every demo account, the e2e signs in with it.
  const demoPassword = randomBytes(18).toString("base64url");
  // POST /dev/seed (Elite + Ace, every persona) — what the console suite documents. The full
  // /dev/seed-world outlives the local gateway's request timeout (502) on a busy machine.
  console.log(dim("$ POST http://localhost:4000/dev/seed {demoPassword}"));
  // node:http, not fetch: undici gives up after 300 s without response headers, and the seed
  // can take longer on a busy machine.
  const status = await new Promise((resolve, reject) => {
    const req = http.request(
      "http://localhost:4000/dev/seed",
      { method: "POST", headers: { "content-type": "application/json" }, timeout: 900_000 },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode));
      },
    );
    req.on("timeout", () => req.destroy(new Error("POST /dev/seed timed out after 15 min")));
    req.on("error", reject);
    req.end(JSON.stringify({ demoPassword }));
  }).catch((e) => {
    throw new StepFailure(e.message);
  });
  if (status !== 200) throw new StepFailure(`POST /dev/seed answered ${status}`);
  return demoPassword;
}

// ── steps (the order of verify.yml, then backend.yml and the console checks) ─────────────────────

const steps = [
  {
    id: "format",
    title: "verify › Lint & Typecheck: pnpm academorix check format",
    async run() {
      run("pnpm", ["format:check"]);
    },
  },
  {
    id: "lint",
    title: "verify › Lint & Typecheck: pnpm lint",
    async run() {
      run("pnpm", ["lint"], { env: { CI: "1" } });
    },
  },
  {
    id: "typecheck",
    title: "verify › Lint & Typecheck: pnpm typecheck",
    async run() {
      if (!has("encore"))
        throw new StepFailure(
          "the Encore CLI is required (services typecheck runs `encore gen wrappers`)",
        );
      run("pnpm", ["typecheck"], { env: { CI: "1" } });
    },
  },
  {
    id: "unit",
    title: "verify › Unit Tests: turbo run test --filter=!@academorix/backend",
    async run() {
      run("pnpm", ["exec", "turbo", "run", "test", "--filter=!@academorix/backend"], {
        env: { CI: "1" },
      });
    },
  },
  {
    id: "backend",
    heavy: true,
    title: "backend › encore test (all services, app unlinked, SEED_COVERAGE=1)",
    async run() {
      if (!has("encore"))
        throw new StepFailure("the Encore CLI is required (https://encore.dev/docs/install)");
      if (!dockerUp()) throw new StepFailure("Docker is not running (encore test needs it)");
      unlinkEncoreApp();
      try {
        // CI_LOCAL_ENCORE_TEST="dir/file.test.ts …" reruns just those (a flaky-or-real check).
        const only = (process.env.CI_LOCAL_ENCORE_TEST ?? "").split(/\s+/).filter(Boolean);
        if (only.length) {
          run("encore", ["test", ...only], { cwd: services, env: { CI: "1", SEED_COVERAGE: "1" } });
          return;
        }
        // As backend.yml: the suite, then the seed-coverage suite alone (it resets every table).
        run("encore", ["test"], { cwd: services, env: { CI: "1" } });
        run("encore", ["test", "platform/service-kit/seed/__tests__/coverage.test.ts"], {
          cwd: services,
          env: { CI: "1", SEED_COVERAGE: "1" },
        });
      } finally {
        restoreFiles();
      }
    },
  },
  {
    id: "build",
    heavy: true,
    title: "verify › Build: pnpm build",
    async run() {
      runWeb("pnpm", ["build"], { env: { CI: "1" } });
    },
  },
  {
    id: "bundle-size",
    heavy: true,
    title:
      "verify › Bundle Size Budgets: console staging build + pnpm academorix check console-budget",
    async run() {
      run("pnpm", ["--filter", "@academorix/console", "build"], {
        env: {
          CI: "1",
          VITE_APP_ENV: "staging",
          VITE_API_URL: "https://staging.api.academorix.com",
          VITE_COOKIE_DOMAIN: ".academorix.com",
          VITE_LANDING_URL: "https://staging.academorix.com",
        },
      });
      run("pnpm", ["budget:console"]);
    },
  },
  {
    id: "console-size",
    heavy: true,
    title:
      "Console Bundle Size Check: console production build + pnpm academorix check console-budget",
    async run() {
      run("pnpm", ["--filter", "@academorix/console", "build"], {
        env: {
          CI: "1",
          VITE_APP_ENV: "production",
          VITE_API_URL: "https://api.academorix.com",
          VITE_COOKIE_DOMAIN: ".academorix.com",
          VITE_LANDING_URL: "https://academorix.com",
        },
      });
      run("pnpm", ["budget:console"]);
    },
  },
  {
    id: "e2e-landing",
    heavy: true,
    title: "verify › E2E Landing: pnpm academorix e2e landing (next build + next start :4100)",
    async run() {
      await requirePorts([4100], "the landing suite serves `next start` there");
      runWeb("pnpm", ["e2e:landing"], { env: { CI: "1", E2E_ONLY: "landing" } });
    },
  },
  {
    id: "lighthouse",
    heavy: true,
    title:
      "verify › Lighthouse CI (Landing): web build + lhci autorun on the lighthouse.config.json budgets (local report, no upload)",
    async run() {
      await requirePorts([4100], "lhci starts `next start` there");
      const config = landingLighthouseConfig();
      runWeb("pnpm", ["--filter", "@academorix/landing", "build"], { env: { CI: "1" } });
      // Locally the report stays on disk; nothing is uploaded.
      run(
        "pnpm",
        [
          "dlx",
          LHCI,
          "autorun",
          `--config=${config}`,
          "--upload.target=filesystem",
          "--upload.outputDir=../../.cache/ci-local/lhci",
        ],
        {
          cwd: web,
          env: { CI: "1" },
        },
      );
    },
  },
  {
    id: "e2e-console",
    heavy: true,
    title: "verify › E2E Console + Accessibility Audit (local Encore :4000, seeded; console :4200)",
    async run() {
      await requirePorts([4200], "the console suite serves `vite preview` there");
      const demoPassword = await startLocalBackend();
      const env = { CI: "1", E2E_ONLY: "console", ACADEMORIX_DEMO_PASSWORD: demoPassword };
      // CI_LOCAL_E2E_ARGS="console/x.spec.ts --retries=0": a fix loop over just the failing specs.
      const extra = (process.env.CI_LOCAL_E2E_ARGS ?? "").split(/\s+/).filter(Boolean);
      run("pnpm", ["e2e:console", ...extra], { env });
      if (extra.length) return;
      run(
        "pnpm",
        ["--filter", "@academorix/journeys", "e2e", "--project=console", "console/a11y.test.ts"],
        { env },
      );
    },
  },
  {
    id: "api-e2e",
    heavy: true,
    title:
      "api-e2e: inventory check + packages/academorix/cli/src/core/scripts/api/api-e2e.sh (local Encore :4000, seeded)",
    async run() {
      run("node", [
        "packages/academorix/cli/src/core/scripts/api/api-inventory.script.mjs",
        "--check",
      ]);
      await requirePorts([4000], "api-e2e starts `encore run` there");
      unlinkEncoreApp();
      run("packages/academorix/cli/src/core/scripts/api/api-e2e.sh", [], {
        env: {
          CI: "1",
          API_URL: "http://localhost:4000",
          ACADEMORIX_DEMO_PASSWORD: randomBytes(18).toString("base64url"),
        },
      });
    },
  },
  {
    id: "a11y-lint",
    title:
      "Console Accessibility Audit › a11y-lint (<img> without alt in apps/academorix/console/src)",
    async run() {
      const offenders = [];
      const walk = (dir) => {
        for (const name of readdirSync(dir)) {
          const p = path.join(dir, name);
          if (statSync(p).isDirectory()) walk(p);
          else if (/\.(tsx|jsx)$/.test(name))
            readFileSync(p, "utf8")
              .split("\n")
              .forEach((line, i) => {
                if (line.includes("<img") && !line.includes("alt="))
                  offenders.push(`${path.relative(root, p)}:${i + 1}`);
              });
        }
      };
      walk(path.join(consoleDir, "src"));
      // The workflow only warns; so does this step.
      console.log(
        offenders.length
          ? yellow(`<img> without alt on the same line:\n  ${offenders.join("\n  ")}`)
          : "no <img> without alt",
      );
    },
  },
];

// ── CLI ──────────────────────────────────────────────────────────────────────────────────────────

const { values } = parseArgs({
  options: {
    only: { type: "string", multiple: true, default: [] },
    skip: { type: "string", multiple: true, default: [] },
    fast: { type: "boolean", default: false },
    bail: { type: "boolean", default: false },
    list: { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false },
  },
});

const ids = steps.map((s) => s.id);
const split = (xs) =>
  xs
    .flatMap((x) => x.split(","))
    .map((x) => x.trim())
    .filter(Boolean);
const only = split(values.only);
const skip = split(values.skip);
for (const id of [...only, ...skip]) {
  if (!ids.includes(id)) {
    console.error(`unknown step "${id}"; steps: ${ids.join(", ")}`);
    process.exit(2);
  }
}

if (values.help || values.list) {
  if (values.help)
    console.log(
      "pnpm academorix ci local [--fast] [--only <step>[,<step>]] [--skip <step>[,<step>]] [--bail] [--list]\n",
    );
  for (const s of steps) console.log(`  ${s.id.padEnd(14)} ${s.heavy ? "(heavy) " : ""}${s.title}`);
  process.exit(0);
}

const results = [];
const started = Date.now();
let failed = false;
for (const step of steps) {
  let why;
  if (only.length && !only.includes(step.id)) why = "not in --only";
  else if (skip.includes(step.id)) why = "--skip";
  else if (values.fast && step.heavy && !only.includes(step.id)) why = "--fast";
  else if (failed && values.bail) why = "--bail after a failure";
  if (why) {
    results.push({ id: step.id, status: "SKIP", note: why, ms: 0 });
    continue;
  }

  console.log(`\n${bold(`▶ ${step.id}`)}  ${step.title}`);
  const t0 = Date.now();
  let status = "PASS";
  let note = "";
  try {
    await step.run();
  } catch (err) {
    if (err instanceof StepSkip) {
      status = "SKIP";
      note = err.message;
    } else {
      status = "FAIL";
      note = err instanceof StepFailure ? err.message : String(err?.stack ?? err);
      failed = true;
    }
  } finally {
    stopServers();
    restoreFiles();
  }
  const ms = Date.now() - t0;
  results.push({ id: step.id, status, note, ms });
  const tag = status === "PASS" ? green("PASS") : status === "FAIL" ? red("FAIL") : yellow("SKIP");
  console.log(
    `${tag} ${step.id} ${dim(`(${(ms / 1000).toFixed(1)}s)`)}${note ? ` — ${note}` : ""}`,
  );
}

const fmt = (ms) =>
  ms >= 60_000
    ? `${Math.floor(ms / 60_000)}m${String(Math.round((ms % 60_000) / 1000)).padStart(2, "0")}s`
    : `${(ms / 1000).toFixed(1)}s`;
console.log(`\n${bold("ci:local summary")}`);
for (const r of results) {
  const tag =
    r.status === "PASS" ? green("PASS") : r.status === "FAIL" ? red("FAIL") : yellow("SKIP");
  console.log(
    `  ${tag}  ${r.id.padEnd(14)} ${r.ms ? fmt(r.ms).padStart(7) : "".padStart(7)}  ${r.note ? dim(r.note) : ""}`,
  );
}
const count = (s) => results.filter((r) => r.status === s).length;
console.log(
  `\n${count("PASS")} passed, ${count("FAIL")} failed, ${count("SKIP")} skipped in ${fmt(Date.now() - started)}`,
);
process.exit(failed ? 1 : 0);
