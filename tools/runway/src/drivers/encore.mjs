// Driver `encore` (the Encore backend): the dry-run of backend.yml's two stages, never running anything.
// Imported by tools/runway/src/explain.mjs (`node tools/runway/bin/runway.mjs explain backend --env <env>`).
//
//   1. test selection: `node ci/scripts/encore-affected.mjs --github-output ...` as the `changes` job calls it, then the shard
//      command of the `test` job (`encore test`, in services/);
//   2. rollout: the Encore API calls of the `deploy` job (OAuth token, POST .../rollouts with skip_tests, the poll), then
//      tools/scripts/wait-for-revision.sh and tools/scripts/provider-smoke.mjs where the job runs them (and the dev seed).
// The Encore environment comes from the unit's environment (staging, prod, or the AWS variants staging-aws / prod-aws, which
// backend.yml reaches through the repository variables STAGING_ENCORE_ENV / PROD_ENCORE_ENV). Every command is read from
// .github/workflows/backend.yml and asserted to be written there.
//
//   explain({ unit, doc, env, root, rootDoc, options }) -> { driver, commands, notes, equivalentTo }
//   verifyEquivalence({ root, unit, doc, env, options }) -> { ok, problems }

import {
  envOf,
  fromTemplate,
  literal,
  proof,
  readText,
  toResult,
  verifyPlan,
  workflowNamed,
} from "./common.mjs";

const WORKFLOW = ".github/workflows/backend.yml";
const DEPLOY_SCRIPT = "tools/scripts/deploy-backend.sh";
const APP = "academorix-xt52";

/** Per environment key: the GitHub-side environment word, the Encore environment and where the rollout is asserted. */
const ENVIRONMENTS = {
  dev: { deployTarget: "dev", encoreEnv: "<DEV_ENCORE_ENV>", branch: "integrate/launch" },
  staging: { deployTarget: "staging", encoreEnv: "staging", branch: "main" },
  "staging-aws": { deployTarget: "staging", encoreEnv: "staging-aws", branch: "main" },
  production: { deployTarget: "prod", encoreEnv: "prod", branch: null },
  "production-aws": { deployTarget: "prod", encoreEnv: "prod-aws", branch: null },
};

/** The text of the Plan step's `plan()` helper that every test-selection command goes through. */
const PLAN_HELPER = 'plan() { node ci/scripts/encore-affected.mjs --github-output "$@"; }';

/** Where each rollout-time command is written, as the workflow writes it. */
const TOKEN_CALL =
  'token=$(curl -fsS -X POST "$api/api/oauth/token" --data-urlencode "client_id=$ENCORE_CLIENT_ID" --data-urlencode "client_secret=$ENCORE_CLIENT_SECRET" | jq -r .access_token)';
const ROLLOUT_CALL =
  'rollout=$(curl -fsS -X POST "$api/api/apps/$ENCORE_APP/envs/$ENCORE_ENV/rollouts" -H "Authorization: Bearer $token" -H "Content-Type: application/json" -d "{\\"sha\\":\\"$SHA\\",\\"skip_tests\\":true}" | jq -r ".data.id // .id")';
const POLL_CALL =
  'r=$(curl -fsS "$api/api/apps/$ENCORE_APP/rollouts/$rollout" -H "Authorization: Bearer $token" | jq ".data // .")';
const WAIT_CALL = 'bash tools/scripts/wait-for-revision.sh "$HEALTH_URL" "$SHA" 600 10';
const SMOKE_CALL = 'API_URL="$API_URL" node tools/scripts/provider-smoke.mjs';
const SEED_CALL = "bash tools/scripts/seed-env.sh dev --no-wait";

/** The health URL backend.yml builds for an Encore environment and its GitHub-side word. */
function healthUrl(deployTarget, encoreEnv) {
  if (deployTarget === "prod" && encoreEnv === "prod") return "https://api.academorix.com/health";
  if (encoreEnv === "staging") return "https://staging.api.academorix.com/health";
  return `https://${encoreEnv}-academorix-xt52.encr.app/health`;
}

/** The test-selection commands (stage 1) with their evidence. */
function testSteps({ env, options }) {
  const steps = [];
  const planDef = proof(WORKFLOW, PLAN_HELPER, "the plan() helper of the Plan step");
  const e = ENVIRONMENTS[env];
  const selection = (flags, call, what) =>
    literal(`node ci/scripts/encore-affected.mjs --github-output${flags}`, [
      planDef,
      proof(WORKFLOW, call, what),
    ]);
  if (env === "preview") {
    const n = options.pr ?? "<N>";
    steps.push(
      selection(
        "",
        "else plan fi ;;",
        `a pull request into integrate/** selects the affected tests (pr${n})`,
      ),
      selection(
        ' --full-unless-notes "pull request into main"',
        'plan --full-unless-notes "pull request into main"',
        "a pull request into main runs the full suite unless only notes changed",
      ),
    );
  } else if (e.branch) {
    // A push to the branch; the manual run is the same selection with another reason.
    steps.push(
      selection(
        ` --full "push to ${e.branch}"`,
        'plan --full "push to $GITHUB_REF_NAME"',
        `a push to ${e.branch} runs the full suite`,
      ),
    );
  } else {
    steps.push(
      selection(
        ' --full "manual run"',
        'plan --full "manual run"',
        "a manual run (workflow_dispatch) runs the full suite",
      ),
    );
  }
  steps.push({
    command: 'cd services && sed -i -E \'s/"id":[[:space:]]*"[^"]*"/"id": ""/\' encore.app',
    evidence: [
      proof(WORKFLOW, "working-directory: services", "the shard step runs in services/"),
      proof(
        WORKFLOW,
        'sed -i -E \'s/"id":[[:space:]]*"[^"]*"/"id": ""/\' encore.app',
        "the app id is blanked for the test run",
      ),
    ],
  });
  steps.push({
    command:
      "cd services && VITEST_SHARD=<shard>/<shards> encore test <ENCORE_TEST_FILES; empty in full mode>",
    evidence: [
      proof(WORKFLOW, "working-directory: services", "the shard step runs in services/"),
      proof(
        WORKFLOW,
        "VITEST_SHARD: ${{ matrix.shard }}/${{ strategy.job-total }}",
        "the shard variable",
      ),
      proof(WORKFLOW, 'encore test "${files[@]}"', "the encore test call"),
    ],
  });
  return steps;
}

/** The rollout commands (stage 2) with their evidence. */
function rolloutSteps({ env, sha }) {
  const e = ENVIRONMENTS[env];
  const encoreEnv = e.encoreEnv;
  const health = healthUrl(e.deployTarget, encoreEnv);
  const vars = {
    api: "https://api.encore.dev",
    ENCORE_APP: APP,
    ENCORE_ENV: encoreEnv,
    SHA: sha,
    HEALTH_URL: health,
  };
  const steps = [
    fromTemplate({
      template: TOKEN_CALL,
      vars,
      file: WORKFLOW,
      what: "the Encore OAuth token request",
    }),
    fromTemplate({ template: ROLLOUT_CALL, vars, file: WORKFLOW, what: "the rollout call" }),
    fromTemplate({ template: POLL_CALL, vars, file: WORKFLOW, what: "the rollout poll" }),
    fromTemplate({
      template: WAIT_CALL,
      vars,
      file: WORKFLOW,
      what: "the revision wait (only when Encore reports the deployment not yet serving)",
      also: [
        proof(WORKFLOW, "ENCORE_APP: academorix-xt52", "the app id"),
        proof(WORKFLOW, "'https://api.academorix.com/health'", "the production health URL"),
        proof(WORKFLOW, "'https://staging.api.academorix.com/health'", "the staging health URL"),
        proof(
          WORKFLOW,
          "'https://{0}-academorix-xt52.encr.app/health'",
          "the health URL of any other environment",
        ),
      ],
    }),
  ];
  if (e.deployTarget === "staging") {
    const apiUrl =
      encoreEnv === "staging"
        ? "https://staging.api.academorix.com"
        : "https://api.academorix.online";
    steps.push(
      fromTemplate({
        template: SMOKE_CALL,
        vars: { API_URL: apiUrl },
        file: WORKFLOW,
        what: "the provider smoke test (staging)",
        also: [
          proof(
            WORKFLOW,
            'if [ "$ENCORE_ENV" != staging ]; then API_URL=https://api.academorix.online',
            "the staging-aws API URL",
          ),
          proof(
            WORKFLOW,
            "if: steps.guard.outputs.ok == 'true' && env.DEPLOY_TARGET == 'staging'",
            "the smoke test runs for staging only",
          ),
        ],
      }),
    );
  }
  if (e.deployTarget === "dev")
    steps.push(
      literal(SEED_CALL, [proof(WORKFLOW, SEED_CALL, "the demo seed after a dev rollout")]),
    );
  return steps;
}

/** The workflow expression that yields the Encore environment (asserted for each environment). */
const ENV_EXPRESSION = {
  dev: "(vars.DEV_ENCORE_ENV || 'dev-not-set')",
  staging: "(vars.STAGING_ENCORE_ENV || 'staging')",
  "staging-aws": "(vars.STAGING_ENCORE_ENV || 'staging')",
  production: "(vars.PROD_ENCORE_ENV || 'prod')",
  "production-aws": "(vars.PROD_ENCORE_ENV || 'prod')",
};

export function plan({ unit, doc, env, root, options = {} }) {
  const e = envOf(doc, env);
  if (!e) throw new Error(`unit ${unit} has no environment ${env}`);
  const facts = ENVIRONMENTS[env] ?? (env === "preview" ? {} : null);
  const problems = [...workflowNamed(doc, "backend.yml")];
  const notes = [];
  const checks = [];
  if (!facts) {
    problems.push(`backend.yml has no rollout for ${env}`);
    return { driver: "encore", steps: [], notes, checks, problems, equivalentTo: [] };
  }
  const sha = options.sha ?? "<sha>";
  // The selection script must still know the flags the workflow passes.
  checks.push(
    proof("ci/scripts/encore-affected.mjs", 'opt("--full")', "the --full flag"),
    proof(
      "ci/scripts/encore-affected.mjs",
      'opt("--full-unless-notes")',
      "the --full-unless-notes flag",
    ),
    proof(
      "ci/scripts/encore-affected.mjs",
      'argv.includes("--github-output")',
      "the --github-output flag",
    ),
  );
  let steps = testSteps({ env, options });

  if (env === "preview") {
    notes.push(
      "commands 1 and 2 are the selection for a pull request into integrate/** and into main",
      "the preview API (Encore env pr<N>) is made by Encore's own GitHub integration; backend.yml only tests the pull request, it rolls nothing out",
    );
  } else {
    steps = [...steps, ...rolloutSteps({ env, sha })];
    checks.push(proof(WORKFLOW, ENV_EXPRESSION[env], `ENCORE_ENV can be ${facts.encoreEnv}`));
    if (facts.deployTarget === "prod") {
      checks.push(
        proof(WORKFLOW, "prod|prod-aws) ;;", "production is prod or prod-aws only"),
        proof(
          WORKFLOW,
          "if: github.event_name == 'workflow_dispatch' && inputs.env == 'prod'",
          "approve-production gates a prod run",
        ),
      );
      notes.push(
        "production runs only from workflow_dispatch env=prod on main, in the GitHub Environment production, after approve-production (a rollback passes the full commit sha and skips the tests)",
      );
    } else if (facts.deployTarget === "dev") {
      notes.push(
        "dev: the Encore environment is the repository variable DEV_ENCORE_ENV (never staging or prod); the dev job skips while it is unset",
      );
    } else {
      notes.push(
        "staging also runs on a manual run (workflow_dispatch env=staging); a deploy-only run (skip-tests or sha) skips the test stage",
      );
    }
    if (env === "production-aws")
      notes.push(
        "production-aws is reached when the repository variable PROD_ENCORE_ENV=prod-aws is set; the commands are the same, only ENCORE_ENV changes",
      );
    if (env === "staging-aws") {
      // #968: staging-aws is also a target of its own, by a manual run (workflow_dispatch env=staging-aws, no
      // STAGING_ENCORE_ENV) and by hand through deploy-backend.sh. The last command is that by-hand call.
      steps = [...steps, literal(`bash tools/scripts/deploy-backend.sh staging-aws ${sha}`, [])];
      notes.push(
        "staging-aws is reached two ways: after #968, a manual run env=staging-aws of backend.yml (the environment alone), or the staging run when the repository variable STAGING_ENCORE_ENV=staging-aws is set; the commands are the same, only ENCORE_ENV changes",
        "the last command is the by-hand rollout of staging-aws (tools/scripts/deploy-backend.sh <env> <sha>)",
      );
      const script = root ? readText(root, DEPLOY_SCRIPT) : null;
      if (script !== null && !script.includes("staging-aws"))
        notes.push(
          `${DEPLOY_SCRIPT} in this tree knows staging and prod only: its staging-aws target arrives with #968, so the last command is not runnable here yet (not verified)`,
        );
    }
    if (e.state === "legacy")
      notes.push(`${env} is a legacy path${e.endsWhen ? `, ends when ${e.endsWhen}` : ""}`);
    notes.push(
      "the rollout needs ENCORE_CLIENT_ID and ENCORE_CLIENT_SECRET from the job's GitHub Environment (names only; nothing printed here is a secret value)",
    );
    if (sha === "<sha>")
      notes.push(
        "<sha> is the commit being rolled out (github.sha, or the sha input of a rollback)",
      );
  }
  return {
    driver: "encore",
    steps,
    notes,
    checks,
    problems,
    equivalentTo: [
      { file: WORKFLOW, what: "the changes job's Plan step and the test job's shard step" },
      ...(env === "preview"
        ? []
        : [
            {
              file: WORKFLOW,
              what: "the deploy job's rollout step, provider smoke test and dev seed",
            },
          ]),
      {
        file: "ci/scripts/encore-affected.mjs",
        what: "the test selection (--full, --full-unless-notes, --github-output)",
      },
    ],
  };
}

export function explain(args) {
  return toResult(plan(args));
}

export function verifyEquivalence({ root, unit, doc, env, options = {} }) {
  let p;
  try {
    p = plan({ unit, doc, env, root, options });
  } catch (e) {
    return { ok: false, problems: [String(e.message)] };
  }
  return verifyPlan(root, p);
}
