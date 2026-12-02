// Driver `encore` (the Encore backend): the dry-run of backend.yml's two stages, never running anything.
// Imported by packages/academorix/cli/src/core/runway/src/functions/explain.function.mjs (`node packages/academorix/cli/bin/academorix.mjs runway explain backend --env <env>`).
//
//   1. test selection: `node packages/academorix/cli/bin/academorix.mjs ci encore-affected --github-output ...` as the `changes` job calls it, then the shard
//      command of the `test` job (`encore test`, in services/);
//   2. rollout: the Encore API calls of the `deploy` job (OAuth token, POST .../rollouts with skip_tests, the poll), then
//      packages/academorix/cli/src/core/scripts/deploy/wait-for-revision.sh and packages/academorix/cli/src/core/scripts/deploy/provider-smoke.script.mjs where the job runs them (and the dev seed).
// The Encore environment comes from the unit's environment (staging, prod, or the AWS variants staging-aws / production-aws, which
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
  toResult,
  verifyPlan,
  workflowNamed,
} from "./common.function.mjs";

const WORKFLOW = ".github/workflows/backend.yml";
const APP = "academorix-xt52";

/** Per environment key: the GitHub-side environment word, the Encore environment and where the rollout is asserted. */
const ENVIRONMENTS = {
  dev: { deployTarget: "dev", encoreEnv: "<DEV_ENCORE_ENV>", branch: "integrate/launch" },
  staging: { deployTarget: "staging", encoreEnv: "staging", branch: "main" },
  "staging-aws": { deployTarget: "staging-aws", encoreEnv: "staging-aws", branch: "main" },
  production: { deployTarget: "prod", encoreEnv: "prod", branch: null },
  "production-aws": { deployTarget: "prod", encoreEnv: "production-aws", branch: null },
};

/** The text of the Plan step's `plan()` helper that every test-selection command goes through. */
const PLAN_HELPER =
  'plan() { node packages/academorix/cli/bin/academorix.mjs ci encore-affected --github-output "$@"; }';

/** Where each rollout-time command is written, as the workflow writes it (the multi-line curl, then the jq that reads its body). */
const TOKEN_CALL = `resp=$(curl -sS -X POST "$api/api/oauth/token" -w '\\n%{http_code}' \\
  --data-urlencode "grant_type=client_credentials" \\
  --data-urlencode "client_id=$ENCORE_CLIENT_ID" \\
  --data-urlencode "client_secret=$ENCORE_CLIENT_SECRET")`;
const TOKEN_READ = 'token=$(jq -r .access_token <<<"$body")';
const ROLLOUT_CALL = `resp=$(curl -sS -X POST "$api/api/apps/$ENCORE_APP/envs/$ENCORE_ENV/rollouts" -w '\\n%{http_code}' \\
  -H "Authorization: Bearer $token" -H "Content-Type: application/json" \\
  -d "{\\"sha\\":\\"$SHA\\",\\"skip_tests\\":true}")`;
const ROLLOUT_READ = 'rollout=$(jq -r ".data.id // .id" <<<"$body")';
const POLL_CALL =
  'r=$(curl -fsS "$api/api/apps/$ENCORE_APP/rollouts/$rollout" -H "Authorization: Bearer $token" | jq ".data // .")';
const WAIT_CALL =
  'node packages/academorix/cli/bin/academorix.mjs deploy wait-for-revision "$HEALTH_URL" "$SHA" 600 10';
const SMOKE_CALL =
  'API_URL="$API_URL" node packages/academorix/cli/bin/academorix.mjs deploy provider-smoke';
const SEED_CALL = "node packages/academorix/cli/bin/academorix.mjs deploy seed-env dev --no-wait";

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
    literal(
      `node packages/academorix/cli/bin/academorix.mjs ci encore-affected --github-output${flags}`,
      [planDef, proof(WORKFLOW, call, what)],
    );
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
      "cd services && VITEST_SHARD=<matrix.part, else shard/shards> encore test <ENCORE_TEST_FILES; empty in full mode>",
    evidence: [
      proof(WORKFLOW, "working-directory: services", "the shard step runs in services/"),
      proof(
        WORKFLOW,
        "VITEST_SHARD: ${{ matrix.part || format('{0}/{1}', matrix.shard, strategy.job-total) }}",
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
      also: [proof(WORKFLOW, TOKEN_READ, "the access token read from the token response")],
    }),
    fromTemplate({
      template: ROLLOUT_CALL,
      vars,
      file: WORKFLOW,
      what: "the rollout call",
      also: [proof(WORKFLOW, ROLLOUT_READ, "the rollout id read from the rollout response")],
    }),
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
  if (e.deployTarget === "staging" || e.deployTarget === "staging-aws") {
    const apiUrl =
      e.deployTarget === "staging-aws"
        ? `https://${encoreEnv}-academorix-xt52.encr.app`
        : encoreEnv === "staging"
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
            'if [ "$DEPLOY_TARGET" = staging-aws ]; then API_URL="https://$ENCORE_ENV-academorix-xt52.encr.app"',
            "the API URL of a manual staging-aws run (Encore's own URL)",
          ),
          proof(
            WORKFLOW,
            'if [ "$ENCORE_ENV" != staging ]; then API_URL=https://api.academorix.online',
            "the staging-aws API URL",
          ),
          proof(
            WORKFLOW,
            "if: steps.guard.outputs.ok == 'true' && (env.DEPLOY_TARGET == 'staging' || env.DEPLOY_TARGET == 'staging-aws')",
            "the smoke test runs for staging and staging-aws only",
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

export function plan({ unit, doc, env, options = {} }) {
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
    proof(
      "packages/academorix/cli/src/core/scripts/ci/encore-affected.script.mjs",
      'opt("--full")',
      "the --full flag",
    ),
    proof(
      "packages/academorix/cli/src/core/scripts/ci/encore-affected.script.mjs",
      'opt("--full-unless-notes")',
      "the --full-unless-notes flag",
    ),
    proof(
      "packages/academorix/cli/src/core/scripts/ci/encore-affected.script.mjs",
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
        proof(
          WORKFLOW,
          "production-aws|production-gcp) ;;",
          "production is production-aws or production-gcp only",
        ),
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
        "production-aws is reached when the repository variable PROD_ENCORE_ENV=production-aws is set; the commands are the same, only ENCORE_ENV changes",
      );
    // No deployment by hand (owner rule, 18 Nov): staging-aws is reached through backend.yml only, never by a script call.
    if (env === "staging-aws")
      notes.push(
        "staging-aws is reached two ways, both through backend.yml: after #968 a manual run env=staging-aws (the environment alone), or the staging run when the repository variable STAGING_ENCORE_ENV=staging-aws is set; the commands are the same, only ENCORE_ENV changes",
      );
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
        file: "packages/academorix/cli/src/core/scripts/ci/encore-affected.script.mjs",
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
