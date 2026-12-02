#!/usr/bin/env node
// Memory guard for the Encore backend (ACA-2096).
//
// All 45 services run in ONE Node process, and Encore Cloud hosting caps that container at 512 MiB
// with no compute-size setting, so the only lever is the code: what the services load at startup
// and what they keep. In a 512 MiB container Node's heap limit is 259 MiB; the staging backend died
// with "Ineffective mark-compacts near heap limit" and answered 503 on every real endpoint.
//
// This script starts the backend the way a developer / CI does (`encore run --browser=never`, with
// ACADEMORIX_SOURCE_MAPS=0 so it runs as a hosted environment does, services/platform/service-kit/runtime-memory.ts),
// waits for /health, then reads the backend's Node process three times:
//
//   idle     after /health and a settling period, with a full garbage collection first. With
//            traffic, the database is seeded first by a process that is then stopped, so the measured
//            process starts the way a deployed one does (its data already there)
//   traffic  after light traffic, again after a full garbage collection: a GET of every
//            parameter-less endpoint unauthenticated, then the tenancy part of the demo seed, a
//            sign-in and the same sweep signed in (this is what makes each service open its
//            database layer, build its entity metadata and read its first error's stack)
//   peak     the highest resident set size sampled all the way through (startup garbage and the
//            demo seed included: reported, not a budget, because it says more about the seed than the code)
//
// Each reading is the resident set size (RSS) of the process in MiB, plus the live JavaScript heap
// after the collection, which is what the 259 MiB limit applies to. Any reading over its budget
// fails the run (exit 1). Linux only (reads /proc and uses SIGUSR1 + the inspector for the
// collection), the machines CI runs on.
//
//   node packages/academorix/cli/bin/academorix.mjs check backend-rss [--idle-mib 330] [--traffic-mib 360] [--heap-mib 110]
//        [--traffic sweep|none] [--port 4199] [--namespace <name>]
//        [--unlink-app] [--keep] [--json <file>]
//
//   --traffic none   idle only (no seed, no sign-in, no sweep)
//   --unlink-app     blank the app id in services/encore.app for the run and put it back after, so
//                    `encore run` does not ask Encore Cloud for secrets (CI jobs run unlinked anyway)
//   --namespace      run in this Encore namespace (created, and removed afterwards, if it did not
//                    exist); without it the active namespace is used (CI switches to its own first,
//                    .github/actions/encore-cli/own-namespace.sh)
//   --keep           leave the backend running
//   --json <file>    also write the readings as JSON
//
// Budgets were set from the measured readings after the ACA-2096 fix, with about 20 % headroom:
// idle 276 / traffic 302 MiB and a 65 MiB live heap on the build box (32 cores).
// Before the fix: idle 352, traffic 568 MiB, 301 MiB live heap (Node's limit in a
// 512 MiB container is 259).
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
const services = path.join(root, "services");

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
};
const budgets = {
  idle: Number(opt("idle-mib", "330")),
  traffic: Number(opt("traffic-mib", "360")),
  heap: Number(opt("heap-mib", "110")),
};
const traffic = opt("traffic", "sweep");
const port = Number(opt("port", "4199"));
const namespace = opt("namespace", "");
const jsonOut = opt("json", "");
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (m) => console.log(`[rss-guard] ${m}`);

if (process.platform !== "linux") {
  console.error("[rss-guard] reads /proc: run it on Linux (CI, the build box)");
  process.exit(2);
}
if (!["sweep", "none"].includes(traffic)) {
  console.error(`[rss-guard] --traffic is sweep or none, got "${traffic}"`);
  process.exit(2);
}

const appFile = path.join(services, "encore.app");
const appOriginal = fs.readFileSync(appFile, "utf8");
let encore = null;
let backendPid = null;
let createdNamespace = false;

/** The backend's Node process: the one running the combined bundle of THIS checkout. */
function findBackendPid() {
  const needle = path.join(services, ".encore", "build", "combined");
  for (const d of fs.readdirSync("/proc")) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const cmd = fs.readFileSync(`/proc/${d}/cmdline`, "utf8").split("\0");
      if (
        path.basename(cmd[0]) === "node" &&
        cmd.some((a) => a.startsWith(needle) && a.endsWith("main.mjs"))
      )
        return Number(d);
    } catch {
      /* the process ended while we looked */
    }
  }
  return null;
}

const rssMiB = (pid) =>
  Number(fs.readFileSync(`/proc/${pid}/status`, "utf8").match(/VmRSS:\s+(\d+) kB/)?.[1] ?? 0) /
  1024;

async function health() {
  try {
    return (await fetch(`${base}/health`, { signal: AbortSignal.timeout(3000) })).ok;
  } catch {
    return false;
  }
}

/** One HTTP call with no client-side timeout (the seed can take a while). */
const call = (method, p, body, headers = {}) =>
  new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        method,
        path: p,
        headers: { "content-type": "application/json", ...headers },
      },
      (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () =>
          resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString() }),
        );
      },
    );
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });

/**
 * A full garbage collection in the backend, then its live heap in MiB. Node starts its inspector on
 * SIGUSR1; the call is checked against the process id, because the inspector's default port may
 * belong to another process on a shared machine. Null when it cannot be reached.
 */
async function collectAndReadHeap(pid) {
  try {
    process.kill(pid, "SIGUSR1");
    let ws = null;
    for (let i = 0; i < 20 && !ws; i++) {
      await sleep(250);
      try {
        const list = await (
          await fetch("http://127.0.0.1:9229/json/list", { signal: AbortSignal.timeout(2000) })
        ).json();
        ws = list[0]?.webSocketDebuggerUrl ?? null;
      } catch {
        /* not up yet */
      }
    }
    if (!ws) return null;
    const sock = new WebSocket(ws);
    await new Promise((resolve, reject) => {
      sock.addEventListener("open", resolve);
      sock.addEventListener("error", reject);
    });
    let id = 0;
    const pending = new Map();
    sock.addEventListener("message", (e) => {
      const m = JSON.parse(e.data);
      const done = m.id ? pending.get(m.id) : undefined;
      if (!done) return;
      pending.delete(m.id);
      done(m);
    });
    const send = (method, params = {}) =>
      new Promise((resolve) => {
        pending.set(++id, resolve);
        sock.send(JSON.stringify({ id, method, params }));
      });
    const evaluate = async (expression) =>
      (await send("Runtime.evaluate", { expression, returnByValue: true })).result?.result?.value;
    const who = await evaluate("process.pid");
    let heap = null;
    if (who === pid) {
      await send("HeapProfiler.enable");
      await send("HeapProfiler.collectGarbage");
      heap =
        Number(
          await evaluate("process.getBuiltinModule('node:v8').getHeapStatistics().used_heap_size"),
        ) / 1048576;
    }
    sock.close();
    return heap;
  } catch {
    return null;
  }
}

/** Starts `encore run`, waits for /health, returns the backend's Node pid. */
async function launch() {
  log(`starting the backend on :${port}${namespace ? ` (namespace ${namespace})` : ""}`);
  encore = spawn(
    "encore",
    [
      "run",
      "--browser=never",
      "--watch=false",
      `--port=${port}`,
      ...(namespace ? [`--namespace=${namespace}`] : []),
      "--level=warn",
    ],
    {
      cwd: services,
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
      env: { ...process.env, ACADEMORIX_SOURCE_MAPS: "0" },
    },
  );
  const out = [];
  for (const s of [encore.stdout, encore.stderr]) s.on("data", (d) => out.push(String(d)));
  let exited = false;
  encore.on("exit", () => (exited = true));

  const started = Date.now();
  while (!(await health())) {
    if (exited)
      throw new Error(`encore run exited before /health answered:\n${out.join("").slice(-2000)}`);
    if (Date.now() - started > 10 * 60_000) throw new Error("no /health answer within 10 minutes");
    await sleep(2000);
  }
  log(`/health answered after ${Math.round((Date.now() - started) / 1000)}s`);

  let pid = null;
  for (let i = 0; i < 30 && !pid; i++) {
    pid = findBackendPid();
    if (!pid) await sleep(1000);
  }
  if (!pid) throw new Error("could not find the backend's Node process");
  backendPid = pid;
  return pid;
}

/** Stops the run (and, by PID, the backend process this script measured) and waits for it to go. */
async function stopAndWait() {
  stopBackend();
  await sleep(8000);
  if (backendPid && fs.existsSync(`/proc/${backendPid}`) && findBackendPid() === backendPid)
    process.kill(backendPid, "SIGTERM"); // by PID: the one this script started
  if (backendPid)
    for (let i = 0; i < 30 && fs.existsSync(`/proc/${backendPid}`); i++) await sleep(1000);
  encore = null;
  backendPid = null;
}

async function main() {
  if (flag("unlink-app"))
    fs.writeFileSync(appFile, appOriginal.replace(/"id":\s*"[^"]*"/, '"id": ""'));
  const enc = (a) => spawnSync("encore", a, { cwd: services, encoding: "utf8" });
  if (namespace) {
    const listed = enc(["namespace", "list"]).stdout ?? "";
    if (!new RegExp(`^\\s*\\*?\\s*${namespace}\\s`, "m").test(listed)) {
      const made = enc(["namespace", "create", namespace]);
      if (made.status !== 0)
        throw new Error(`encore namespace create failed: ${made.error?.message ?? made.stderr}`);
      createdNamespace = true;
    }
  }

  if (traffic === "sweep") {
    // A fresh database has no accounts: seed it in a first process that is then stopped, so the
    // process measured below starts the way a deployed one does (data already there) and its
    // memory does not include what the seeding itself allocates.
    await launch();
    log("seeding the demo tenancy in a first process");
    await seedDemo();
    await stopAndWait();
  }
  const pid = await launch();

  let peak = 0;
  const sampler = setInterval(() => {
    try {
      peak = Math.max(peak, rssMiB(pid));
    } catch {
      /* ended */
    }
  }, 500);

  await sleep(45_000); // startup work (subscriptions, cron registration, lazy warm-ups) settles
  const idleHeap = await collectAndReadHeap(pid);
  await sleep(2000);
  const idle = rssMiB(pid);
  log(`idle      rss ${idle.toFixed(0)} MiB, live heap ${idleHeap?.toFixed(0) ?? "?"} MiB`);

  let after = idle;
  let afterHeap = idleHeap;
  let swept = null;
  if (traffic === "sweep") {
    swept = await driveTraffic();
    await sleep(60_000); // let V8 hand back what the burst of traffic left
    afterHeap = await collectAndReadHeap(pid);
    await sleep(2000);
    after = rssMiB(pid);
    log(`traffic   rss ${after.toFixed(0)} MiB, live heap ${afterHeap?.toFixed(0) ?? "?"} MiB`);
  }
  clearInterval(sampler);
  peak = Math.max(peak, idle, after);
  log(
    `peak      rss ${peak.toFixed(0)} MiB (sampled every 500 ms; startup garbage and the seed included; not a budget)`,
  );

  const result = {
    budgetsMiB: budgets,
    idleMiB: Math.round(idle),
    idleHeapMiB: idleHeap === null ? null : Math.round(idleHeap),
    trafficMiB: Math.round(after),
    trafficHeapMiB: afterHeap === null ? null : Math.round(afterHeap),
    peakMiB: Math.round(peak),
    traffic: swept,
  };
  if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(result, null, 2));

  const failures = [];
  if (idle > budgets.idle) failures.push(`idle rss ${idle.toFixed(0)} MiB is over ${budgets.idle}`);
  if (after > budgets.traffic)
    failures.push(`rss after traffic ${after.toFixed(0)} MiB is over ${budgets.traffic}`);
  if (afterHeap !== null && afterHeap > budgets.heap)
    failures.push(
      `live heap ${afterHeap.toFixed(0)} MiB is over ${budgets.heap} (Node's limit in a 512 MiB container is 259)`,
    );
  if (afterHeap === null)
    log("warning: could not read the live heap (inspector unreachable); only RSS was checked");
  if (failures.length) {
    console.error(`[rss-guard] FAIL\n  ${failures.join("\n  ")}`);
    console.error(
      "[rss-guard] Encore Cloud caps the whole backend at 512 MiB. Load a heavy library on first use (import(),\n" +
        "            or lazyRequire in services/platform/service-kit/lazy-require.ts; packages/academorix/cli/src/core/scripts/check/check-lazy-imports.script.mjs names the\n" +
        "            ones that must stay lazy), keep big tables out of module scope, and keep source-map decoding\n" +
        "            off (services/platform/service-kit/runtime-memory.ts). Heap composition: start the backend with\n" +
        "            node --heap-snapshot-signal=SIGUSR2 and group the snapshot by constructor.",
    );
    return 1;
  }
  log(`PASS (idle ${idle.toFixed(0)} / traffic ${after.toFixed(0)} / peak ${peak.toFixed(0)} MiB)`);
  return 0;
}

/** The tenancy part of the demo seed: two academies, their people and demo accounts. */
async function seedDemo() {
  const seeded = await call("POST", "/dev/seed", "{}");
  log(`seed ${seeded.status}`);
  if (seeded.status !== 200)
    throw new Error(`/dev/seed answered ${seeded.status}: ${seeded.text.slice(0, 300)}`);
}

/** Every parameter-less GET unauthenticated, then a sign-in as a demo owner and the sweep signed in. */
async function driveTraffic() {
  const registry = JSON.parse(fs.readFileSync(path.join(services, "endpoints.json"), "utf8"));
  const gets = Object.values(registry).filter(
    (e) => e.method === "GET" && e.expose && !e.path.includes(":"),
  );
  const sweep = async (headers) => {
    const codes = {};
    for (const e of gets) {
      try {
        const r = await call("GET", e.path, null, headers);
        codes[r.status] = (codes[r.status] ?? 0) + 1;
      } catch {
        codes.error = (codes.error ?? 0) + 1;
      }
    }
    return codes;
  };
  const signedOut = await sweep({});
  log(`swept ${gets.length} GET endpoints signed out: ${JSON.stringify(signedOut)}`);
  const accounts = JSON.parse((await call("GET", "/dev/demo-accounts")).text).accounts ?? [];
  const who = accounts.find((a) => a.consoleRole === "owner") ?? accounts[0];
  if (!who) throw new Error("the seed made no demo account to sign in with");
  const session = await call("POST", "/dev/sign-in", JSON.stringify({ email: who.email }));
  const token = JSON.parse(session.text).token;
  if (!token) throw new Error(`dev sign-in answered ${session.status} without a token`);
  const signedIn = await sweep({ authorization: `Bearer ${token}` });
  log(`swept ${gets.length} GET endpoints signed in: ${JSON.stringify(signedIn)}`);
  return { endpoints: gets.length, signedOut, signedIn };
}

function stopBackend() {
  if (!encore || encore.exitCode !== null) return;
  try {
    process.kill(-encore.pid, "SIGINT"); // `encore run` stops the app it started on SIGINT
  } catch {
    /* gone */
  }
}

let code = 1;
try {
  code = await main();
} catch (e) {
  console.error(`[rss-guard] ERROR ${e instanceof Error ? e.message : e}`);
  code = 1;
} finally {
  if (!flag("keep")) {
    await stopAndWait();
    if (createdNamespace)
      spawnSync("encore", ["namespace", "delete", namespace], {
        cwd: services,
        stdio: "ignore",
        input: "y\n",
      });
  }
  if (flag("unlink-app")) fs.writeFileSync(appFile, appOriginal);
}
process.exit(code);
