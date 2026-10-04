#!/usr/bin/env node
// File contract:
// Purpose: the one launcher for delegated runs (ADR-0001, docs/delegation.md): runs `opencode run --standalone
//          --auto --agent <name>` with a brief file as the message, logs to .agents/briefs/logs, records the
//          exit code on the last log line, and refuses to start above the load or concurrency caps.
// Scope: tools/scripts (node, no build step). Secrets: forbidden
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { loadavg } from "node:os";
import { basename, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
};

/** Title prefix that marks a run as started by this launcher (used to count live runs). */
const MARKER = "delegate:";
const SECTIONS = [
  "## Goal",
  "## Read first",
  "## Files you may touch",
  "## Files you must not touch",
  "## Steps",
  "## Verify",
  "## Report",
];
/** Built-in opencode agents that need no file under .opencode/agents. */
const BUILT_IN_AGENTS = new Set(["build", "plan", "general"]);

const agent = opt("agent");
const brief = opt("brief");
const model = opt("model", "amazon-bedrock/zai.glm-5");
const maxLoad = Number(opt("max-load", "10"));
const maxRuns = Number(opt("max-runs", "2"));
const dryRun = flag("dry-run");

if (!agent || !brief) {
  console.error(
    "usage: delegate.mjs --agent <name> --brief <file> [--model <id>] [--max-load 10] [--max-runs 2] [--dry-run]",
  );
  process.exit(2);
}

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)));

// The agent must exist as an opencode agent file, or be a built-in one.
const agentFile = resolve(root, ".opencode/agents", `${agent}.md`);
if (!existsSync(agentFile) && !BUILT_IN_AGENTS.has(agent)) {
  console.error(`unknown agent ${agent}: no ${agentFile} (run pnpm agents:sync)`);
  process.exit(2);
}

// Briefs live in .agents/briefs (the owner's, uncommitted) or docs/briefs (committed).
const candidates = isAbsolute(brief)
  ? [brief]
  : [
      resolve(root, brief),
      resolve(root, ".agents/briefs", brief),
      resolve(root, "docs/briefs", brief),
    ];
const briefPath = candidates.find((p) => existsSync(p));
if (!briefPath) {
  console.error(`brief not found; looked in:\n  ${candidates.join("\n  ")}`);
  process.exit(2);
}
const text = readFileSync(briefPath, "utf8");
const missing = SECTIONS.filter((s) => !text.includes(s));
if (missing.length > 0) {
  console.error(
    `brief is missing the section(s): ${missing.map((s) => `"${s}"`).join(", ")} (see .agents/briefs/TEMPLATE.md or docs/briefs/TEMPLATE.md)`,
  );
  process.exit(2);
}

// Load cap.
const [load1] = loadavg();
if (load1 > maxLoad) {
  console.error(`refusing to start: 1-minute load ${load1.toFixed(1)} > ${maxLoad}`);
  process.exit(3);
}

// Concurrency cap: live `opencode run` processes carrying our title marker.
let alive = 0;
try {
  const out = execFileSync("pgrep", ["-f", `opencode run .*--title ${MARKER}`], {
    encoding: "utf8",
  });
  alive = out.split("\n").filter((l) => l.trim().length > 0).length;
} catch {
  alive = 0; // pgrep exits 1 when nothing matches
}
if (alive >= maxRuns) {
  console.error(`refusing to start: ${alive} delegate runs alive (cap ${maxRuns})`);
  process.exit(3);
}

const slug = basename(briefPath).replace(/\.md$/, "");
const logDir = resolve(root, ".agents/briefs/logs");
const logFile = resolve(logDir, `${slug}.log`);
const message = `${text}\n\nHard rules: never run any git command that writes (add, commit, push, checkout, restore, reset, stash, rm, mv, rebase, merge); move files with plain mv; never read .env* or .secrets*; never run infisical or encore secret; one pnpm command at a time; stay inside "Files you may touch".`;
const cmd = [
  "opencode",
  "run",
  "--standalone",
  "--auto",
  "--model",
  model,
  "--agent",
  agent,
  "--title",
  `${MARKER}${slug}`,
];

if (dryRun) {
  console.log(
    `dry-run ok: brief valid, load ${load1.toFixed(1)} <= ${maxLoad}, ${alive}/${maxRuns} runs alive`,
  );
  console.log(
    `would run (cwd ${root}, AWS_PROFILE=${process.env.AWS_PROFILE ?? "bedrock"}): ${cmd.join(" ")} <brief + hard rules, ${message.length} chars>`,
  );
  console.log(`would log to: ${logFile}`);
  process.exit(0);
}

mkdirSync(logDir, { recursive: true });
// Bedrock credentials come from a scoped AWS profile (docs/delegation.md): never root, never a key in a file here.
const awsProfile = process.env.AWS_PROFILE ?? "bedrock";
const child = spawn(cmd[0], [...cmd.slice(1), message], {
  cwd: root,
  env: { ...process.env, AWS_PROFILE: awsProfile },
  stdio: ["ignore", "pipe", "pipe"],
});
const out = [];
child.stdout.on("data", (d) => out.push(d));
child.stderr.on("data", (d) => out.push(d));
child.on("error", (err) => {
  writeFileSync(logFile, `${err.message}\nexit 127\n`);
  console.error(`${slug}: could not start opencode: ${err.message}`);
  process.exit(127);
});
child.on("exit", (code) => {
  writeFileSync(logFile, `${Buffer.concat(out).toString("utf8")}\nexit ${code}\n`);
  console.log(`${slug}: exit ${code} -> ${logFile}`);
  process.exit(code ?? 1);
});
