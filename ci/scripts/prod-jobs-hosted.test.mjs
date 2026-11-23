#!/usr/bin/env node
/* ACA-2115 part 1b: production jobs run on GitHub-hosted runners only. Runs the guard over the real
   workflows (no violation), then over small synthetic workflows that must be refused or accepted. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { check, productionCondition } from "./prod-jobs-hosted.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

test("every production job in the repository runs on a GitHub-hosted runner", () => {
  assert.deepEqual(check(join(repo, ".github", "workflows")), []);
});

function run(files) {
  const dir = mkdtempSync(join(tmpdir(), "prod-hosted-"));
  try {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    return check(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const job = (lines) =>
  `on: workflow_dispatch\njobs:\n  j:\n${lines.map((l) => `    ${l}`).join("\n")}\n`;

test("refused: a production job on a runner variable, a self-hosted label or an unrelated condition", () => {
  const bad = {
    "a.yml": job(["environment: production", "runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}"]),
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
    "f.yml": job(["if: inputs.env == 'prod'", "runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}"]),
    "approve-production.yml": job(["runs-on: ${{ vars.APPROVAL_RUNNER || 'ubuntu-latest' }}"]),
    "h.yml": job([
      "environment: staging",
      "runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}",
      "env:",
      "  ENCORE_CLIENT_SECRET: ${{ secrets.ENCORE_CLIENT_SECRET }}",
    ]),
    "s.yml": job([
      "runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}",
      "env:",
      "  SANITY_AUTH_TOKEN: ${{ secrets.SANITY_WRITE_TOKEN }}",
    ]),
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
      "runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}",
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
    "g.yml": `on: workflow_dispatch\njobs:\n  j:\n    environment: desktop-production\n    runs-on: \${{ matrix.os }}\n    strategy:\n      matrix:\n        include:\n          - os: macos-latest\n          - os: academorix-ci\n`,
  };
  const v = run(bad);
  for (const f of Object.keys(bad))
    assert.ok(
      v.some((x) => x.startsWith(`${f} `)),
      `${f} not refused: ${v}`,
    );
});

test("accepted: hosted literals, hosted matrices, and the same-condition production branch", () => {
  const good = {
    "a.yml": job(["environment: production", "runs-on: ubuntu-latest"]),
    "b.yml": job([
      "environment: ${{ inputs.env == 'prod' && 'production' || 'staging' }}",
      "runs-on: ${{ inputs.env == 'prod' && 'ubuntu-latest' || vars.CI_RUNNER || 'ubuntu-latest' }}",
    ]),
    "c.yml": `on: workflow_dispatch\njobs:\n  j:\n    environment: desktop-production\n    runs-on: \${{ matrix.os }}\n    strategy:\n      matrix:\n        include:\n          - os: macos-latest\n          - os: windows-latest\n`,
    "d.yml": job(["environment: staging", "runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}"]),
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

test("productionCondition reads the production branch of an environment expression", () => {
  assert.equal(productionCondition("production"), "always");
  assert.equal(productionCondition("staging"), null);
  assert.equal(productionCondition(undefined), null);
  assert.equal(
    productionCondition("${{ inputs.env == 'prod' && 'production' || 'staging' }}"),
    "inputs.env == 'prod'",
  );
  assert.equal(
    productionCondition(
      "${{ (inputs.channel || 'production') == 'production' && 'desktop-production' || 'desktop-staging' }}",
    ),
    "(inputs.channel || 'production') == 'production'",
  );
});
