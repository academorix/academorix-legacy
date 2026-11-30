// The fast-tier successor eval (ACA-2642): the synthetic EN/AR golden set on every fast model
// Amazon Bedrock serves in eu-north-1, scored for quality (Arabic separately), p50 / p95 latency
// and tokens. A MANUAL dev tool, never a production endpoint, never in CI or a test.
//
//   Dry run (no network, no credentials):
//     pnpm --filter @academorix/backend --config.verify-deps-before-run=false ai:fast-eval -- --dry-run
//   Live run (Lukas or the CTO, with the AWS profile of the Bedrock eval role; see
//   scripts/fast-tier-eval/REPORT.md "How to run"). Name the profile only: it is resolved inside
//   this process. Never export credentials into the shell; the run
//   refuses AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_SESSION_TOKEN and AWS_BEARER_TOKEN_BEDROCK.
//   Until the CTO picks the in-process credential path it stops with exit 2 (LIVE_RUN_BLOCKER):
//     cd services && AWS_PROFILE=academorix-bedrock-eval PNPM_CONFIG_VERIFY_DEPS_BEFORE_RUN=false \
//       pnpm --config.verify-deps-before-run=false ai:fast-eval -- --repeat 3 --out "$HOME/aca-2642-fast-tier-run"
//
// Options: --dry-run · --estimate (print the cost upper bound and stop) · --models id,id ·
// --repeat n (default 1) · --max-output n (default 1024) · --out <dir> (default: a new folder
// under the OS temp dir). Writes run.json (every call, with the synthetic answers) and results.md
// (the tables for REPORT.md). Prints only counts, scores, latencies and token totals: never a
// credential, a prompt or an answer. Logic: scripts/fast-tier-eval/*.ts (tested in *.test.ts).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { bedrockCaller, credentialGate, LIVE_RUN_BLOCKER } from "./fast-tier-eval/bedrock-call.ts";
import { validateGolden, type GoldenSet } from "./fast-tier-eval/cases.ts";
import {
  DEFAULT_MAX_OUTPUT_TOKENS,
  dryRunCaller,
  estimateCost,
  jobTable,
  resultsTable,
  runEval,
  usd,
} from "./fast-tier-eval/harness.ts";
import { EVAL_REGION, pickModels } from "./fast-tier-eval/models.ts";

const argv = process.argv.slice(2);
const flag = (name: string) => argv.includes(`--${name}`);
const arg = (name: string): string | null => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] && !argv[i + 1]!.startsWith("--") ? argv[i + 1]! : null;
};
const intArg = (name: string, fallback: number): number => {
  const v = Number(arg(name) ?? fallback);
  return Number.isInteger(v) && v > 0 ? v : fallback;
};

const here = dirname(fileURLToPath(import.meta.url));
const golden = JSON.parse(
  readFileSync(resolve(here, "fast-tier-eval/golden.json"), "utf8"),
) as GoldenSet;
const problems = validateGolden(golden);
if (problems.length) {
  process.stderr.write(`ai-fast-eval: the golden set is not valid:\n  ${problems.join("\n  ")}\n`);
  process.exit(2);
}

const { models, unknown } = pickModels(
  arg("models")
    ?.split(",")
    .map((s) => s.trim()) ?? null,
);
if (unknown.length || models.length === 0) {
  process.stderr.write(
    `ai-fast-eval: unknown model id(s): ${unknown.join(", ") || "(none chosen)"}\n`,
  );
  process.exit(2);
}
const repeat = intArg("repeat", 1);
const maxOutputTokens = intArg("max-output", DEFAULT_MAX_OUTPUT_TOKENS);

const estimate = estimateCost(golden, models, { repeat, maxOutputTokens });
const total = estimate.reduce((s, e) => s + e.microUsd, 0);
process.stdout.write(
  `ai-fast-eval: ${golden.cases.length} cases x ${models.length} models x ${repeat} = ${golden.cases.length * models.length * repeat} calls in ${EVAL_REGION}; cost upper bound ${usd(total)}\n`,
);
for (const e of estimate)
  process.stdout.write(
    `  ${e.model.padEnd(32)} <= ${usd(e.microUsd)} (${e.inputTokens} in, ${e.outputTokens} out)\n`,
  );
if (flag("estimate")) process.exit(0);

const dryRun = flag("dry-run");
if (!dryRun) {
  const gate = credentialGate(process.env, EVAL_REGION);
  if (!gate.ok) {
    process.stderr.write(`ai-fast-eval: ${gate.reason}\n`);
    process.exit(2);
  }
  if (LIVE_RUN_BLOCKER) {
    process.stderr.write(`ai-fast-eval: ${LIVE_RUN_BLOCKER}\n`);
    process.exit(2);
  }
}

const startedAt = new Date().toISOString();
const run = await runEval({
  golden,
  models,
  call: dryRun ? dryRunCaller(golden) : bedrockCaller(process.env, EVAL_REGION),
  region: EVAL_REGION,
  dryRun,
  repeat,
  maxOutputTokens,
  now: () => performance.now(),
  startedAt,
  log: (line) => process.stdout.write(`${line}\n`),
});

const out = resolve(
  arg("out") ?? join(tmpdir(), `academorix-fast-tier-eval-${startedAt.replace(/[:.]/g, "-")}`),
);
mkdirSync(out, { recursive: true });
const md = `${resultsTable(run, models)}\n\nQuality by job:\n\n${jobTable(run)}\n`;
writeFileSync(join(out, "run.json"), `${JSON.stringify(run, null, 2)}\n`);
writeFileSync(join(out, "results.md"), md);
process.stdout.write(`\n${md}\nWrote ${join(out, "run.json")} and ${join(out, "results.md")}\n`);
process.exit(run.summaries.some((s) => s.errors === s.calls) ? 1 : 0);
