// Academorix file contract:
// Purpose: pins .github/workflows/selfhost-release.yml, the one-click production release of the Plan B self-hosted backend (ACA-3137; owner yes FIG-88, 3 Dec; infra/selfhost/RUNBOOK-PROD.md §4b): dispatch only; Environment production; id-token write on the release job and nothing else; the OIDC subject and audience the release role trusts match the job; the region choice and the interim EU guard; the box gate and the approval; the order build → snapshot → migrate → tag → restart → smoke, and the automatic rollback when anything after the tag move fails; no secret read or printed.
// Boundary: reads the workflow, infra/selfhost/src/config.ts and infra/selfhost/smoke.sh as text; runs the guard step and the release helper in bash with fake aws / sleep / smoke on PATH. No network, no AWS, no GitHub.
// Runtime: node --test
// Governing contract: infra/selfhost/RUNBOOK-PROD.md §4b
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const FILE = join(repo, ".github", "workflows", "selfhost-release.yml");
const text = readFileSync(FILE, "utf8");
const wf = parse(text);
const jobs = wf.jobs;
const release = jobs.release;
const steps = release.steps;
const config = readFileSync(join(repo, "infra", "selfhost", "src", "config.ts"), "utf8");
const bash = spawnSync("bash", ["-c", "command -v bash"], { encoding: "utf8" }).stdout.trim();
const tmp = mkdtempSync(join(tmpdir(), "selfhost-release-test-"));
after(() => rmSync(tmp, { recursive: true, force: true }));

const SHA = "0123456789abcdef0123456789abcdef01234567";
const stepIndex = (id) => steps.findIndex((s) => s.id === id);
const stepById = (id) => steps.find((s) => s.id === id);
const usesIndex = (prefix) => steps.findIndex((s) => String(s.uses ?? "").startsWith(prefix));

/** A string constant of infra/selfhost/src/config.ts, read as text (`key: "value"` inside RELEASE). */
const releaseField = (key) => {
  const block = /export const RELEASE = \{([\s\S]*?)\} as const;/.exec(config)?.[1] ?? "";
  return new RegExp(`\\n\\s+${key}: "([^"]+)"`).exec(block)?.[1];
};

test("dispatch only: nothing on a push, a pull request, a schedule or another workflow", () => {
  assert.deepEqual(Object.keys(wf.on), ["workflow_dispatch"]);
  for (const e of [
    "push",
    "pull_request",
    "pull_request_target",
    "schedule",
    "workflow_call",
    "workflow_run",
  ])
    assert.ok(!(e in wf.on), e);
});

test("inputs: a required sha, the region choice, interim_eu off by default", () => {
  const i = wf.on.workflow_dispatch.inputs;
  assert.deepEqual(Object.keys(i).sort(), ["interim_eu", "region", "sha"]);
  assert.equal(i.sha.required, true);
  assert.equal(i.sha.type, "string");
  assert.equal(i.region.type, "choice");
  assert.deepEqual(i.region.options, ["me-central-1", "me-south-1", "eu-south-1", "eu-west-3"]);
  assert.ok(
    ["me-central-1", "me-south-1"].includes(i.region.default),
    "the default is a GCC region",
  );
  assert.equal(i.interim_eu.type, "boolean");
  assert.equal(i.interim_eu.default, false);
});

test("two releases never overlap", () => {
  assert.equal(wf.concurrency.group, "selfhost-release-production");
  assert.equal(wf.concurrency["cancel-in-progress"], false);
});

test("permissions: none at the top; id-token write on the release job only, with contents read and nothing else", () => {
  assert.deepEqual(wf.permissions, {});
  assert.deepEqual(release.permissions, { "id-token": "write", contents: "read" });
  for (const [id, job] of Object.entries(jobs)) {
    if (id === "release") continue;
    assert.notEqual(job.permissions?.["id-token"], "write", `${id} holds id-token: write`);
  }
  assert.deepEqual(jobs.guard.permissions, { contents: "read" });
  assert.deepEqual(jobs["box-gate"].permissions, { contents: "read", statuses: "read" });
  assert.deepEqual(jobs["approve-production"].permissions, { contents: "read", issues: "write" });
});

test("the release job: Environment production, the deploy runner line, the guard, the approval and the box gate on the sha", () => {
  assert.equal(release.environment, "production");
  assert.equal(release["runs-on"], "${{ needs.box-gate.outputs.deploy-runner }}");
  assert.deepEqual([...release.needs].sort(), ["approve-production", "box-gate", "guard"]);
  assert.equal(release.if, undefined, "no always(): every need must succeed");
  assert.equal(jobs["box-gate"].uses, "./.github/workflows/box-gate.yml");
  assert.equal(jobs["box-gate"].with.sha, "${{ inputs.sha }}");
  assert.equal(jobs["approve-production"].uses, "./.github/workflows/approve-production.yml");
  assert.equal(jobs["approve-production"].with.sha, "${{ inputs.sha }}");
  assert.deepEqual(jobs["approve-production"].needs, ["guard"]);
  assert.equal(jobs.guard["runs-on"], "ubuntu-latest");
});

test("the release role's trust matches this job: exact subject for Environment production, audience sts.amazonaws.com", () => {
  assert.equal(releaseField("subject"), "repo:academorix/academorix-legacy:environment:production");
  assert.equal(
    releaseField("subject"),
    `repo:academorix/academorix-legacy:environment:${release.environment}`,
  );
  assert.equal(releaseField("audience"), "sts.amazonaws.com");
  assert.equal(releaseField("roleName"), "AcademorixSelfhostRelease-production");
  const creds = steps.find((s) =>
    String(s.uses ?? "").startsWith("aws-actions/configure-aws-credentials@"),
  );
  assert.match(creds.uses, /^aws-actions\/configure-aws-credentials@[0-9a-f]{40}$/);
  assert.match(text, /uses: aws-actions\/configure-aws-credentials@[0-9a-f]{40} # v\d/);
  assert.equal(creds.with["role-to-assume"], "${{ vars.SELFHOST_RELEASE_ROLE_ARN }}");
  assert.equal(creds.with["aws-region"], "${{ inputs.region }}");
  assert.equal(creds.with.audience, undefined, "the default audience, sts.amazonaws.com");
  // The role ARN the Environment variable must hold names exactly that role.
  assert.match(text, /\^arn:aws:iam::\[0-9\]\{12\}:role\/AcademorixSelfhostRelease-production\$/);
  // The names the job and the CDK app share.
  assert.match(config, /export const ECR_REPOSITORY = "academorix\/backend-selfhost";/);
  assert.match(config, /export const NAME_PREFIX = "academorix-shp";/);
  assert.match(config, /document: `\$\{NAME_PREFIX\}-release`,/);
  assert.equal(release.env.ECR_REPOSITORY, "academorix/backend-selfhost");
  assert.equal(release.env.RELEASE_DOCUMENT, "academorix-shp-release");
  assert.equal(release.env.DB_INSTANCE_ID, "academorix-shp-db");
  assert.equal(release.env.IMAGE_TAG_PARAMETER, "/academorix/selfhost/production/image-tag");
});

test("every action is pinned to a commit sha (local workflows and actions aside)", () => {
  const all = [];
  for (const job of Object.values(jobs)) {
    if (job.uses) all.push(job.uses);
    for (const s of job.steps ?? []) if (s.uses) all.push(s.uses);
  }
  for (const u of all.filter((x) => !x.startsWith("./")))
    assert.match(text, new RegExp(`uses: ${u.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")} # v\\d`), u);
  for (const u of all.filter((x) => !x.startsWith("./"))) assert.match(u, /@[0-9a-f]{40}$/, u);
  assert.ok(!/actions\/cache@/.test(text), "no cache in a production build");
  assert.ok(!/cache: pnpm/.test(text), "no dependency cache in a production build");
});

test("no secret is read or printed", () => {
  assert.doesNotMatch(text, /\bsecrets\./);
  assert.doesNotMatch(text, /toJSON\(/);
  assert.doesNotMatch(text, /set -x|xtrace/);
  assert.doesNotMatch(text, /ACTIONS_ID_TOKEN_REQUEST|getIDToken/);
  assert.doesNotMatch(text, /get-secret-value|--with-decryption/);
  assert.doesNotMatch(text, /secrets: inherit/);
  // The smoke runs with no AWS credential in its environment, GET only.
  assert.match(
    text,
    /env -u AWS_ACCESS_KEY_ID -u AWS_SECRET_ACCESS_KEY -u AWS_SESSION_TOKEN \\\n\s+bash infra\/selfhost\/smoke\.sh "\$1"/,
  );
  const smoke = readFileSync(join(repo, "infra", "selfhost", "smoke.sh"), "utf8");
  assert.doesNotMatch(
    smoke,
    /curl[^\n]*(\s-X\s|--request|\s-d\s|--data|-F\s|--form|-T\s|--upload)/,
  );
  assert.match(smoke, /GET \/ HEAD only/);
});

// --- the guard ------------------------------------------------------------------------------------------------

const guard = jobs.guard.steps.find((s) => s.id === "inputs");
const runGuard = (env) =>
  spawnSync(bash, ["-c", guard.run], { encoding: "utf8", env: { PATH: process.env.PATH, ...env } });

test("the guard: a full 40-hex sha only", () => {
  assert.equal(guard.env.SHA, "${{ inputs.sha }}");
  assert.equal(guard.env.REGION, "${{ inputs.region }}");
  assert.equal(guard.env.INTERIM_EU, "${{ inputs.interim_eu }}");
  for (const sha of [
    "",
    "main",
    SHA.slice(0, 12),
    SHA.toUpperCase(),
    `${SHA}0`,
    `${SHA.slice(0, 39)} `,
  ]) {
    const r = runGuard({ SHA: sha, REGION: "me-south-1", INTERIM_EU: "false" });
    assert.equal(r.status, 1, sha);
    assert.match(r.stdout, /::error::sha must be the full 40-character commit SHA/);
  }
});

test("the guard: GCC regions without the flag; the EU regions only with interim_eu, loudly; the flag never with a GCC region", () => {
  for (const region of ["me-central-1", "me-south-1"]) {
    const ok = runGuard({ SHA, REGION: region, INTERIM_EU: "false" });
    assert.equal(ok.status, 0, ok.stdout);
    assert.doesNotMatch(ok.stdout, /::warning::/);
    const flagged = runGuard({ SHA, REGION: region, INTERIM_EU: "true" });
    assert.equal(flagged.status, 1);
    assert.match(flagged.stdout, /::error::interim_eu is only for an interim EU region/);
  }
  for (const region of ["eu-south-1", "eu-west-3"]) {
    const refused = runGuard({ SHA, REGION: region, INTERIM_EU: "false" });
    assert.equal(refused.status, 1);
    assert.match(
      refused.stdout,
      new RegExp(`::error::region ${region} is refused without interim_eu=true\\. Residency rule`),
    );
    const ok = runGuard({ SHA, REGION: region, INTERIM_EU: "true" });
    assert.equal(ok.status, 0, ok.stdout);
    assert.match(
      ok.stdout,
      new RegExp(
        `::warning::INTERIM EU REGION ${region} .*OUTSIDE THE GCC, a gap in the residency rule`,
      ),
    );
  }
  for (const region of ["", "eu-west-1", "us-east-1", "me-central-2"]) {
    const r = runGuard({ SHA, REGION: region, INTERIM_EU: "true" });
    assert.equal(r.status, 1, region);
    assert.match(r.stdout, /::error::region .* is refused/);
  }
});

test("the guard and the release job each check that the sha is on development", () => {
  const onDev = jobs.guard.steps.find((s) => s.name === "The sha is on development");
  assert.match(
    onDev.run,
    /git merge-base --is-ancestor "\$SHA" refs\/remotes\/origin\/development/,
  );
  const co = jobs.guard.steps.find((s) => String(s.uses ?? "").startsWith("actions/checkout@"));
  assert.equal(co.with["fetch-depth"], 0);
  assert.equal(co.with["persist-credentials"], false);
  const again = steps.find(
    (s) => s.name === "The checkout is the sha, and the sha is on development",
  );
  assert.match(
    again.run,
    /git merge-base --is-ancestor "\$SHA" refs\/remotes\/origin\/development/,
  );
  assert.match(again.run, /\[ "\$\(git rev-parse HEAD\)" = "\$SHA" \]/);
  const releaseCo = steps.find((s) => String(s.uses ?? "").startsWith("actions/checkout@"));
  assert.equal(releaseCo.with.ref, "${{ inputs.sha }}");
  assert.equal(releaseCo.with["persist-credentials"], false);
});

// --- the order and the rollback -------------------------------------------------------------------------------

test("order: build before any AWS credential, then previous tag → push → snapshot → migrate → tag → restart → smoke → rollback", () => {
  const build = steps.findIndex((s) => s.name === "Build the images at the sha");
  const creds = usesIndex("aws-actions/configure-aws-credentials@");
  assert.ok(build > 0 && creds > build, "the build runs before the role is assumed");
  assert.match(steps[build].run, /infra\/selfhost\/build-image\.sh "\$SHA"/);
  assert.equal(steps[build].env.SELFHOST_REGION, "${{ inputs.region }}");
  const order = [
    "previous",
    "push",
    "snapshot",
    "migrate",
    "settag",
    "restart",
    "smoke",
    "rollback",
  ].map(stepIndex);
  for (let k = 0; k < order.length; k++)
    assert.ok(order[k] > creds, `step ${k} after the credentials`);
  assert.deepEqual(
    [...order].sort((a, b) => a - b),
    order,
    "in this order",
  );
});

test("the snapshot: the one instance, available first, pre-<sha12>-<run>-<attempt>, waited until available", () => {
  const s = stepById("snapshot").run;
  assert.match(s, /describe-db-instances --db-instance-identifier "\$DB_INSTANCE_ID"/);
  assert.match(s, /SNAP="pre-\$\{SHA:0:12\}-\$\{GITHUB_RUN_ID\}-\$\{GITHUB_RUN_ATTEMPT\}"/);
  assert.match(
    s,
    /create-db-snapshot --db-instance-identifier "\$DB_INSTANCE_ID" --db-snapshot-identifier "\$SNAP"/,
  );
  assert.match(s, /aws rds wait db-snapshot-available --db-snapshot-identifier "\$SNAP"/);
  assert.match(config, /snapshotPrefix: "pre-",/);
});

test("the push: the three tags of the sha into the one repository, immutable tags never overwritten", () => {
  const s = stepById("push").run;
  for (const t of ['"$SHA"', '"scheduler-$SHA"', '"migrate-$SHA"']) assert.ok(s.includes(t), t);
  assert.match(s, /docker build -q -t "\$REPO:scheduler-\$SHA" infra\/selfhost\/scheduler/);
  assert.match(
    s,
    /describe-images --repository-name "\$ECR_REPOSITORY" --image-ids "imageTag=\$t"/,
  );
});

test("the tag moves only after the migration, and the restart and smoke follow it", () => {
  assert.match(stepById("migrate").run, /run_step migrate "\$SHA"/);
  assert.match(
    stepById("settag").run,
    /put-parameter --name "\$IMAGE_TAG_PARAMETER" --type String --overwrite --value "\$SHA"/,
  );
  assert.match(stepById("restart").run, /run_step restart "\$SHA"/);
  assert.match(stepById("smoke").run, /smoke "\$API_URL"/);
  for (const id of ["migrate", "settag", "restart", "smoke"])
    assert.equal(stepById(id).if, undefined, id);
  // The first deploy is a person's (RUNBOOK-PROD.md §4 with 4a): no previous tag refuses.
  assert.match(stepById("previous").run, /the first deploy is done by a person/);
});

test("the rollback: runs when anything after the tag move fails, restores the previous tag, restarts, smokes again", () => {
  const rb = stepById("rollback");
  assert.equal(rb.if, "failure() && steps.settag.outcome == 'success'");
  assert.equal(rb.env.PREV, "${{ steps.previous.outputs.tag }}");
  const r = rb.run;
  const put = r.indexOf(
    'put-parameter --name "$IMAGE_TAG_PARAMETER" --type String --overwrite --value "$PREV"',
  );
  const restart = r.indexOf('run_step restart "$PREV"');
  const smoke = r.indexOf('if smoke "$API_URL"; then');
  assert.ok(put > 0 && restart > put && smoke > restart, "tag, restart, smoke, in this order");
  assert.match(r, /echo "done=yes" >> "\$GITHUB_OUTPUT"/);
  // The job fails whatever the rollback does: the failed step stays failed, and a failed rollback fails too.
  assert.doesNotMatch(r, /continue-on-error/);
  assert.equal(rb["continue-on-error"], undefined);
  for (const id of ["restart", "smoke"])
    assert.equal(stepById(id)["continue-on-error"], undefined, id);
});

test("the summary: sha, region, tags, snapshot id, smoke result, rollback yes/no, always", () => {
  const s = steps.find((x) => x.name === "Release summary");
  assert.equal(s.if, "always()");
  for (const v of [
    "$SHA",
    "$REGION",
    "${TAGS:-not pushed}",
    "${SNAPSHOT:-none}",
    "${SMOKE:-skipped}",
    "${ROLLED_BACK}",
  ])
    assert.ok(s.run.includes(v), v);
  assert.match(s.run, /\$GITHUB_STEP_SUMMARY/);
  assert.equal(s.env.ROLLED_BACK, "${{ steps.rollback.outputs.done || 'no' }}");
  assert.equal(s.env.SMOKE, "${{ steps.smoke.outcome }}");
  assert.equal(s.env.SNAPSHOT, "${{ steps.snapshot.outputs.id }}");
});

// --- the helper, against fakes ----------------------------------------------------------------------------------

const helperStep = steps.find((s) => String(s.name).startsWith("Release helper"));
const helper = /<<'HELPER'\n([\s\S]*?)\nHELPER/.exec(helperStep.run)?.[1] ?? "";

/** Runs `script` after sourcing the helper, with fake aws / sleep / smoke.sh; `aws` answers by its own script. */
function withFakes(awsBody, script, { smokeExit = 0 } = {}) {
  const dir = mkdtempSync(join(tmp, "fakes-"));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  mkdirSync(join(dir, "infra", "selfhost"), { recursive: true });
  const calls = join(dir, "calls");
  writeFileSync(calls, "");
  writeFileSync(join(bin, "aws"), `#!/usr/bin/env bash\necho "aws $*" >> "${calls}"\n${awsBody}\n`);
  writeFileSync(join(bin, "sleep"), "#!/usr/bin/env bash\nexit 0\n");
  writeFileSync(
    join(dir, "infra", "selfhost", "smoke.sh"),
    `echo "smoke $1 key=\${AWS_SECRET_ACCESS_KEY:-none}" >> "${calls}"\nexit ${smokeExit}\n`,
  );
  for (const f of ["aws", "sleep"]) chmodSync(join(bin, f), 0o755);
  writeFileSync(join(dir, "helper.sh"), helper);
  const r = spawnSync(bash, ["-c", `set -uo pipefail\nsource ./helper.sh\n${script}`], {
    cwd: dir,
    encoding: "utf8",
    env: {
      PATH: `${bin}:${process.env.PATH}`,
      INSTANCE_ID: "i-0123456789abcdef0",
      RELEASE_DOCUMENT: "academorix-shp-release",
      GITHUB_RUN_ID: "42",
      AWS_ACCESS_KEY_ID: "AKIAFAKE",
      AWS_SECRET_ACCESS_KEY: "fake-secret",
      AWS_SESSION_TOKEN: "fake-token",
    },
  });
  return { ...r, calls: readFileSync(calls, "utf8") };
}

test("helper run_step: sends this document to this host with the closed parameters, and returns the command's verdict", () => {
  const answer = (status) =>
    `case "$1 $2" in "ssm send-command") echo cmd-1 ;; "ssm get-command-invocation") case "$*" in *Status*) echo ${status} ;; *) echo "release: line" ;; esac ;; esac`;
  const ok = withFakes(answer("Success"), `run_step restart ${SHA}`);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(
    ok.calls,
    new RegExp(
      `aws ssm send-command --instance-ids i-0123456789abcdef0 --document-name academorix-shp-release --parameters Step=restart,Tag=${SHA} `,
    ),
  );
  assert.match(ok.stdout, /host restart on 0123456789ab: Success/);
  for (const bad of ["Failed", "TimedOut", "Cancelled"]) {
    const r = withFakes(answer(bad), `run_step migrate ${SHA}`);
    assert.equal(r.status, 1, bad);
    assert.match(r.stdout, new RegExp(`host migrate on 0123456789ab: ${bad}`));
  }
  // A refused send-command ends at once, without polling.
  const refused = withFakes("exit 254", `run_step restart ${SHA}`);
  assert.equal(refused.status, 1);
  assert.match(refused.stdout, /send-command refused/);
  assert.doesNotMatch(refused.calls, /get-command-invocation/);
  // An invocation that can never be read ends after 20 misses, not after an hour.
  const unread = withFakes(
    'case "$1 $2" in "ssm send-command") echo cmd-1 ;; *) exit 254 ;; esac',
    `run_step restart ${SHA}`,
  );
  assert.equal(unread.status, 1);
  assert.match(unread.stdout, /Unreadable/);
  assert.ok(unread.calls.split("\n").filter((l) => l.includes("--query Status")).length <= 20);
});

test("helper smoke: no AWS credential reaches smoke.sh; up to six tries", () => {
  const pass = withFakes("exit 0", 'smoke "https://api.example.test"');
  assert.equal(pass.status, 0);
  assert.match(pass.calls, /^smoke https:\/\/api\.example\.test key=none$/m);
  assert.doesNotMatch(pass.calls, /fake-secret/);
  const fail = withFakes("exit 0", 'smoke "https://api.example.test"', { smokeExit: 1 });
  assert.equal(fail.status, 1);
  assert.equal(fail.calls.split("\n").filter((l) => l.startsWith("smoke ")).length, 6);
});

test("the runbook documents the one-click release: dispatch, approval, rollback, the one-time human steps by NAME", () => {
  const md = readFileSync(join(repo, "infra", "selfhost", "RUNBOOK-PROD.md"), "utf8");
  const start = md.indexOf("## 4b. One-click release");
  assert.ok(start > 0, "RUNBOOK-PROD.md has section 4b");
  const rest = md.slice(start + 5);
  const s = rest.slice(0, rest.search(/\n## /));
  for (const n of [
    "selfhost-release.yml",
    "SELFHOST_RELEASE_ROLE_ARN",
    "SELFHOST_INSTANCE_ID",
    "SELFHOST_API_URL",
    "/approve",
    "box-gate/green",
    "AcademorixSelfhostRelease-production",
    "repo:academorix/academorix-legacy:environment:production",
    "rollback",
    "bootstrap.sh",
  ])
    assert.ok(s.includes(n), n);
  assert.doesNotMatch(s, /arn:aws:iam::\d{12}:/, "no account id or role value in the runbook");
});
