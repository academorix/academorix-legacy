// Academorix file contract:
// Purpose: turns `academorix db seed <env> [--fresh] [--world ...]` into one plan: local (in-process path with a snapshot) or cloud (the existing /ops endpoints, through seed-env.sh), or a refusal with its exit code.
// Boundary: pure; no IO. Production is refused here and again by seed-env.sh and the server (services/platform/service-kit/seed/policy.ts).
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md

/**
 * Environments the command seeds. Production is never one of them; staging-gcp is retired (owner, 1 Dec:
 * no GCP rolls; ACA-3073).
 */
export const SEED_ENVIRONMENTS = ["local", "staging-aws"];

/** Worlds: the demo world, the App Store review academy, the acceptance testers' invites. */
export const SEED_WORLDS = ["demo", "review", "testers"];

const PRODUCTION = /^prod(uction)?(-aws|-gcp)?$/;

/**
 * @typedef {{ kind: "local", fresh: boolean, snapshot: boolean }} LocalSeedPlan
 * @typedef {{ kind: "cloud", env: string, fresh: boolean, world: string, argv: string[] }} CloudSeedPlan
 * @typedef {{ kind: "refused", code: number, message: string }} RefusedSeedPlan
 */

/**
 * @param {string[]} args - positional arguments after `db seed`.
 * @param {{ fresh?: boolean, world?: string, remove?: boolean, "no-snapshot"?: boolean }} options
 * @returns {LocalSeedPlan | CloudSeedPlan | RefusedSeedPlan}
 */
export function planSeed(args, options = {}) {
  const usage = (message) => ({
    kind: "refused",
    code: 2,
    message: `${message}\nusage: academorix db seed <${SEED_ENVIRONMENTS.join("|")}> [--fresh] [--world ${SEED_WORLDS.join("|")}] [--remove] [--no-snapshot]`,
  });
  if (args.length !== 1) return usage("one environment is needed");
  const env = args[0];
  if (PRODUCTION.test(env))
    return { kind: "refused", code: 1, message: "production is never seeded or wiped." };
  if (env === "staging")
    return {
      kind: "refused",
      code: 1,
      message:
        "plain staging is not seeded any more (old environment, awaiting deletion): use staging-aws.",
    };
  if (env === "staging-gcp")
    return {
      kind: "refused",
      code: 1,
      message: "staging-gcp is retired (owner, 1 Dec: no GCP rolls; ACA-3073): use staging-aws.",
    };
  if (!SEED_ENVIRONMENTS.includes(env)) return usage(`unknown environment "${env}"`);

  const world = options.world ?? "demo";
  if (!SEED_WORLDS.includes(world)) return usage(`unknown world "${world}"`);
  const fresh = options.fresh === true;
  const remove = options.remove === true;
  if (remove && world !== "testers") return usage("--remove goes with --world testers");

  if (env === "local") {
    if (world !== "demo")
      return usage(`--world ${world} is a cloud run (a local backend loads the demo world only)`);
    return { kind: "local", fresh, snapshot: options["no-snapshot"] !== true };
  }

  if (options["no-snapshot"] === true) return usage("--no-snapshot is a local option");
  if (world !== "demo" && fresh)
    return usage(`--world ${world} never wipes: use it without --fresh`);
  // seed-env.sh spells a wipe --reset (it asks for the environment's name before it does anything)
  const argv = [env];
  if (fresh) argv.push("--reset");
  if (world === "review") argv.push("--world", "review");
  if (world === "testers") argv.push("--testers", remove ? "remove" : "add");
  return { kind: "cloud", env, fresh, world, argv };
}
