#!/usr/bin/env node
// File contract:
// Purpose: the delegated-work loop (ADR-0001, docs/delegation.md, spec 051 workflow.md). Reads a plan
//          (JSON: waves of briefs), and for each wave: dispatches the briefs through delegate.mjs (≤ 2 at a
//          time, caps respected), runs the verify commands once the wave is done, and on red writes a fix
//          brief from the failure (same "may touch" lists) and dispatches it (at most --fix-attempts times).
//          On green it runs the read-only reviewer over each brief. Writes a summary to
//          .agents/briefs/logs/loop-<plan>.md. Never commits and never runs git writes.
// Scope: tools/scripts (node, no build step). Secrets: forbidden
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
};
const planPath = args.find((a) => a.endsWith(".json"));
const fixAttempts = Number(opt("fix-attempts", "1"));
const startWave = Number(opt("from-wave", "1"));
const dryRun = args.includes("--dry-run");
const noReview = args.includes("--no-review");

if (!planPath) {
  console.error(
    "usage: delegate-loop.mjs <plan.json> [--from-wave N] [--fix-attempts 1] [--no-review] [--dry-run]\n" +
      'plan: { "verify": ["pnpm --filter … typecheck", …], "reviewer": "platform-reviewer",\n' +
      '        "waves": [ { "name": "…", "agent": "console-builder", "briefs": ["docs/briefs/…md", …] } ] }',
  );
  process.exit(2);
}

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const plan = JSON.parse(readFileSync(resolve(root, planPath), "utf8"));
const logDir = resolve(root, ".agents/briefs/logs");
const fixDir = resolve(root, ".agents/briefs/fix");
mkdirSync(logDir, { recursive: true });
mkdirSync(fixDir, { recursive: true });
const summaryPath = resolve(logDir, `loop-${basename(planPath, ".json")}.md`);
const lines = [`# Loop: ${planPath}`, "", `Started ${new Date().toISOString()}`, ""];
const say = (l) => {
  console.log(l);
  lines.push(l);
  writeFileSync(summaryPath, `${lines.join("\n")}\n`);
};

function run(cmd, argv) {
  return new Promise((done) => {
    const child = spawn(cmd, argv, { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("exit", (code) => done({ code: code ?? 1, out }));
  });
}

const queue = (agent, briefs) =>
  run(process.execPath, [
    resolve(root, "tools/scripts/delegate-queue.mjs"),
    "--agent",
    agent,
    "--parallel",
    "2",
    "--keep-going",
    ...(dryRun ? ["--dry-run"] : []),
    ...briefs,
  ]);

function verify() {
  const failures = [];
  for (const cmd of plan.verify ?? []) {
    if (dryRun) continue;
    const r = spawnSync("sh", ["-c", cmd], { cwd: root, encoding: "utf8", timeout: 900_000 });
    if (r.status !== 0)
      failures.push({
        cmd,
        tail: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim().split("\n").slice(-60).join("\n"),
      });
  }
  return failures;
}

const section = (text, heading) => {
  const m = new RegExp(`## ${heading}[^\\n]*\\n([\\s\\S]*?)(?=\\n## |$)`).exec(text);
  return m ? m[1].trim() : "";
};

function fixBrief(wave, attempt, failures) {
  const sources = wave.briefs.map((b) => readFileSync(resolve(root, b), "utf8"));
  const mayTouch = [
    ...new Set(sources.flatMap((t) => section(t, "Files you may touch").split("\n"))),
  ]
    .filter((l) => l.trim())
    .join("\n");
  const slug = `fix-${basename(planPath, ".json")}-${wave.name}-${attempt}`.replace(
    /[^a-z0-9.-]+/gi,
    "-",
  );
  const path = resolve(fixDir, `${slug}.md`);
  writeFileSync(
    path,
    `# Brief: ${slug}

|             |                                                   |
| ----------- | ------------------------------------------------- |
| Agent       | \`${wave.agent}\`                                  |
| Spec / task | fix for wave "${wave.name}" of \`${planPath}\`     |
| Date        | ${new Date().toISOString().slice(0, 10)}          |

## Goal

The verify commands below exit 0 again, by fixing only what the wave's briefs changed.

## Read first (absolute paths, in this order)

- ${resolve(root, "AGENTS.md")}
${wave.briefs.map((b) => `- ${resolve(root, b)}`).join("\n")}

## Files you may touch

${mayTouch}

## Files you must not touch

- Everything not listed above. Never weaken a check, delete a test, add \`// @ts-ignore\`, \`any\` casts or eslint/oxlint disables to make it pass.

## Steps

1. Read each failure below; find the cause in the files you may touch.
2. Fix the cause the way the original briefs intended. If the fix needs a file outside your list, stop and say so in the report.

### Failures

${failures.map((f) => `\`${f.cmd}\`\n\n\`\`\`text\n${f.tail}\n\`\`\``).join("\n\n")}

## Standards (copy; do not shorten)

Follow \`AGENTS.md\` rules. Never run any git command that writes. Never read \`.env*\` or \`.secrets*\`. One pnpm command at a time.

## Verify (one at a time, all must exit 0)

${(plan.verify ?? []).map((c) => `- \`${c}\``).join("\n")}

## Report

What failed and why, what you changed (file:line), the tail of each verify command.
`,
  );
  return path;
}

function reviewBrief(brief) {
  const slug = `review-${basename(brief, ".md")}`;
  const path = resolve(fixDir, `${slug}.md`);
  const text = readFileSync(resolve(root, brief), "utf8");
  writeFileSync(
    path,
    `# Brief: ${slug}

## Goal

A PASS / BLOCK verdict on the working-tree changes the brief below asked for (read-only).

## Read first (absolute paths, in this order)

- ${resolve(root, "docs/specs/051-console-canonical-ux-ia/design.md")}
- ${resolve(root, "docs/specs/051-console-canonical-ux-ia/checklist.md")}
- ${resolve(root, brief)}

## Files you may touch

- none (read-only review)

## Files you must not touch

- every file

## Steps

1. Run \`git diff --stat\` and \`git diff -- <each path in the brief's "Files you may touch">\`.
2. Follow your agent procedure (scope, decisions, checklist, rules, secrets).

Brief "may touch":

${section(text, "Files you may touch")}

## Verify (one at a time, all must exit 0)

- \`git diff --stat\`

## Report

Your agent's output block (VERDICT / SCOPE / FINDINGS / CHECKLIST).
`,
  );
  return path;
}

const waves = plan.waves ?? [];
let ok = true;
for (const [i, wave] of waves.entries()) {
  const n = i + 1;
  if (n < startWave) continue;
  say(`\n## Wave ${n}: ${wave.name} (${wave.agent}, ${wave.briefs.length} brief(s))`);
  const q = await queue(wave.agent, wave.briefs);
  say(
    "```text\n" +
      q.out
        .trim()
        .split("\n")
        .filter((l) => l.includes("|"))
        .join("\n") +
      "\n```",
  );

  let failures = verify();
  for (let attempt = 1; failures.length && attempt <= fixAttempts; attempt++) {
    say(`- verify red (${failures.map((f) => f.cmd).join("; ")}) → fix attempt ${attempt}`);
    const fb = fixBrief(wave, attempt, failures);
    const r = await queue(wave.agent, [fb]);
    say(
      `  - fix brief ${fb.replace(root + "/", "")}: ${r.code === 0 ? "exit 0" : `exit ${r.code}`}`,
    );
    failures = verify();
  }
  if (failures.length) {
    say(
      `- **verify still red after ${fixAttempts} fix attempt(s): stopping.** Failing: ${failures.map((f) => f.cmd).join("; ")}`,
    );
    ok = false;
    break;
  }
  say(`- verify green (${(plan.verify ?? []).length} command(s))`);

  if (!noReview && plan.reviewer) {
    const reviews = wave.briefs.map(reviewBrief);
    const r = await queue(plan.reviewer, reviews);
    for (const b of wave.briefs) {
      const log = resolve(logDir, `review-${basename(b, ".md")}.log`);
      const verdict = existsSync(log)
        ? (/VERDICT:\s*(PASS|BLOCK)/.exec(readFileSync(log, "utf8"))?.[1] ?? "no verdict")
        : "no log";
      say(`- review ${basename(b)}: **${verdict}**`);
    }
    if (r.code !== 0) say(`- reviewer queue exit ${r.code}`);
  }
}
say(`\nFinished ${new Date().toISOString()}: ${ok ? "all waves green" : "stopped on a red wave"}`);
say(
  `Next: the dispatcher reads the reviews, removes out-of-scope edits, runs \`pnpm verify\`, and commits explicit paths.`,
);
process.exit(ok ? 0 : 1);
