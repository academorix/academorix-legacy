#!/usr/bin/env node
/* ACA-2115 part 1b, ACA-2148: production jobs and credential holders run on GitHub-hosted runners only.
   Runs the guard over the real workflows (no violation), then over small synthetic workflows (and
   local composite actions) that must be refused or accepted. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  canon,
  check,
  DEPLOY_CREDENTIAL,
  productionCondition,
  productionOnlyIf,
  SELF_HOSTED_OIDC,
} from "../../src/core/scripts/ci/prod-jobs-hosted.script.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");

test("every production job in the repository runs on a GitHub-hosted runner", () => {
  assert.deepEqual(check(join(repo, ".github", "workflows")), []);
});

/** Writes `files` as workflows and `actions` as local composite actions; returns the violations. */
function run(files, actions = {}) {
  const root = mkdtempSync(join(tmpdir(), "prod-hosted-"));
  try {
    mkdirSync(join(root, "workflows"));
    for (const [name, text] of Object.entries(files))
      writeFileSync(join(root, "workflows", name), text);
    for (const [name, text] of Object.entries(actions)) {
      mkdirSync(join(root, "actions", name), { recursive: true });
      writeFileSync(join(root, "actions", name, "action.yml"), text);
    }
    return check(join(root, "workflows"));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
const indent = (lines, n) => lines.map((l) => `${" ".repeat(n)}${l}`).join("\n");
/** One job `j`, under a workflow whose token is `contents: read` unless `head` says otherwise. */
const job = (lines, head = ["permissions:", "  contents: read"]) =>
  `on: workflow_dispatch\n${head.join("\n")}${head.length ? "\n" : ""}jobs:\n  j:\n${indent(lines, 4)}\n`;
const BOX = "runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}";
const composite = (steps) =>
  `name: x\ndescription: x\nruns:\n  using: composite\n  steps:\n${indent(steps, 4)}\n`;

/** Every file in `files` is named by at least one violation. */
function assertRefused(files, actions) {
  const v = run(files, actions);
  for (const f of Object.keys(files).filter((name) => !name.startsWith("ok-")))
    assert.ok(
      v.some((x) => x.startsWith(`${f} `)),
      `${f} not refused: ${v.join("\n")}`,
    );
  return v;
}

test("refused: a production job on a runner variable, a self-hosted label or an unrelated condition", () => {
  assertRefused({
    "a.yml": job(["environment: production", BOX]),
    "b.yml": job(["environment: mobile-production", "runs-on: academorix-ci"]),
    "c.yml": job(["environment: production", "runs-on: [self-hosted, linux]"]),
    "d.yml": job([
      "environment: ${{ inputs.env == 'prod' && 'production' || 'staging' }}",
      "runs-on: ${{ inputs.other == 'x' && 'ubuntu-latest' || vars.CI_RUNNER }}",
    ]),
    "e.yml": job([
      "runs-on: ${{ vars.CI_TEST_RUNNER }}",
      "steps:",
      "  - run: echo ${{ secrets.PROD_DB_URL }}",
    ]),
    "f.yml": job(["if: inputs.env == 'prod'", BOX]),
    "approve-production.yml": job(["runs-on: ${{ vars.APPROVAL_RUNNER || 'ubuntu-latest' }}"]),
    "h.yml": job([
      "environment: staging",
      BOX,
      "env:",
      "  ENCORE_CLIENT_SECRET: ${{ secrets.ENCORE_CLIENT_SECRET }}",
    ]),
    "s.yml": job([BOX, "env:", "  SANITY_AUTH_TOKEN: ${{ secrets.SANITY_WRITE_TOKEN }}"]),
    "i.yml": job([
      "environment: ${{ inputs.env == 'prod' && 'production' || 'staging' }}",
      "runs-on: ${{ inputs.env == 'prod' && 'ubuntu-latest' || vars.CI_RUNNER || 'ubuntu-latest' }}",
      "steps:",
      "  - uses: aws-actions/configure-aws-credentials@v4",
      "    with:",
      "      role-to-assume: arn:aws:iam::123:role/deploy",
    ]),
    "j.yml": job([
      "environment: staging",
      BOX,
      "steps:",
      "  - uses: google-github-actions/auth@7c6bc770dae815cd3e89ee6cdf493a5fab2cc093",
      "    with:",
      "      workload_identity_provider: ${{ vars.GCP_STAGING_WIF_PROVIDER }}",
      "      service_account: ${{ vars.GCP_STAGING_DEPLOY_SA }}",
    ]),
    "k.yml": job([
      "runs-on: academorix-ci",
      "steps:",
      "  - uses: google-github-actions/auth@7c6bc770dae815cd3e89ee6cdf493a5fab2cc093",
      "    with:",
      "      workload_identity_provider: projects/1/locations/global/workloadIdentityPools/github/providers/x",
      "      service_account: tf-plan@example.iam.gserviceaccount.com",
    ]),
    "g.yml": `on: workflow_dispatch\npermissions: {}\njobs:\n  j:\n    environment: desktop-production\n    runs-on: \${{ matrix.os }}\n    strategy:\n      matrix:\n        include:\n          - os: macos-latest\n          - os: academorix-ci\n`,
  });
});

test("refused (ACA-2148): secrets through the workflow-level env", () => {
  const v = assertRefused({
    "credential.yml": job(
      [BOX, "steps:", "  - run: deploy"],
      ["permissions:", "  contents: read", "env:", "  TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}"],
    ),
    "prod-secret.yml": job(
      [BOX, "steps:", "  - run: migrate"],
      ["permissions:", "  contents: read", "env:", "  DB: ${{ secrets.PROD_DATABASE_URL }}"],
    ),
  });
  assert.ok(v.some((x) => /credential\.yml job j: .*holds secrets\.CLOUDFLARE_API_TOKEN/.test(x)));
});

test("refused (ACA-2148): secrets the job can't name — secrets['X'], toJSON(secrets), secrets[<expr>], inherit", () => {
  const v = assertRefused({
    "bracket.yml": job([BOX, "env:", "  T: ${{ secrets['ENCORE_CLIENT_SECRET'] }}"]),
    "bracket-spaced.yml": job([BOX, "env:", "  T: ${{ secrets [ 'expo_token' ] }}"]),
    "tojson.yml": job([BOX, "env:", "  ALL: ${{ toJSON(secrets) }}"]),
    "dynamic.yml": job([BOX, "env:", "  T: ${{ secrets[inputs.name] }}"]),
    "dynamic-format.yml": job([BOX, "env:", "  T: ${{ secrets[format('{0}_TOKEN', inputs.p)] }}"]),
    "ok-caller.yml": job(["uses: ./.github/workflows/called.yml", "secrets: inherit"]),
    "called.yml": `on: workflow_call\npermissions:\n  contents: read\njobs:\n  k:\n    ${BOX}\n    steps:\n      - run: echo hi\n`,
    "ok-caller-mapped.yml": job([
      "uses: ./.github/workflows/called-mapped.yml",
      "secrets:",
      "  TOKEN: ${{ secrets.ENCORE_CLIENT_SECRET }}",
    ]),
    "called-mapped.yml": `on: workflow_call\npermissions:\n  contents: read\njobs:\n  k:\n    runs-on: academorix-ci\n    steps:\n      - run: echo \${{ secrets.TOKEN }}\n`,
    "external-inherit.yml": job([
      "uses: acme/shared/.github/workflows/deploy.yml@v1",
      "secrets: inherit",
    ]),
  });
  assert.ok(v.some((x) => x.startsWith("bracket.yml job j:") && /ENCORE_CLIENT_SECRET/.test(x)));
  assert.ok(v.some((x) => x.startsWith("tojson.yml job j:") && /every secret/.test(x)));
  assert.ok(
    v.some(
      (x) =>
        x.startsWith("called.yml job k:") &&
        /secrets: inherit handed over by ok-caller\.yml job j/.test(x),
    ),
  );
  assert.ok(
    v.some((x) => x.startsWith("external-inherit.yml job j: calls the external reusable workflow")),
  );
});

test("refused (ACA-2148): OIDC — id-token: write, write-all, no permissions block, vault-secrets, raw token requests", () => {
  assertRefused({
    "job-oidc.yml": job([BOX, "permissions:", "  contents: read", "  id-token: write"]),
    "workflow-oidc.yml": job([BOX], ["permissions:", "  contents: read", "  id-token: write"]),
    "write-all.yml": job([BOX], ["permissions: write-all"]),
    "no-permissions.yml": job([BOX], []),
    "vault.yml": job([
      BOX,
      "steps:",
      "  - uses: ./.github/actions/vault-secrets",
      "    with:",
      "      env-slug: staging",
    ]),
    "raw-request.yml": job([
      BOX,
      "steps:",
      "  - run: |",
      '      curl -H "Authorization: bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" "$ACTIONS_ID_TOKEN_REQUEST_URL"',
    ]),
    "vault-action.yml": job([BOX, "steps:", "  - uses: hashicorp/vault-action@v3"]),
    "ok-caller-oidc.yml": job([
      "uses: ./.github/workflows/called-oidc.yml",
      "permissions:",
      "  contents: read",
      "  id-token: write",
    ]),
    "called-oidc.yml": `on: workflow_call\npermissions:\n  contents: read\njobs:\n  k:\n    ${BOX}\n    steps:\n      - run: echo hi\n`,
    "external-oidc.yml": job([
      "uses: acme/shared/.github/workflows/plan.yml@v1",
      "permissions:",
      "  id-token: write",
    ]),
  });
});

test("refused (ACA-2148): Google / AWS credentials in any case or quoting, credentials_json alone, a bare provider", () => {
  assertRefused({
    "quoted-uses.yml": `on: workflow_dispatch\npermissions:\n  contents: read\njobs:\n  j:\n    ${BOX}\n    steps:\n      - uses: "Google-GitHub-Actions/Auth@v2"\n        with:\n          service_account: sa@example.iam.gserviceaccount.com\n`,
    "single-quoted-uses.yml": `on: workflow_dispatch\npermissions:\n  contents: read\njobs:\n  j:\n    ${BOX}\n    steps:\n      - uses: 'google-github-actions/auth@v2'\n`,
    "credentials-json-only.yml": job([
      BOX,
      "steps:",
      "  - uses: acme/gcloud-login@v1",
      "    with:",
      "      credentials_json: ${{ secrets.GCP_SA_KEY }}",
    ]),
    "bare-provider.yml": job([
      BOX,
      "steps:",
      "  - uses: acme/gcp-login@v1",
      "    with:",
      "      Workload_Identity_Provider: ${{ vars.WIF }}",
    ]),
    "pool-path.yml": job([
      BOX,
      "env:",
      "  PROVIDER: projects/1/locations/global/workloadidentitypools/github/providers/x",
    ]),
    "aws-case.yml": job([BOX, "steps:", "  - uses: AWS-Actions/Configure-AWS-Credentials@v4"]),
    "lowercase-secret.yml": job([BOX, "env:", "  T: ${{ secrets.encore_client_secret }}"]),
  });
});

test("refused (ACA-2148): an environment set by expression or input", () => {
  assertRefused({
    "input.yml": job(["environment: ${{ inputs.target }}", BOX]),
    "variable-object.yml": job([
      "environment:",
      "  name: ${{ vars.DEPLOY_ENV }}",
      "  url: https://x",
      BOX,
    ]),
    "format.yml": job(["environment: ${{ format('{0}-app', inputs.stage) }}", BOX]),
    "interpolated.yml": job(["environment: deploy-${{ inputs.stage }}", BOX]),
    "fallback.yml": job(["environment: ${{ inputs.env == 'dev' && 'dev' || inputs.env }}", BOX]),
    "capitalised.yml": job(["environment: Production", BOX]),
    "two-branches.yml": job([
      "environment: ${{ inputs.a && 'production' || inputs.b && 'eu-production' || 'staging' }}",
      "runs-on: ${{ inputs.a && 'ubuntu-latest' || vars.CI_RUNNER }}",
    ]),
  });
});

test("refused (ACA-2148): a production comparison written the other way round", () => {
  assertRefused({
    "reversed-if.yml": job(["if: \"'prod' == inputs.env\"", BOX]),
    "reversed-if-spaced.yml": job(["if: ${{ 'production'==inputs.env }}", BOX]),
    "reversed-env.yml": job([
      "environment: ${{ 'prod' == inputs.env && 'production' || 'staging' }}",
      "runs-on: ${{ inputs.other == 'prod' && 'ubuntu-latest' || vars.CI_RUNNER }}",
    ]),
  });
});

test("refused (ACA-2148): a credential inside a local composite action, also nested", () => {
  const actions = {
    "cloud-login": composite([
      "- uses: google-github-actions/auth@v2",
      "  with:",
      "    workload_identity_provider: ${{ inputs.provider }}",
    ]),
    outer: composite(["- uses: ./.github/actions/cloud-login"]),
    "aws-login": composite([
      "- uses: aws-actions/configure-aws-credentials@v4",
      "  with:",
      "    role-to-assume: x",
    ]),
  };
  const v = assertRefused(
    {
      "direct.yml": job([BOX, "steps:", "  - uses: ./.github/actions/cloud-login"]),
      "nested.yml": job([BOX, "steps:", "  - uses: ./.github/actions/outer"]),
      "aws.yml": job(["runs-on: academorix-ci", "steps:", "  - uses: ./.github/actions/aws-login"]),
    },
    actions,
  );
  assert.ok(
    v.some((x) => x.startsWith("nested.yml job j:") && /via \.\/\.github\/actions\/outer/.test(x)),
  );
});

test("refused: the ci.yml verify exception covers its turbo-cache token only, and only that job", () => {
  const turbo = '  - run: curl "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=turbo-cache"';
  const oidc = ["permissions:", "  contents: read", "  id-token: write"];
  assertRefused({
    // Same job name, another file.
    "other.yml": `on: push\npermissions:\n  contents: read\njobs:\n  verify:\n    ${BOX}\n${indent([...oidc, "steps:", turbo], 4)}\n`,
    // ci.yml verify asking for another audience, or holding a cloud role as well.
    "ci.yml": `on: push\npermissions:\n  contents: read\njobs:\n  verify:\n    ${BOX}\n${indent([...oidc, "steps:", '  - run: curl "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=sts.amazonaws.com"'], 4)}\n  verify2:\n    ${BOX}\n${indent([...oidc, "steps:", turbo], 4)}\n`,
  });
  const v = run({
    "ci.yml": `on: push\npermissions:\n  contents: read\njobs:\n  verify:\n    ${BOX}\n${indent([...oidc, "steps:", turbo, "  - uses: aws-actions/configure-aws-credentials@v4", "    with:", "      role-to-assume: x"], 4)}\n`,
  });
  assert.equal(v.length, 1, v.join("\n"));
  assert.match(
    v[0],
    /^ci\.yml job verify: .*holds (role-to-assume|aws-actions\/configure-aws-credentials)/i,
  );
  assert.deepEqual(SELF_HOSTED_OIDC, [{ file: "ci.yml", job: "verify", audience: "turbo-cache" }]);
});

test("refused (ACA-2148 review): every external reusable workflow call, even a plain one", () => {
  const v = assertRefused({
    "external-plain.yml": job([
      "uses: acme/shared/.github/workflows/lint.yml@v1",
      "with:",
      "  x: 1",
    ]),
    "external-pinned.yml": job([
      "uses: academorix/shared/.github/workflows/deploy.yml@0123456789abcdef0123456789abcdef01234567",
    ]),
  });
  assert.ok(
    v.every((x) => /calls the external reusable workflow/.test(x)),
    v.join("\n"),
  );
});

test("refused (ACA-2148 review): verify's token exception does not cover a second, looser request", () => {
  const head = `on: push\npermissions:\n  contents: read\njobs:\n  verify:\n    ${BOX}\n    permissions:\n      contents: read\n      id-token: write\n    steps:\n`;
  const turbo = [
    "      - run: |",
    '          if [ -n "${ACTIONS_ID_TOKEN_REQUEST_URL:-}" ]; then',
    '            curl -H "Authorization: bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=turbo-cache"',
    "          fi",
  ].join("\n");
  for (const extra of [
    // The default audience: no audience parameter at all.
    '      - run: |\n          curl -H "Authorization: bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" "$ACTIONS_ID_TOKEN_REQUEST_URL"',
    // A variable audience.
    '      - run: curl "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=$AUD"',
    // turbo-cache followed by a second audience in the same URL.
    '      - run: curl "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=turbo-cache&audience=sts.amazonaws.com"',
    // A prefix of the allowed audience.
    '      - run: curl "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=turbo-cache.evil"',
    // The bearer token used a second time, outside the excused request.
    '      - run: echo "bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" > /tmp/t',
    // The toolkit call.
    "      - uses: actions/github-script@v7\n        with:\n          script: core.getIDToken()",
  ]) {
    const v = run({ "ci.yml": `${head}${turbo}\n${extra}\n` });
    assert.equal(v.length, 1, `${extra}: ${v.join("\n")}`);
    assert.match(v[0], /^ci\.yml job verify: /);
  }
  // A no-audience request alone, without the turbo-cache one, is no excuse either.
  const v = run({
    "ci.yml": `${head}      - run: curl "$ACTIONS_ID_TOKEN_REQUEST_URL"\n`,
  });
  assert.equal(v.length, 1, v.join("\n"));
});

test("refused (ACA-2148 review): a credential in a nested-folder local action", () => {
  const actions = {
    "cloud/login": composite([
      "- uses: aws-actions/configure-aws-credentials@v4",
      "  with:",
      "    role-to-assume: x",
    ]),
    "group/wrap": composite(["- uses: ./.github/actions/cloud/login"]),
  };
  const v = assertRefused(
    {
      "nested-direct.yml": job([BOX, "steps:", "  - uses: ./.github/actions/cloud/login"]),
      "nested-via.yml": job([BOX, "steps:", "  - uses: ./.github/actions/group/wrap/"]),
    },
    actions,
  );
  assert.ok(
    v.some((x) => /via \.\/\.github\/actions\/group\/wrap/.test(x)),
    v.join("\n"),
  );
});

test("accepted: hosted literals, hosted matrices, and the same-condition production branch", () => {
  const good = {
    "a.yml": job(["environment: production", "runs-on: ubuntu-latest"]),
    "b.yml": job([
      "environment: ${{ inputs.env == 'prod' && 'production' || 'staging' }}",
      "runs-on: ${{ inputs.env == 'prod' && 'ubuntu-latest' || vars.CI_RUNNER || 'ubuntu-latest' }}",
    ]),
    "c.yml": `on: workflow_dispatch\npermissions: {}\njobs:\n  j:\n    environment: desktop-production\n    runs-on: \${{ matrix.os }}\n    strategy:\n      matrix:\n        include:\n          - os: macos-latest\n          - os: windows-latest\n`,
    "d.yml": job(["environment: staging", BOX]),
    "e.yml": job(["environment: preview", "runs-on: academorix-ci"]),
    "f.yml": job([
      "runs-on: ubuntu-latest",
      "steps:",
      "  - uses: google-github-actions/auth@7c6bc770dae815cd3e89ee6cdf493a5fab2cc093",
      "    with:",
      "      workload_identity_provider: ${{ vars.GCP_STAGING_WIF_PROVIDER }}",
      "      service_account: ${{ vars.GCP_STAGING_PLAN_SA }}",
    ]),
  };
  assert.deepEqual(run(good), []);
});

test("accepted (ACA-2148): the new rules leave ordinary box jobs and hosted credential holders alone", () => {
  const actions = {
    setup: composite([
      "- shell: bash",
      "  run: pnpm install",
      "  env:",
      "    TOKEN: ${{ inputs.token }}",
    ]),
    "cloud-login": composite(["- uses: google-github-actions/auth@v2"]),
  };
  const good = {
    "hosted-oidc.yml": job(["runs-on: ubuntu-latest", "permissions:", "  id-token: write"]),
    "hosted-write-all.yml": job(["runs-on: ubuntu-latest"], ["permissions: write-all"]),
    "hosted-vault.yml": job([
      "runs-on: ubuntu-latest",
      "permissions:",
      "  id-token: write",
      "steps:",
      "  - uses: ./.github/actions/vault-secrets",
    ]),
    "hosted-composite.yml": job([
      "runs-on: ubuntu-latest",
      "steps:",
      "  - uses: ./.github/actions/cloud-login",
    ]),
    "box-licence.yml": job(
      [
        BOX,
        "steps:",
        "  - uses: ./.github/actions/setup",
        "    with:",
        "      token: ${{ secrets.HEROUI_AUTH_TOKEN }}",
      ],
      ["permissions:", "  contents: read", "env:", "  UNIWIND: ${{ secrets.UNIWIND_AUTH_TOKEN }}"],
    ),
    "box-no-oidc.yml": job([BOX, "permissions:", "  contents: read", "  id-token: none"]),
    "box-empty-permissions.yml": job([BOX], ["permissions: {}"]),
    "box-secrets-words.yml": job([
      "if: ${{ needs.secrets.result == 'success' && !contains(github.event.head_commit.message, 'secrets') }}",
      BOX,
      "steps:",
      "  - name: Vault secrets are not read here",
      "    run: echo ${{ steps.secrets.outputs.ok }}",
    ]),
    "box-env-literals.yml": job([
      "environment: ${{ inputs.env == 'dev' && 'dev' || 'staging' }}",
      BOX,
    ]),
    "reversed-same-condition.yml": job([
      "environment: ${{ 'prod' == inputs.env && 'production' || 'staging' }}",
      "runs-on: ${{ inputs.env == 'prod' && 'ubuntu-latest' || vars.CI_RUNNER }}",
    ]),
    "caller-hosted.yml": job(["uses: ./.github/workflows/called-hosted.yml", "secrets: inherit"]),
    "called-hosted.yml": `on: workflow_call\npermissions:\n  contents: read\njobs:\n  k:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo \${{ secrets.ENCORE_CLIENT_SECRET }}\n`,
    "ci.yml": `on: push\npermissions:\n  contents: read\njobs:\n  verify:\n    ${BOX}\n    permissions:\n      contents: read\n      id-token: write\n    steps:\n      - run: |\n          if [ -n "\${ACTIONS_ID_TOKEN_REQUEST_URL:-}" ]; then\n            curl -fsS -H "Authorization: bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" \\\n              "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=turbo-cache" | jq -r '.value // empty'\n          fi\n`,
  };
  assert.deepEqual(run(good, actions), []);
});

test("productionCondition reads the production branch of an environment expression", () => {
  assert.equal(productionCondition("production"), "always");
  assert.equal(productionCondition("Production"), "always");
  assert.equal(productionCondition("staging"), null);
  assert.equal(productionCondition(undefined), null);
  assert.equal(
    productionCondition("${{ inputs.env == 'prod' && 'production' || 'staging' }}"),
    "inputs.env == 'prod'",
  );
  assert.equal(
    productionCondition("${{ 'prod' == inputs.env && 'production' || 'staging' }}"),
    "inputs.env == 'prod'",
  );
  assert.equal(
    productionCondition(
      "${{ (inputs.channel || 'production') == 'production' && 'desktop-production' || 'desktop-staging' }}",
    ),
    "(inputs.channel || 'production') == 'production'",
  );
  // backend.yml's deploy: one production branch, every other value a literal.
  assert.equal(
    productionCondition(
      "${{ inputs.env == 'prod' && 'production' || (inputs.env || (github.ref == 'refs/heads/integrate/launch' && 'dev' || 'staging')) == 'dev' && 'dev' || 'staging' }}",
    ),
    "inputs.env == 'prod'",
  );
  // frontends.yml's deploy: the fallback is the input itself, so production on any path.
  assert.equal(
    productionCondition(
      "${{ inputs.env == 'prod' && 'production' || (inputs.env || (github.ref == 'refs/heads/integrate/launch' && 'dev' || 'staging')) }}",
    ),
    "always",
  );
  assert.equal(productionCondition("${{ inputs.target }}"), "always");
  assert.equal(productionCondition({ name: "${{ vars.DEPLOY_ENV }}" }), "always");
  assert.equal(productionCondition("deploy-${{ inputs.stage }}"), "always");
  assert.equal(productionCondition("${{ inputs.env == 'dev' && 'dev' || 'staging' }}"), null);
});

test("productionOnlyIf and canon read a comparison either way round", () => {
  assert.equal(productionOnlyIf("inputs.env == 'prod'"), true);
  assert.equal(productionOnlyIf("'prod' == inputs.env"), true);
  assert.equal(productionOnlyIf("${{ 'production'==github.event.inputs.env }}"), true);
  assert.equal(productionOnlyIf("inputs.env == 'staging'"), false);
  assert.equal(productionOnlyIf(undefined), false);
  assert.equal(canon("'prod'  ==  inputs.env"), "inputs.env == 'prod'");
});

test("DEPLOY_CREDENTIAL is case-blind and knows every Google and AWS spelling", () => {
  for (const s of [
    "secrets.ENCORE_CLIENT_ID",
    "secrets.expo_token",
    "Google-GitHub-Actions/Auth@v2",
    "WORKLOAD_IDENTITY_PROVIDER",
    "projects/1/locations/global/WorkloadIdentityPools/p",
    "credentials_json",
    "aws-actions/configure-aws-credentials@v4",
  ])
    assert.ok(DEPLOY_CREDENTIAL.test(s), s);
  for (const s of [
    "secrets.HEROUI_AUTH_TOKEN",
    "vars.AWS_ACCOUNT_ID",
    "google-github-actions/setup-gcloud@v2",
  ])
    assert.ok(!DEPLOY_CREDENTIAL.test(s), s);
});
