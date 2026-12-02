// Academorix file contract:
// Purpose: `academorix db seed staging-gcp|staging-aws`: runs the existing seed-env.sh (the /ops/seed-demo and /ops/reset-demo endpoints, the SeedKey read as that script does) and reports how long the run took next to the previous run of the same environment and world.
// Boundary: no request and no secret of its own; the wipe confirmation (SEED_RESET_CONFIRM or the typed environment name) stays in seed-env.sh. The run times are kept in the person's cache folder (seed-times/<env>-<world>.json): a duration and a date, nothing else. The shell runner and the clock are injected so tests run without a network.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cacheRoot } from "./seed-snapshot.function.mjs";
import { runInherited } from "./seed-local.function.mjs";

const seconds = (ms) => Math.round(ms / 100) / 10;

/** The previous run's record, or null. */
export function readLastRun(root, env, world) {
  try {
    return JSON.parse(readFileSync(join(root, "seed-times", `${env}-${world}.json`), "utf8"));
  } catch {
    return null;
  }
}

/**
 * @param {{
 *   repoRoot: string,
 *   plan: { env: string, fresh: boolean, world: string, argv: string[] },
 *   io: { out(line: string): void, err(line: string): void },
 *   env?: Record<string, string | undefined>,
 *   inherited?: typeof runInherited,
 *   clock?: () => number,
 *   now?: () => Date,
 * }} o
 * @returns {Promise<number>} the exit code of the run
 */
export async function runCloudSeed(o) {
  const { repoRoot, plan, io, env = process.env } = o;
  const inherited = o.inherited ?? runInherited;
  const clock = o.clock ?? Date.now;
  const now = o.now ?? (() => new Date());
  const root = cacheRoot(env);
  const last = readLastRun(root, plan.env, plan.world);
  if (last)
    io.out(
      `previous ${plan.env} ${plan.world} run: ${last.seconds} s (${last.at}${last.fresh ? ", with a wipe" : ""}).`,
    );
  else io.out(`no earlier ${plan.env} ${plan.world} run is recorded on this machine.`);

  const script = join(repoRoot, "packages/academorix/cli/src/core/scripts/deploy/seed-env.sh");
  const started = clock();
  const code = await inherited("bash", [script, ...plan.argv], { cwd: repoRoot });
  const took = seconds(clock() - started);
  if (code !== 0) {
    io.err(`the ${plan.env} seed did not finish (exit ${code}) after ${took} s.`);
    return code;
  }
  io.out(
    `${plan.env} ${plan.world} seed finished in ${took} s${last ? ` (previous ${last.seconds} s)` : ""}.`,
  );
  try {
    mkdirSync(join(root, "seed-times"), { recursive: true });
    writeFileSync(
      join(root, "seed-times", `${plan.env}-${plan.world}.json`),
      `${JSON.stringify({ seconds: took, at: now().toISOString(), fresh: plan.fresh }, null, 2)}\n`,
    );
  } catch {
    io.err(
      "the run time could not be recorded (cache folder not writable); the seed itself finished.",
    );
  }
  return 0;
}
