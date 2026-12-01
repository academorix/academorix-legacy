// Driver `cdk` (AWS CDK apps and the container that has one): the dry-run of what deploys the stacks, never running anything.
// Imported by packages/academorix/cli/src/core/runway/src/functions/explain.function.mjs (`node packages/academorix/cli/bin/academorix.mjs runway explain infra-platform --env production`).
//
//   infra-platform  .github/workflows/infra-platform.yml: infra/platform/scripts/ci-context.sh, then
//                   infra/platform/scripts/deploy-stacks.sh <stacks> -- "${CTX[@]}" (which runs cdk diff and cdk deploy per stack)
// (The video-analysis unit's AWS GPU stack, infra/video-analysis, was retired on 27 Nov 2026; Vision runs on GCP.)
// The stack names come from the unit's environment `target`; each command is asserted to be written in the workflow (and the
// stack names in it), and the AWS account in the workflow's default is compared with the root file's account.
//
//   explain({ unit, doc, env, root, rootDoc, options }) -> { driver, commands, notes, equivalentTo }
//   verifyEquivalence({ root, unit, doc, env, options }) -> { ok, problems }

import { loadRoot } from "../../../functions/runway-lib.function.mjs";
import {
  envOf,
  literal,
  proof,
  readText,
  stackNames,
  toResult,
  verifyPlan,
  workflowNamed,
} from "./common.function.mjs";

const INFRA = ".github/workflows/infra-platform.yml";
const STACKS_SCRIPT = "infra/platform/scripts/deploy-stacks.sh";

const CTX_LINES = ["infra/platform/scripts/ci-context.sh > ctx.txt", "mapfile -t CTX < ctx.txt"];

/** The production list as infra-platform.yml builds it, line by line: the default stacks, Bedrock and the ops apps only when asked. */
const PRODUCTION_LIST = [
  "STACKS=(AcademorixInfraCi AcademorixSecurity AcademorixBudgets)",
  'if [ "$WITH_BEDROCK" = true ]; then STACKS+=(AcademorixBedrockAccess); fi',
  "STACKS+=(AcademorixRegistry AcademorixUploadScan-production)",
  'if [ "$WITH_OPS" = true ]; then STACKS+=(AcademorixOpsData-production AcademorixOpsApps-production); fi',
  "STACKS+=(AcademorixStatus AcademorixCiCache)",
];
/** The stacks of PRODUCTION_LIST that are always deployed (its lines without an `if`), in order. */
const PRODUCTION_DEFAULT = PRODUCTION_LIST.filter((l) => !l.startsWith("if ")).flatMap((l) =>
  /\(([^)]*)\)/.exec(l)[1].split(" "),
);

/** The `cdk diff` / `cdk deploy` lines deploy-stacks.sh runs for each stack, read from its text. */
function scriptCdkLines(root) {
  const text = readText(root, STACKS_SCRIPT);
  if (text === null) return { lines: [], problems: [`${STACKS_SCRIPT}: not found`] };
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => /\bcdk (diff|deploy)\b/.test(l) && !l.startsWith("#"))
    .map((l) =>
      l
        .replace(/^if /, "")
        .replace(/; then$/, "")
        .replace(/ \|\| true$/, ""),
    );
  return lines.length
    ? { lines, problems: [] }
    : { lines, problems: [`${STACKS_SCRIPT}: no cdk diff / cdk deploy line`] };
}

/** The root account id of an alias, or null. */
const accountId = (rootDoc, alias) => rootDoc?.accounts?.[alias]?.id ?? null;

function planInfra({ doc, env, root, rootDoc }) {
  const e = envOf(doc, env);
  const stacks = stackNames(e.target);
  const problems = [...workflowNamed(doc, "infra-platform.yml")];
  const notes = [];
  const checks = [];
  const steps = [];
  if (!["staging", "production"].includes(env)) {
    problems.push(`infra-platform.yml deploys staging and production only, not ${env}`);
    return { driver: "cdk", steps, notes, checks, problems, equivalentTo: [] };
  }
  if (stacks.length === 0)
    problems.push(`the ${env} environment's target names no stack: ${e.target}`);
  const job = env === "staging" ? "deploy-staging" : "deploy-production";
  const list =
    env === "staging"
      ? {
          template: "stacks=(" + stacks.join(" ") + ")",
          call: 'infra/platform/scripts/deploy-stacks.sh "${stacks[@]}" -- "${CTX[@]}"',
        }
      : {
          template: PRODUCTION_LIST.join("\n"),
          call: 'infra/platform/scripts/deploy-stacks.sh "${STACKS[@]}" -- "${CTX[@]}"',
        };
  steps.push(
    literal("infra/platform/scripts/ci-context.sh > ctx.txt", [
      proof(INFRA, CTX_LINES[0], "the CDK context step"),
    ]),
    literal("mapfile -t CTX < ctx.txt", [proof(INFRA, CTX_LINES[1], "the context array")]),
  );
  if (env === "staging") {
    steps.push(
      literal(`infra/platform/scripts/deploy-stacks.sh ${stacks.join(" ")} -- "\${CTX[@]}"`, [
        proof(INFRA, list.template, "the staging stack list"),
        proof(INFRA, list.call, "the deploy-stacks.sh call"),
      ]),
    );
    notes.push(
      "when the repository variable OPS_APPS_STAGING is true the workflow adds AcademorixOpsData-staging and AcademorixOpsApps-staging to that list",
    );
    checks.push(
      proof(
        INFRA,
        'if [ "$OPS_APPS_STAGING" = "true" ]; then stacks+=(AcademorixOpsData-staging AcademorixOpsApps-staging); fi',
        "the optional ops stacks",
      ),
    );
    notes.push(
      "staging deploys automatically after the tests on a push to main (Environment staging)",
    );
  } else {
    if (stacks.join(" ") !== PRODUCTION_DEFAULT.join(" "))
      problems.push(
        `the production environment's target is not the workflow's default stack list (${PRODUCTION_DEFAULT.join(", ")}): ${e.target}`,
      );
    steps.push(
      literal(`infra/platform/scripts/deploy-stacks.sh ${stacks.join(" ")} -- "\${CTX[@]}"`, [
        proof(INFRA, list.template, "the production stack list"),
        proof(INFRA, list.call, "the deploy-stacks.sh call"),
      ]),
    );
    notes.push(
      "when the input bedrock or the repository variable INFRA_BEDROCK is true the workflow adds AcademorixBedrockAccess after AcademorixBudgets; when the input ops or INFRA_OPS_PRODUCTION is true it adds AcademorixOpsData-production and AcademorixOpsApps-production after AcademorixUploadScan-production",
    );
    checks.push(
      proof(
        INFRA,
        "WITH_OPS: ${{ (inputs.ops == true || vars.INFRA_OPS_PRODUCTION == 'true') && 'true' || 'false' }}",
        "the optional ops stacks",
      ),
      proof(
        INFRA,
        "WITH_BEDROCK: ${{ (inputs.bedrock == true || vars.INFRA_BEDROCK == 'true') && 'true' || 'false' }}",
        "the optional Bedrock stack",
      ),
    );
    notes.push(
      "production runs after deploy-staging and approve-production on the same run (Environment production, a push to main or workflow_dispatch action=deploy)",
    );
    checks.push(
      proof(
        INFRA,
        "uses: ./.github/workflows/approve-production.yml",
        "approve-production precedes the production job",
      ),
    );
  }
  const script = scriptCdkLines(root);
  problems.push(...script.problems);
  for (const l of script.lines) notes.push(`inside ${STACKS_SCRIPT}, for each stack: ${l}`);
  // The account the workflow assumes a role in.
  const id = accountId(rootDoc, e.account);
  if (id)
    checks.push(
      proof(
        INFRA,
        `vars.AWS_ACCOUNT_ID || '${id}'`,
        `the workflow's default account is the root file's ${e.account} (${id})`,
      ),
    );
  checks.push(
    proof(
      INFRA,
      `role/academorix-infra-deploy-${env}`,
      `the role assumed for ${env} (GitHub OIDC, no stored keys)`,
    ),
  );
  notes.push(
    `AWS access is GitHub OIDC to the role academorix-infra-deploy-${env} in account ${e.account}${id ? ` (${id})` : ""}, region ${e.region ?? "me-central-1"}`,
  );
  return {
    driver: "cdk",
    steps,
    notes,
    checks,
    problems,
    equivalentTo: [
      { file: INFRA, what: `job ${job}: the cdk deploy step` },
      { file: STACKS_SCRIPT, what: "the per-stack cdk diff and cdk deploy" },
    ],
  };
}

export function plan({ unit, doc, env, root, rootDoc }) {
  const e = envOf(doc, env);
  if (!e) throw new Error(`unit ${unit} has no environment ${env}`);
  return planInfra({ doc, env, root, rootDoc });
}

export function explain(args) {
  return toResult(plan(args));
}

export function verifyEquivalence({ root, unit, doc, env, options = {}, rootDoc }) {
  let p;
  try {
    p = plan({ unit, doc, env, root, rootDoc: rootDoc ?? loadRoot(root)?.doc, options });
  } catch (e) {
    return { ok: false, problems: [String(e.message)] };
  }
  return verifyPlan(root, p);
}
