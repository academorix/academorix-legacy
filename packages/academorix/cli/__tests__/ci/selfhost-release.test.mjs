// Academorix file contract:
// Purpose: pins .github/workflows/selfhost-release.yml, the one-click production release of the Plan B self-hosted backend (ACA-3137; owner yes FIG-88, 3 Dec; CTO fix round r2, 3 Dec; infra/selfhost/RUNBOOK-PROD.md §4b): dispatch only, from main only (first step); Environment production; id-token write on the release job and nothing else; a separate build job without id-token builds the three images and hands them over as an artifact checked by SHA-256, and the release job needs it and runs no install or build; the release role's exact immutable subject (selfhost-release.yml@refs/heads/main, Environment production) and audience; the region choice and the interim EU guard; the box gate and the approval; the order load → credentials → snapshot → migrate → tag → restart → smoke, and the automatic rollback when anything fails, or the run is cancelled or times out, once the tag put started (r3: even mid-put), on a fresh role session with its own time limit and exactly pinned with-keys (unset-current-credentials, no role chaining); the run-and-attempt artifact name; the cancel note (about 5 minutes of cleanup, never cancel twice); no secret read or printed; r4 (3 Dec): no re-run (the first step of guard, of both approval jobs and of release refuses any run attempt but 1), never backwards by accident (the sha must contain the running image-tag's sha unless rollback_to is the sha), smoke.sh from the workflow's own commit on main under env -i, a tag already in ECR must hold this very image (digest), the box gate as a production gate.
// Boundary: reads the workflow, approve-production.yml, infra/selfhost/src/config.ts and infra/selfhost/smoke.sh as text; runs the guard steps, the release helper and the previous / push / smoke-copy steps in bash with fake aws / docker / sleep / smoke on PATH and throwaway git repositories built with plumbing (no hook). No network, no AWS, no GitHub.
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
const build = jobs.build;
const steps = release.steps;
const config = readFileSync(join(repo, "infra", "selfhost", "src", "config.ts"), "utf8");
const bash = spawnSync("bash", ["-c", "command -v bash"], { encoding: "utf8" }).stdout.trim();
const tmp = mkdtempSync(join(tmpdir(), "selfhost-release-test-"));
after(() => rmSync(tmp, { recursive: true, force: true }));

const SHA = "0123456789abcdef0123456789abcdef01234567";
const stepIndex = (id) => steps.findIndex((s) => s.id === id);
const stepById = (id) => steps.find((s) => s.id === id);
const usesIndex = (prefix) => steps.findIndex((s) => String(s.uses ?? "").startsWith(prefix));

/** A string constant of infra/selfhost/src/config.ts, read as text (`key: "value"` inside RELEASE; the value may sit on the next line). */
const releaseField = (key) => {
  const block = /export const RELEASE = \{([\s\S]*?)\} as const;/.exec(config)?.[1] ?? "";
  return new RegExp(`\\n\\s+${key}:\\s+"([^"]+)"`).exec(block)?.[1];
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
  assert.deepEqual(Object.keys(i).sort(), ["interim_eu", "region", "rollback_to", "sha"]);
  // r4: rollback_to is optional and empty by default (a forward release).
  assert.equal(i.rollback_to.type, "string");
  assert.equal(i.rollback_to.default, "");
  assert.equal(i.rollback_to.required, undefined);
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
  // The build job: contents read only, no id-token, no Environment (no AWS credential can exist in it).
  assert.deepEqual(build.permissions, { contents: "read" });
  assert.equal(build.permissions["id-token"], undefined);
  assert.equal(build.environment, undefined);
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
  assert.deepEqual([...release.needs].sort(), ["approve-production", "box-gate", "build", "guard"]);
  assert.equal(release.if, undefined, "no always(): every need must succeed");
  assert.equal(jobs["box-gate"].uses, "./.github/workflows/box-gate.yml");
  assert.equal(jobs["box-gate"].with.sha, "${{ inputs.sha }}");
  assert.equal(jobs["approve-production"].uses, "./.github/workflows/approve-production.yml");
  assert.equal(jobs["approve-production"].with.sha, "${{ inputs.sha }}");
  assert.deepEqual(jobs["approve-production"].needs, ["guard"]);
  assert.equal(jobs.guard["runs-on"], "ubuntu-latest");
});

const FULL_SUBJECT =
  "repo:academorix@298895523/academorix-legacy@1394036842:environment:production:job_workflow_ref:academorix/academorix-legacy/.github/workflows/selfhost-release.yml@refs/heads/main";

test("the release role's trust matches this job: the exact immutable subject (this file, main, Environment production), audience sts.amazonaws.com", () => {
  // CTO ruling 3 Dec (checked live: use_immutable_subject true, include_claim_keys [repo, context, job_workflow_ref]).
  assert.equal(releaseField("subject"), FULL_SUBJECT);
  assert.equal(
    releaseField("subject"),
    `repo:academorix@298895523/academorix-legacy@1394036842:environment:${release.environment}:job_workflow_ref:academorix/academorix-legacy/.github/workflows/${FILE.split("/").pop()}@refs/heads/main`,
  );
  assert.doesNotMatch(releaseField("subject"), /[*?]/, "no wildcard");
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
  // The smoke runs main's copy under env -i (PATH and an empty HOME only), GET only (r4).
  assert.match(
    text,
    /env -i PATH="\$PATH" HOME="\$RUNNER_TEMP\/smoke-home" \\\n\s+bash "\$RUNNER_TEMP\/smoke\/smoke\.sh" "\$1"/,
  );
  assert.doesNotMatch(text, /bash infra\/selfhost\/smoke\.sh/, "never the released sha's smoke.sh");
  const smoke = readFileSync(join(repo, "infra", "selfhost", "smoke.sh"), "utf8");
  assert.doesNotMatch(
    smoke,
    /curl[^\n]*(\s-X\s|--request|\s-d\s|--data|-F\s|--form|-T\s|--upload)/,
  );
  assert.match(smoke, /GET \/ HEAD only/);
});

// --- main only -----------------------------------------------------------------------------------------------

test("the first step refuses a dispatch on any ref but main; the release job checks it again", () => {
  const first = jobs.guard.steps.find((s) => s.id === "ref");
  assert.equal(jobs.guard.steps.indexOf(first), 1, "right after the first-attempt check");
  assert.equal(first.env.REF, "${{ github.ref }}");
  const run = (REF) =>
    spawnSync(bash, ["-c", first.run], { encoding: "utf8", env: { PATH: process.env.PATH, REF } });
  assert.equal(run("refs/heads/main").status, 0);
  for (const ref of [
    "",
    "refs/heads/development",
    "refs/heads/main-x",
    "refs/tags/main",
    "refs/heads/feature/main",
    "main",
  ]) {
    const r = run(ref);
    assert.equal(r.status, 1, ref);
    assert.match(r.stdout, /::error::selfhost-release runs from main only/);
  }
  // Every other job waits for the guard: build and approve-production directly, release through both.
  assert.ok(build.needs.includes("guard"));
  assert.ok(release.needs.includes("guard"));
  assert.match(steps[1].run, /\[ "\$\{REF:-\}" = refs\/heads\/main \]/);
  assert.equal(steps[1].env.REF, "${{ github.ref }}");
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

test("the build job builds the three images at the sha and hands them over by artifact with their SHA-256", () => {
  assert.equal(build["runs-on"], "ubuntu-latest", "not the deploy runner line");
  assert.deepEqual([...build.needs].sort(), ["box-gate", "guard"]);
  const bs = build.steps;
  const co = bs.find((s) => String(s.uses ?? "").startsWith("actions/checkout@"));
  assert.equal(co.with.ref, "${{ inputs.sha }}");
  assert.equal(co.with["persist-credentials"], false);
  const img = bs.find((s) => s.name === "Build the images at the sha");
  assert.match(img.run, /infra\/selfhost\/build-image\.sh "\$SHA"/);
  assert.equal(img.env.SELFHOST_REGION, "${{ inputs.region }}");
  const sched = bs.find((s) => s.name === "Build the scheduler image at the sha");
  assert.match(
    sched.run,
    /docker build -q -t "academorix-scheduler:\$SHA" infra\/selfhost\/scheduler/,
  );
  const save = bs.find((s) => s.id === "save");
  assert.match(
    save.run,
    /docker save "academorix-backend:\$SHA" "academorix-scheduler:\$SHA" "academorix-migrate:\$SHA"/,
  );
  assert.match(save.run, /echo "digest=\$DIGEST" >> "\$GITHUB_OUTPUT"/);
  assert.equal(build.outputs.digest, "${{ steps.save.outputs.digest }}");
  // r3: one artifact name per run and attempt (a re-run never clashes), handed to the release job as an output.
  assert.match(
    save.run,
    /echo "artifact=selfhost-images-\$\{GITHUB_RUN_ID\}-\$\{GITHUB_RUN_ATTEMPT\}" >> "\$GITHUB_OUTPUT"/,
  );
  assert.equal(build.outputs.artifact, "${{ steps.save.outputs.artifact }}");
  const up = bs.find((s) => String(s.uses ?? "").startsWith("actions/upload-artifact@"));
  assert.equal(up.with.name, "${{ steps.save.outputs.artifact }}");
  assert.doesNotMatch(text, /name: selfhost-images\s*$/m, "no fixed artifact name left");
  assert.equal(up.with["if-no-files-found"], "error");
  assert.equal(up.with["retention-days"], 1);
  assert.ok(bs.indexOf(up) > bs.indexOf(save));
  // Nothing in the build job can reach AWS.
  for (const s of bs) {
    assert.doesNotMatch(String(s.uses ?? ""), /configure-aws-credentials/);
    assert.doesNotMatch(String(s.run ?? ""), /\baws /);
  }
});

test("the release job runs no install and no build: it loads the build job's archive, checked, before the credentials", () => {
  for (const s of steps) {
    const u = String(s.uses ?? "");
    const r = String(s.run ?? "");
    assert.ok(!/^(pnpm\/action-setup|actions\/setup-node)@/.test(u), u);
    assert.doesNotMatch(
      r,
      /build-image\.sh|docker build|pnpm |npm |encore\.dev\/install|curl /,
      s.name,
    );
  }
  const dl = usesIndex("actions/download-artifact@");
  const load = steps.findIndex(
    (s) => s.name === "Load the build job's images (checked against its SHA-256)",
  );
  const creds = usesIndex("aws-actions/configure-aws-credentials@");
  assert.ok(
    dl > 0 && load > dl && creds > load,
    "download, check and load before the role is assumed",
  );
  assert.equal(steps[dl].with.name, "${{ needs.build.outputs.artifact }}");
  assert.equal(steps[load].env.DIGEST, "${{ needs.build.outputs.digest }}");
  assert.match(steps[load].run, /echo "\$DIGEST {2}\$ARCHIVE" \| sha256sum -c --quiet -/);
  assert.ok(
    steps[load].run.indexOf("sha256sum -c") < steps[load].run.indexOf("docker load"),
    "checked before it is loaded",
  );
});

test("the archive check refuses an archive that is not the build job's", () => {
  const load = steps.find(
    (s) => s.name === "Load the build job's images (checked against its SHA-256)",
  );
  const dir = mkdtempSync(join(tmp, "load-"));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  mkdirSync(join(dir, "selfhost-images"));
  writeFileSync(join(dir, "selfhost-images", "images.tar.gz"), "the archive");
  writeFileSync(
    join(bin, "docker"),
    `#!/usr/bin/env bash\n[ "$1" = load ] && cat >/dev/null\necho "docker $*" >> "${join(dir, "calls")}"\n`,
  );
  writeFileSync(join(bin, "gunzip"), "#!/usr/bin/env bash\necho tar\n");
  for (const f of ["docker", "gunzip"]) chmodSync(join(bin, f), 0o755);
  const digest = spawnSync("sha256sum", [join(dir, "selfhost-images", "images.tar.gz")], {
    encoding: "utf8",
  }).stdout.split(" ")[0];
  const run = (DIGEST) =>
    spawnSync(bash, ["-c", load.run], {
      encoding: "utf8",
      env: { PATH: `${bin}:${process.env.PATH}`, RUNNER_TEMP: dir, SHA, DIGEST },
    });
  const ok = run(digest);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  for (const bad of ["", "0".repeat(64), digest.toUpperCase(), digest.slice(1)]) {
    const r = run(bad);
    assert.equal(r.status, 1, bad);
  }
  assert.match(
    run("0".repeat(64)).stdout,
    /::error::the image archive is not the one the build job made/,
  );
});

test("order: credentials, then previous tag → push → snapshot → migrate → tag → restart → smoke → rollback", () => {
  const creds = usesIndex("aws-actions/configure-aws-credentials@");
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
  assert.match(
    s,
    /describe-images --repository-name "\$ECR_REPOSITORY" --image-ids "imageTag=\$t"/,
  );
  for (const pair of [
    '"academorix-backend:$SHA $SHA"',
    '"academorix-scheduler:$SHA scheduler-$SHA"',
    '"academorix-migrate:$SHA migrate-$SHA"',
  ])
    assert.ok(s.includes(pair), pair);
  assert.match(s, /docker tag "\$IMAGE" "\$REPO:\$t"/);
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

/** r3: the image-tag put may have happened exactly when the settag step started (success, failure or cancelled). */
const ROLLBACK_IF =
  "(failure() || cancelled()) && (steps.settag.outcome == 'success' || steps.settag.outcome == 'failure' || steps.settag.outcome == 'cancelled')";

test("the rollback: runs when anything fails once the tag put started, restores the previous tag, restarts, smokes again", () => {
  const rb = stepById("rollback");
  assert.equal(rb.if, ROLLBACK_IF);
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

test("the rollback also runs when the run is cancelled or times out once the tag put started (even mid-put), never before", () => {
  const cond = stepById("rollback").if;
  /** GitHub's step condition, evaluated for one job state (a timeout cancels the job). */
  const runs = ({ failed, cancelled, settag }) =>
    Function(
      `return ${cond
        .replace("failure()", String(failed))
        .replace("cancelled()", String(cancelled))
        .replaceAll("steps.settag.outcome", JSON.stringify(settag))};`,
    )();
  // Only these terms: the job state and the settag outcome compared with the three "it started" values.
  assert.doesNotMatch(
    cond.replace(
      /failure\(\)|cancelled\(\)|steps\.settag\.outcome == '(success|failure|cancelled)'|[()|&\s]/g,
      "",
    ),
    /./,
  );
  assert.doesNotMatch(cond, /!=/, "a positive list: an unknown or empty outcome never rolls back");
  // The tag put started and the job failed, was cancelled or timed out: roll back. That covers a cancel while
  // put-parameter was in flight (settag cancelled; the put may have reached AWS) and a put that failed after it
  // may have landed (settag failure).
  for (const settag of ["success", "failure", "cancelled"])
    for (const [failed, cancelled] of [
      [true, false],
      [false, true],
    ])
      assert.equal(runs({ failed, cancelled, settag }), true, `${settag} ${failed} ${cancelled}`);
  // Nothing failed and nothing was cancelled: the release stands.
  assert.equal(runs({ failed: false, cancelled: false, settag: "success" }), false);
  // The settag step never started (a failure or cancel before it, also one between migrate's success and settag):
  // no put, nothing to roll back. An empty or unknown outcome never rolls back either.
  for (const settag of ["skipped", "", "neutral"])
    for (const [failed, cancelled] of [
      [true, false],
      [false, true],
    ])
      assert.equal(runs({ failed, cancelled, settag }), false, `${settag} ${failed} ${cancelled}`);
  // The fresh session step has the very same condition.
  assert.equal(stepById("rollback-credentials").if, cond);
});

test("the rollback runs on a fresh role session: the role assumed again just before it, on the same condition, its time limits inside the new session", () => {
  // r2 fix round 1: the release session starts minutes into the job and lasts maxSessionHours, less than the job's
  // timeout-minutes; at a timeout (or a late failure) it has expired, so the rollback needs a new one.
  const maxSession = Number(/\n\s+maxSessionHours:\s+(\d+),/.exec(config)?.[1]) * 3600;
  assert.ok(maxSession > 0, "RELEASE.maxSessionHours in config.ts");
  const creds = steps.filter((s) =>
    String(s.uses ?? "").startsWith("aws-actions/configure-aws-credentials@"),
  );
  assert.equal(creds.length, 2, "the release session and the rollback's fresh session");
  const [first, fresh] = creds;
  const rb = stepById("rollback");
  assert.equal(fresh.id, "rollback-credentials");
  assert.equal(
    stepIndex("rollback-credentials"),
    stepIndex("rollback") - 1,
    "right before the rollback",
  );
  assert.ok(stepIndex("rollback-credentials") > stepIndex("smoke"));
  assert.equal(fresh.if, rb.if, "the rollback's own condition");
  assert.equal(fresh.uses, first.uses, "the same pinned action");
  for (const k of ["role-to-assume", "aws-region"]) assert.equal(fresh.with[k], first.with[k], k);
  assert.equal(fresh.with.audience, undefined, "the default audience, sts.amazonaws.com");
  assert.equal(fresh["continue-on-error"], undefined);
  // r3: the EXACT with-keys of both sessions, so role-chaining (or any other key) can never be added unseen; the
  // fresh session drops the old (possibly expired) credentials before it assumes the role again.
  assert.deepEqual(Object.keys(first.with).sort(), [
    "aws-region",
    "role-duration-seconds",
    "role-session-name",
    "role-to-assume",
  ]);
  assert.deepEqual(Object.keys(fresh.with).sort(), [
    "aws-region",
    "role-duration-seconds",
    "role-session-name",
    "role-to-assume",
    "unset-current-credentials",
  ]);
  assert.equal(fresh.with["unset-current-credentials"], true);
  assert.equal(fresh.with["role-session-name"], "selfhost-rollback-${{ github.run_id }}");
  assert.equal(first.with["role-session-name"], "selfhost-release-${{ github.run_id }}");
  // The release session alone cannot reach the job's time limit: that is why the fresh session exists.
  assert.ok(Number(first.with["role-duration-seconds"]) <= maxSession);
  assert.ok(release["timeout-minutes"] * 60 > Number(first.with["role-duration-seconds"]));
  // The fresh session is within the role's limit and outlasts both steps' own time limits.
  const freshSession = Number(fresh.with["role-duration-seconds"]);
  assert.ok(freshSession > 0 && freshSession <= maxSession, "within the role's MaxSessionDuration");
  assert.ok(Number.isInteger(fresh["timeout-minutes"]) && fresh["timeout-minutes"] > 0);
  assert.ok(
    Number.isInteger(rb["timeout-minutes"]) && rb["timeout-minutes"] > 0,
    "the rollback has its own limit",
  );
  assert.ok(
    (fresh["timeout-minutes"] + rb["timeout-minutes"]) * 60 <= freshSession,
    "the rollback ends before its session does",
  );
  // ...and leaves the host restart its full wait (run_step: 240 polls of 15 s) plus the smoke.
  const helper = steps.find((s) => String(s.run ?? "").includes("run_step() {")).run;
  assert.match(helper, /for _ in \$\(seq 1 240\); do/);
  assert.match(helper, /sleep 15/);
  assert.ok(rb["timeout-minutes"] * 60 > 240 * 15, "longer than the restart's wait");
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

/**
 * Runs `script` after sourcing the helper, with fake aws / sleep and two smoke.sh: main's copy in
 * $RUNNER_TEMP/smoke (the one the helper must run) and a decoy at the sha's infra/selfhost/smoke.sh (never run).
 * `aws` answers by its own script.
 */
function withFakes(awsBody, script, { smokeExit = 0 } = {}) {
  const dir = mkdtempSync(join(tmp, "fakes-"));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  mkdirSync(join(dir, "infra", "selfhost"), { recursive: true });
  mkdirSync(join(dir, "rt", "smoke"), { recursive: true });
  mkdirSync(join(dir, "rt", "smoke-home"), { recursive: true });
  const calls = join(dir, "calls");
  writeFileSync(calls, "");
  writeFileSync(join(bin, "aws"), `#!/usr/bin/env bash\necho "aws $*" >> "${calls}"\n${awsBody}\n`);
  writeFileSync(join(bin, "sleep"), "#!/usr/bin/env bash\nexit 0\n");
  writeFileSync(
    join(dir, "rt", "smoke", "smoke.sh"),
    `echo "smoke $1 key=\${AWS_SECRET_ACCESS_KEY:-none} oidc=\${ACTIONS_ID_TOKEN_REQUEST_TOKEN:-none}/\${ACTIONS_ID_TOKEN_REQUEST_URL:-none} docker=\${DOCKER_CONFIG:-none} home=\${HOME:-none} vars=$(env | grep -cv '^\\(PATH\\|HOME\\|PWD\\|SHLVL\\|_\\|OLDPWD\\)=')" >> "${calls}"\nexit ${smokeExit}\n`,
  );
  writeFileSync(
    join(dir, "infra", "selfhost", "smoke.sh"),
    `echo "THE SHA'S SMOKE RAN" >> "${calls}"\nexit 0\n`,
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
      RUNNER_TEMP: join(dir, "rt"),
      HOME: dir,
      DOCKER_CONFIG: join(dir, ".docker"),
      ACTIONS_ID_TOKEN_REQUEST_TOKEN: "fake-oidc-request-token",
      ACTIONS_ID_TOKEN_REQUEST_URL: "https://token.example.test",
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

test("helper smoke: main's copy under env -i, so no AWS key, no OIDC token request, no docker config; up to six tries", () => {
  const pass = withFakes("exit 0", 'smoke "https://api.example.test"');
  assert.equal(pass.status, 0, pass.stdout + pass.stderr);
  const home = /home=(\S+)/.exec(pass.calls)?.[1] ?? "";
  assert.match(
    pass.calls,
    /^smoke https:\/\/api\.example\.test key=none oidc=none\/none docker=none home=\S+\/rt\/smoke-home vars=0$/m,
  );
  assert.ok(home.endsWith("/rt/smoke-home"), home);
  assert.doesNotMatch(
    pass.calls,
    /fake-secret|fake-oidc-request-token|token\.example\.test|THE SHA'S SMOKE RAN/,
  );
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
    FULL_SUBJECT,
    "rollback",
    "bootstrap.sh",
  ])
    assert.ok(s.includes(n), n);
  assert.doesNotMatch(s, /arn:aws:iam::\d{12}:/, "no account id or role value in the runbook");
  assert.match(s, /cancelled or\s+hits its time limit once the tag put started/);
  // r3: after a cancel or a timeout GitHub gives the cleanup about 5 minutes; the restart is sent, not watched.
  assert.match(s, /about 5\s+minutes/);
  assert.match(s, /check the host's\s+health by hand/);
  assert.match(s, /never cancel twice/i);
  assert.match(text, /GitHub gives the cleanup steps only about 5 minutes/);
  assert.match(text, /NEVER CANCEL TWICE/);
  assert.match(text, /download-artifact v4\.3\.0 are different generations/);
  assert.match(s, /\*\*no\*\* `id-token: write`/);
  assert.match(s, /refuses a dispatch on any other ref/);
});

// --- r4 (security reviewer should-fix, 3 Dec): no re-run, never backwards by accident, main's smoke, digests -----

const APPROVE = parse(
  readFileSync(join(repo, ".github", "workflows", "approve-production.yml"), "utf8"),
);
const runStep = (run, env, cwd) =>
  spawnSync(bash, ["-c", run], { cwd, encoding: "utf8", env: { PATH: process.env.PATH, ...env } });

test("a re-run never reuses an approval: the first step of guard, of both approval jobs and of release refuses any attempt but 1", () => {
  const firsts = [
    ["guard", jobs.guard.steps[0]],
    ["release", steps[0]],
    ["approve-production request", APPROVE.jobs.request.steps[0]],
    ["approve-production wait-1", APPROVE.jobs["wait-1"].steps[0]],
  ];
  for (const [where, step] of firsts) {
    assert.equal(step.env?.ATTEMPT, "${{ github.run_attempt }}", where);
    assert.equal(runStep(step.run, { ATTEMPT: "1" }).status, 0, where);
    for (const bad of ["2", "3", "", "1 ", "01", "x"]) {
      const r = runStep(step.run, { ATTEMPT: bad });
      assert.equal(r.status, 1, `${where}: attempt '${bad}'`);
      assert.match(r.stdout, /::error::this is attempt .* of the run: a re-run never/, where);
    }
  }
  assert.equal(jobs.guard.steps[0].id, "attempt");
  assert.equal(steps[0].id, "attempt");
  // approve-production.yml: opt-in input, default off (every other caller unchanged); selfhost-release opts in.
  const input = APPROVE.on.workflow_call.inputs["first-attempt-only"];
  assert.equal(input.type, "boolean");
  assert.equal(input.default, false);
  for (const id of ["request", "wait-1"])
    assert.equal(APPROVE.jobs[id].steps[0].if, "inputs.first-attempt-only", id);
  assert.equal(jobs["approve-production"].with["first-attempt-only"], true);
  // No always() or continue-on-error lets anything past the refusal.
  for (const job of Object.values(jobs)) assert.ok(!/always\(\)/.test(String(job.if ?? "")));
  for (const s of [jobs.guard.steps[0], steps[0]]) assert.equal(s["continue-on-error"], undefined);
});

test("rollback_to: empty, or exactly the sha again; the approval issue says ROLLBACK", () => {
  const base = { SHA, REGION: "me-south-1", INTERIM_EU: "false" };
  assert.equal(runGuard({ ...base, ROLLBACK_TO: "" }).status, 0);
  const back = runGuard({ ...base, ROLLBACK_TO: SHA });
  assert.equal(back.status, 0);
  assert.match(back.stdout, /::warning::ROLLBACK RELEASE/);
  for (const bad of ["f".repeat(40), SHA.slice(0, 12), `${SHA} `, "yes", "true"]) {
    const r = runGuard({ ...base, ROLLBACK_TO: bad });
    assert.equal(r.status, 1, bad);
    assert.match(r.stdout, /::error::rollback_to must be empty, or exactly the sha again/);
  }
  assert.equal(guard.env.ROLLBACK_TO, "${{ inputs.rollback_to }}");
  assert.equal(release.env.ROLLBACK_TO, "${{ inputs.rollback_to }}");
  assert.match(
    jobs["approve-production"].with.what,
    /inputs\.rollback_to != '' && ' \(ROLLBACK to an older sha\)'/,
  );
});

/** A throwaway git repository built with plumbing only (no hook, no user config): returns run(args) and a commit maker. */
function plumbingRepo() {
  const dir = mkdtempSync(join(tmp, "git-"));
  const env = {
    PATH: process.env.PATH,
    HOME: dir,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@example.test",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@example.test",
  };
  const git = (args, input) => {
    const r = spawnSync("git", args, { cwd: dir, encoding: "utf8", env, input });
    assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  git(["init", "-q"]);
  const tree = (entries) => git(["mktree"], entries.map((e) => `${e}\n`).join(""));
  const empty = tree([]);
  /** A commit of `rootTree` (default empty) on `parents`, with a distinct message. */
  const commit = (msg, parents = [], rootTree = empty) =>
    git(["commit-tree", rootTree, ...parents.flatMap((p) => ["-p", p]), "-m", msg]);
  return { dir, env, git, tree, commit };
}

test("never backwards by accident: the sha must contain the running image-tag's sha, unless rollback_to is the sha", () => {
  const { dir, env, commit } = plumbingRepo();
  const a = commit("a");
  const b = commit("b", [a]);
  const c = commit("c", [b]);
  const side = commit("side", [a]);
  const prevStep = stepById("previous");
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const run = ({ prev, sha, rollbackTo = "" }) => {
    writeFileSync(join(bin, "aws"), `#!/usr/bin/env bash\necho ${prev}\n`);
    chmodSync(join(bin, "aws"), 0o755);
    const out = join(dir, `out-${Math.random()}`);
    writeFileSync(out, "");
    const r = runStep(
      prevStep.run,
      {
        ...env,
        PATH: `${bin}:${process.env.PATH}`,
        SHA: sha,
        ROLLBACK_TO: rollbackTo,
        IMAGE_TAG_PARAMETER: "/academorix/selfhost/production/image-tag",
        GITHUB_OUTPUT: out,
      },
      dir,
    );
    return { ...r, output: readFileSync(out, "utf8") };
  };
  // Forward: the sha contains the running one.
  const fwd = run({ prev: b, sha: c });
  assert.equal(fwd.status, 0, fwd.stdout + fwd.stderr);
  assert.equal(fwd.output, `tag=${b}\n`);
  assert.equal(run({ prev: a, sha: c }).status, 0);
  // Older, or on another line: refused, nothing handed on.
  for (const [prev, sha] of [
    [c, b],
    [c, a],
    [b, side],
  ]) {
    const r = run({ prev, sha });
    assert.equal(r.status, 1, `${prev.slice(0, 7)} -> ${sha.slice(0, 7)}`);
    assert.match(r.stdout, /does not contain the running .* a release never goes back by accident/);
    assert.match(r.stdout, new RegExp(`rollback_to=${sha}`));
    assert.equal(r.output, "");
  }
  // A running sha this repository does not know cannot be shown to be older: refused (fail closed).
  const unknown = run({ prev: "e".repeat(40), sha: c });
  assert.equal(unknown.status, 1);
  assert.match(unknown.stdout, /is not a commit of this repository/);
  // On purpose: rollback_to = the sha.
  const back = run({ prev: c, sha: b, rollbackTo: b });
  assert.equal(back.status, 0, back.stdout + back.stderr);
  assert.match(back.stdout, /::warning::ROLLBACK RELEASE \(rollback_to\)/);
  assert.equal(back.output, `tag=${c}\n`);
  assert.equal(
    run({ prev: c, sha: b, rollbackTo: c }).status,
    1,
    "rollback_to must be the sha itself",
  );
  // The earlier refusals still hold: no tag, or the sha already running.
  assert.equal(run({ prev: "None", sha: c }).status, 1);
  assert.match(run({ prev: c, sha: c }).stdout, /is already the running tag/);
});

test("smoke.sh comes from the workflow's own commit on main, never from the sha under release", () => {
  const i = steps.findIndex((s) => String(s.name).startsWith("smoke.sh from main"));
  assert.ok(i > 0);
  const step = steps[i];
  assert.equal(step.env.WORKFLOW_SHA, "${{ github.workflow_sha }}");
  assert.ok(i < stepIndex("previous"), "before the credentials' first use");
  assert.ok(i < usesIndex("aws-actions/configure-aws-credentials@"), "before the credentials");
  const { dir, env, git, tree, commit } = plumbingRepo();
  const withSmoke = (body) => {
    const blob = git(["hash-object", "-w", "--stdin"], body);
    const selfhost = tree([`100644 blob ${blob}\tsmoke.sh`]);
    const infra = tree([`040000 tree ${selfhost}\tselfhost`]);
    return tree([`040000 tree ${infra}\tinfra`]);
  };
  const mainCommit = commit("main", [], withSmoke("echo MAIN COPY\n"));
  const released = commit("release", [mainCommit], withSmoke("echo THE SHA'S COPY\n"));
  git(["update-ref", "refs/remotes/origin/main", mainCommit]);
  const rt = join(dir, "rt");
  mkdirSync(rt);
  const ok = runStep(step.run, { ...env, WORKFLOW_SHA: mainCommit, RUNNER_TEMP: rt }, dir);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.equal(readFileSync(join(rt, "smoke", "smoke.sh"), "utf8"), "echo MAIN COPY\n");
  // A workflow commit that is not on main is refused (the release role trusts main only anyway).
  const bad = runStep(
    step.run,
    { ...env, WORKFLOW_SHA: released, RUNNER_TEMP: join(dir, "rt2") },
    dir,
  );
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /is not on main/);
  assert.equal(runStep(step.run, { ...env, WORKFLOW_SHA: "", RUNNER_TEMP: rt }, dir).status, 1);
});

/** The push step with fake aws / docker: `remote` maps a tag to [imageDigest, configDigest] (absent = not in ECR). */
function runPush(remote) {
  const dir = mkdtempSync(join(tmp, "push-"));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const calls = join(dir, "calls");
  writeFileSync(calls, "");
  const local = {
    [`academorix-backend:${SHA}`]: `sha256:${"a".repeat(64)}`,
    [`academorix-scheduler:${SHA}`]: `sha256:${"b".repeat(64)}`,
    [`academorix-migrate:${SHA}`]: `sha256:${"c".repeat(64)}`,
  };
  const describe = Object.entries(remote)
    .map(([t, [digest]]) => `*"imageTag=${t} "*) echo ${digest} ;;`)
    .join("\n    ");
  const manifests = Object.entries(remote)
    .map(
      ([t, [, configDigest]]) =>
        `*"imageTag=${t} "*) printf '{\\n  "schemaVersion": 2,\\n  "config": {\\n    "mediaType": "application/vnd.docker.container.image.v1+json",\\n    "size": 7,\\n    "digest": "${configDigest}"\\n  },\\n  "layers": [ { "digest": "sha256:${"9".repeat(64)}" } ]\\n}\\n' ;;`,
    )
    .join("\n    ");
  writeFileSync(
    join(bin, "aws"),
    `#!/usr/bin/env bash
echo "aws $*" >> "${calls}"
case "$1 $2" in
  "sts get-caller-identity") echo 123456789012 ;;
  "ecr get-login-password") echo not-a-real-password ;;
  "ecr describe-images") case "$* " in
    ${describe}
    *) exit 254 ;; esac ;;
  "ecr batch-get-image") case "$* " in
    ${manifests}
    *) exit 254 ;; esac ;;
esac
`,
  );
  writeFileSync(
    join(bin, "docker"),
    `#!/usr/bin/env bash
echo "docker $*" >> "${calls}"
case "$1" in
  login) cat >/dev/null ;;
  image) case "$5" in # docker image inspect --format '{{.Id}}' <image>
${Object.entries(local)
  .map(([img, id]) => `    "${img}") echo ${id} ;;`)
  .join("\n")}
    *) exit 1 ;; esac ;;
esac
`,
  );
  for (const f of ["aws", "docker"]) chmodSync(join(bin, f), 0o755);
  const out = join(dir, "out");
  writeFileSync(out, "");
  const r = runStep(stepById("push").run, {
    PATH: `${bin}:${process.env.PATH}`,
    SHA,
    REGION: "me-south-1",
    ECR_REPOSITORY: "academorix/backend-selfhost",
    GITHUB_OUTPUT: out,
  });
  return { ...r, calls: readFileSync(calls, "utf8"), local };
}

test("the push: a tag already in ECR must hold this very image (digest compared), else the release is refused", () => {
  const repoUrl = "123456789012.dkr.ecr.me-south-1.amazonaws.com/academorix/backend-selfhost";
  // Nothing there yet: the three are pushed; the registry login ends with the step.
  const fresh = runPush({});
  assert.equal(fresh.status, 0, fresh.stdout + fresh.stderr);
  for (const t of [SHA, `scheduler-${SHA}`, `migrate-${SHA}`])
    assert.match(fresh.calls, new RegExp(`docker push -q ${repoUrl}:${t}\\n`));
  assert.match(fresh.calls, /docker logout 123456789012\.dkr\.ecr\.me-south-1\.amazonaws\.com\n$/);
  // Already there with this image (the config digest = the local image id, or the manifest digest = the id).
  const L = fresh.local;
  const same = runPush({
    [SHA]: [`sha256:${"1".repeat(64)}`, L[`academorix-backend:${SHA}`]],
    [`scheduler-${SHA}`]: [L[`academorix-scheduler:${SHA}`], `sha256:${"2".repeat(64)}`],
    [`migrate-${SHA}`]: [`sha256:${"3".repeat(64)}`, L[`academorix-migrate:${SHA}`]],
  });
  assert.equal(same.status, 0, same.stdout + same.stderr);
  assert.doesNotMatch(same.calls, /docker push/);
  assert.equal(same.stdout.match(/already in the repository, the same image/g)?.length, 3);
  // Already there with ANOTHER image: refused, nothing pushed, the login still ends.
  const other = runPush({
    [SHA]: [`sha256:${"1".repeat(64)}`, L[`academorix-backend:${SHA}`]],
    [`scheduler-${SHA}`]: [`sha256:${"4".repeat(64)}`, `sha256:${"5".repeat(64)}`],
  });
  assert.equal(other.status, 1);
  assert.match(
    other.stdout,
    new RegExp(`::error::scheduler-${SHA} is already in the repository with ANOTHER image`),
  );
  assert.doesNotMatch(other.calls, /docker push/);
  assert.match(other.calls, /docker logout /);
  assert.doesNotMatch(other.stdout + other.stderr, /not-a-real-password/);
});

test("the box gate of the release is a production gate (refused while BOX_GATE_POSTERS is empty)", () => {
  assert.equal(jobs["box-gate"].with.target, "production");
});

test("the runbook documents r4: no re-run, rollback_to, main's smoke, the digest check, BOX_GATE_POSTERS", () => {
  const md = readFileSync(join(repo, "infra", "selfhost", "RUNBOOK-PROD.md"), "utf8");
  const start = md.indexOf("## 4b. One-click release");
  const rest = md.slice(start + 5);
  const s = rest.slice(0, rest.search(/\n## /));
  for (const n of [
    "rollback_to",
    "run_attempt",
    "new dispatch",
    "BOX_GATE_POSTERS",
    "env -i",
    "workflow's own commit",
    "ANOTHER image",
    "WhatTheReleaseRoleReads",
  ])
    assert.ok(s.includes(n), n);
});
