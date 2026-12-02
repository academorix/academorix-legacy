#!/usr/bin/env node
// The API generation pipeline (ACA-181): one command for every stage, in the order each reads the last.
//
//   pnpm gen          run the stages in order: client, then contract, then hooks + Refine; stop at the
//                     first that fails (a later stage reads what an earlier one wrote)
//   pnpm academorix gen api --check    run every stage's --check, keep going after a failure, and fail naming each
//                     stage whose committed output drifted
//
// The stages (ADR 0050 keeps hand-written Encore; ACA-201: no compose step):
//   client     services/scripts/gen-client.mjs         `encore gen client` → packages/academorix/api/src/core/generated/encore-client.ts
//   contract   packages/academorix/api/scripts/gen-contract.mjs   the AcademorixClient contract + fixture skeleton
//   hooks      packages/academorix/cli/src/core/scripts/gen/hooks-generator.script.mjs       hooks, query keys and fixtures per domain, and the console's
//                                                      Refine map (apps/academorix/console/…/refine/generated/data-map.ts)
//
// The client stage needs the Encore CLI on PATH. settings:gen is a separate generator and stays separate.
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** `pkg`: the workspace package whose scripts run the stage; `check` is `gen` with `--check`. */
export const STAGES = [
  { id: "client", pkg: "@academorix/backend", gen: "gen:client", check: "gen:client:check" },
  { id: "contract", pkg: "@academorix/api", gen: "gen:contract", check: "gen:contract:check" },
  { id: "hooks", pkg: "@academorix/api", gen: "gen:hooks", check: "gen:hooks:check" },
];

/** The pnpm arguments that run one stage's script. */
export const stageArgs = (stage, script) => ["--filter", stage.pkg, "run", "--silent", script];

/**
 * Run the pipeline. Writing stops at the first failed stage; checking runs every stage. Returns
 * the ids of the stages that failed (`run(args)` returns an exit code, injectable for tests).
 */
export function runStages(stages, { check = false, run, log = () => {} }) {
  const failed = [];
  for (const stage of stages) {
    log(`${check ? "check" : "generate"} ${stage.id}`);
    if (run(stageArgs(stage, check ? stage.check : stage.gen)) === 0) continue;
    failed.push(stage.id);
    if (!check) break;
  }
  return failed;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../..");
  const check = process.argv.includes("--check");
  const failed = runStages(STAGES, {
    check,
    run: (args) => spawnSync("pnpm", args, { cwd: root, stdio: "inherit" }).status ?? 1,
    log: (line) => console.log(`gen: ${line}`),
  });
  if (failed.length === 0) {
    console.log(`gen: ${STAGES.map((s) => s.id).join(", ")} ${check ? "are current" : "written"}`);
  } else if (check) {
    console.error(
      `gen: drifted: ${failed.join(", ")}. Run \`pnpm academorix gen api\` and commit what it writes.`,
    );
  } else {
    console.error(`gen: stage ${failed[0]} failed; the stages after it did not run.`);
  }
  process.exitCode = failed.length ? 1 : 0;
}
