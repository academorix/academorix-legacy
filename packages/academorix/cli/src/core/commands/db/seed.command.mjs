// Academorix file contract:
// Purpose: `academorix db seed <local|staging-gcp|staging-aws> [--fresh] [--world demo|review|testers]`: the one seed command (ACA-2849).
// Boundary: local restores or loads the demo world and snapshots it (seed-local.function.mjs); a cloud environment runs the existing seed-env.sh against the /ops endpoints (seed-cloud.function.mjs). Production is refused. The old `deploy seed-env`, `seed-staging` and `seed-world` stay until the workflows that call them move to this command.
// Runtime: node
// Governing contract: packages/academorix/cli/AGENTS.md
import { createInterface } from "node:readline/promises";
import { defineCommand } from "../../functions/define-command.function.mjs";
import { planSeed } from "../../db/functions/seed-plan.function.mjs";
import { runCloudSeed } from "../../db/functions/seed-cloud.function.mjs";
import { runLocalSeed } from "../../db/functions/seed-local.function.mjs";

async function ask(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

export default defineCommand({
  group: "db",
  name: "seed",
  summary:
    "seed an environment: local (snapshot restore in seconds, else a full load) or staging-gcp / staging-aws (the /ops endpoints); --fresh wipes first; production is refused (ACA-2849)",
  options: {
    fresh: {
      type: "boolean",
      summary:
        "wipe first and load from scratch (local: ignore the snapshot; cloud: asks for the environment name)",
    },
    world: {
      type: "string",
      summary:
        "demo (default), review (the App Store review academy) or testers (invite the acceptance testers); review and testers are cloud runs",
    },
    remove: {
      type: "boolean",
      summary: "with --world testers: revoke the pending invites instead of sending them",
    },
    "no-snapshot": {
      type: "boolean",
      summary: "local: seed onto what the databases hold, with no snapshot restore or write",
    },
    yes: {
      type: "boolean",
      summary: "local: answer the wipe confirmation (the same as SEED_RESET_CONFIRM=local)",
    },
  },
  run: async ({ repoRoot, args, options, io }) => {
    const plan = planSeed(args, options);
    if (plan.kind === "refused") {
      io.err(plan.message);
      return plan.code;
    }
    if (plan.kind === "local")
      return runLocalSeed({ repoRoot, plan, io, yes: options.yes === true, ask });
    if (options.yes === true) {
      io.err(
        "--yes is a local option: a cloud wipe asks for the environment name (SEED_RESET_CONFIRM in CI).",
      );
      return 2;
    }
    return runCloudSeed({ repoRoot, plan, io });
  },
});
