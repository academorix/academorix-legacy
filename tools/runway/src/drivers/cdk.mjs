// Driver `cdk` (AWS CDK apps and the container that has one): the dry-run of what deploys the stacks, never running anything.
// Imported by tools/runway/src/explain.mjs (`node tools/runway/bin/runway.mjs explain infra-platform --env production`).
//
//   infra-platform  .github/workflows/infra-platform.yml: infra/platform/scripts/ci-context.sh, then
//                   infra/platform/scripts/deploy-stacks.sh <stacks> -- "${CTX[@]}" (which runs cdk diff and cdk deploy per stack)
//   video-analysis  .github/workflows/video-worker.yml: the image build (staging) or promotion (production), then
//                   infra/video-analysis/scripts/ci-context.sh and `cdk diff` / `cdk deploy` of the one stack
// The stack names come from the unit's environment `target`; each command is asserted to be written in the workflow (and the
// stack names in it), and the AWS account in the workflow's default is compared with the root file's account.
//
//   explain({ unit, doc, env, root, rootDoc, options }) -> { driver, commands, notes, equivalentTo }
//   verifyEquivalence({ root, unit, doc, env, options }) -> { ok, problems }

import { loadRoot } from "../../../../ci/scripts/runway-lib.mjs";
import {
  envOf,
  fromTemplate,
  literal,
  proof,
  readText,
  stackNames,
  toResult,
  verifyPlan,
  workflowNamed,
} from "./common.mjs";

const INFRA = ".github/workflows/infra-platform.yml";
const VIDEO = ".github/workflows/video-worker.yml";
const STACKS_SCRIPT = "infra/platform/scripts/deploy-stacks.sh";

const CTX_LINES = ["infra/platform/scripts/ci-context.sh > ctx.txt", "mapfile -t CTX < ctx.txt"];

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
          template: null,
          call: `infra/platform/scripts/deploy-stacks.sh ${stacks.join(" ")} -- "\${CTX[@]}"`,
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
    steps.push(
      literal(list.call, [
        proof(INFRA, list.call, "the production stack list and the deploy-stacks.sh call"),
      ]),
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

function planVideo({ doc, env, root }) {
  const e = envOf(doc, env);
  const problems = [...workflowNamed(doc, "video-worker.yml")];
  const notes = [];
  const checks = [];
  const steps = [];
  const stage = env;
  if (!["staging", "production"].includes(env)) {
    problems.push(`video-worker.yml deploys staging and production only, not ${env}`);
    return { driver: "cdk", steps, notes, checks, problems, equivalentTo: [] };
  }
  const stack = stackNames(e.target)[0];
  const ecr = /ECR\s+(\S+)/.exec(e.target ?? "")?.[1];
  if (!stack) problems.push(`the ${env} environment's target names no stack: ${e.target}`);
  if (!ecr) problems.push(`the ${env} environment's target names no ECR repository: ${e.target}`);
  const cdk = "pnpm --filter @academorix/infra-video-analysis exec cdk";
  const vars = { CDK: cdk };
  const ciContext = `infra/video-analysis/scripts/ci-context.sh worker ${stage} > ctx.txt`;
  const common = proof(VIDEO, `CDK: ${cdk}`, "the CDK command");
  if (env === "staging") {
    steps.push(
      literal(
        `docker buildx build --target runtime --provenance=false --push -t <registry>/${ecr}:<sha> workers/video-analysis`,
        [
          proof(
            VIDEO,
            `IMAGE: \${{ steps.ecr.outputs.registry }}/${ecr}:\${{ github.sha }}`,
            "the image name (tag = commit sha)",
          ),
          proof(
            VIDEO,
            'docker buildx build --target runtime --provenance=false --push -t "$IMAGE" workers/video-analysis',
            "the image build",
          ),
        ],
      ),
    );
    notes.push(
      "the image job runs on a push to main or workflow_dispatch env=staging, in the Environment staging, and skips while VIDEO_CI_ROLE_ARN is unset; tags are immutable (an existing sha tag is not rebuilt)",
    );
  } else {
    steps.push(
      literal(
        `docker pull <registry>/academorix-video-worker-staging:<sha> && docker tag <registry>/academorix-video-worker-staging:<sha> <registry>/${ecr}:<sha> && docker push <registry>/${ecr}:<sha>`,
        [
          proof(
            VIDEO,
            'src="$REGISTRY/academorix-video-worker-staging:$GITHUB_SHA"',
            "the staging image",
          ),
          proof(VIDEO, `dst="$REGISTRY/${ecr}:$GITHUB_SHA"`, "the production image name"),
          proof(
            VIDEO,
            'docker pull "$src" && docker tag "$src" "$dst" && docker push "$dst"',
            "the promotion",
          ),
        ],
      ),
    );
    notes.push(
      "production promotes the staging image of the same commit (never rebuilt) after approve-production, from workflow_dispatch env=prod on main, in the Environment production",
    );
    checks.push(
      proof(
        VIDEO,
        "uses: ./.github/workflows/approve-production.yml",
        "approve-production precedes the production job",
      ),
    );
  }
  steps.push(
    literal(ciContext, [proof(VIDEO, ciContext, "the CDK context step")]),
    literal("mapfile -t CTX < ctx.txt", [
      proof(VIDEO, "mapfile -t CTX < ctx.txt", "the context array"),
    ]),
    fromTemplate({
      template: `$CDK diff ${stack} "\${CTX[@]}"`,
      vars,
      file: VIDEO,
      what: "the cdk diff",
      also: [common],
    }),
    fromTemplate({
      template: `$CDK deploy ${stack} "\${CTX[@]}" --require-approval never`,
      vars,
      file: VIDEO,
      what: "the cdk deploy",
      also: [common],
    }),
  );
  const script = readText(root, "infra/video-analysis/scripts/ci-context.sh");
  if (script === null) problems.push("infra/video-analysis/scripts/ci-context.sh: not found");
  else if (!/worker\s+<stage>/.test(script))
    problems.push(
      "infra/video-analysis/scripts/ci-context.sh: no `worker <stage>` mode documented",
    );
  notes.push(
    "AWS access is GitHub OIDC with the role in the Environment secret VIDEO_CI_ROLE_ARN (name only)",
  );
  return {
    driver: "cdk",
    steps,
    notes,
    checks,
    problems,
    equivalentTo: [
      {
        file: VIDEO,
        what: `jobs ${env === "staging" ? "image and deploy-staging" : "deploy-production"}`,
      },
      { file: "infra/video-analysis/scripts/ci-context.sh", what: "the worker context" },
    ],
  };
}

export function plan({ unit, doc, env, root, rootDoc }) {
  const e = envOf(doc, env);
  if (!e) throw new Error(`unit ${unit} has no environment ${env}`);
  const script = (doc.legacy?.deploy ?? doc.deploy ?? {}).script ?? "";
  if (script.startsWith("infra/video-analysis/")) return planVideo({ doc, env, root, rootDoc });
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
