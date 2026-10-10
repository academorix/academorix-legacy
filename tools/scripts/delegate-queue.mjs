#!/usr/bin/env node
// File contract:
// Purpose: runs several briefs through tools/scripts/delegate.mjs (ADR-0001, docs/delegation.md) one after another
//          or `--parallel 2` at a time, waits out the load / concurrency caps instead of failing, and prints one
//          summary line per brief. Never commits; the dispatcher reviews each log and diff.
// Scope: tools/scripts (node, no build step). Secrets: forbidden
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
};
const VALUED = new Set(["--agent", "--parallel", "--model", "--retry-wait"]);
const briefs = args.filter((a, i) => !a.startsWith("--") && !VALUED.has(args[i - 1]));
const agent = opt("agent");
const parallel = Math.min(2, Math.max(1, Number(opt("parallel", "1"))));
const model = opt("model");
const retryWait = Number(opt("retry-wait", "60")) * 1000;
const keepGoing = args.includes("--keep-going");
const dryRun = args.includes("--dry-run");

if (!agent || briefs.length === 0) {
  console.error(
    "usage: delegate-queue.mjs --agent <name> <brief…> [--parallel 1|2] [--keep-going] [--dry-run] [--model <id>] [--retry-wait 60]",
  );
  process.exit(2);
}

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const launcher = resolve(root, "tools/scripts/delegate.mjs");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Exit 3 from delegate.mjs means "over a cap": wait and retry. Anything else is final. */
function runOnce(brief) {
  const argv = [launcher, "--agent", agent, "--brief", brief];
  if (model) argv.push("--model", model);
  if (dryRun) argv.push("--dry-run");
  return new Promise((done) => {
    const child = spawn(process.execPath, argv, { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("exit", (code) => done({ code: code ?? 1, out: out.trim() }));
  });
}

async function run(brief) {
  for (;;) {
    const r = await runOnce(brief);
    if (r.code !== 3) return r;
    console.log(`… ${brief}: ${r.out.split("\n").pop()}; retrying in ${retryWait / 1000}s`);
    await sleep(retryWait);
  }
}

const results = [];
const queue = [...briefs];
let stop = false;
async function worker() {
  while (queue.length && !stop) {
    const brief = queue.shift();
    console.log(`▶ ${brief}`);
    const r = await run(brief);
    results.push({ brief, ...r });
    console.log(`${r.code === 0 ? "✔" : "✘"} ${brief} exit ${r.code}`);
    if (r.code !== 0 && !keepGoing) stop = true;
  }
}
await Promise.all(Array.from({ length: parallel }, worker));

console.log("\nbrief | exit | last line");
for (const r of results) console.log(`${r.brief} | ${r.code} | ${r.out.split("\n").pop()}`);
const skipped = briefs.filter((b) => !results.some((r) => r.brief === b));
for (const b of skipped) console.log(`${b} | skipped | an earlier brief failed`);
process.exit(results.every((r) => r.code === 0) && skipped.length === 0 ? 0 : 1);
