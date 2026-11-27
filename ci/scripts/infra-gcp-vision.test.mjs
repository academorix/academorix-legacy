#!/usr/bin/env node
/* ACA-847 / ACA-841: the shape rules of the vision engine's Doha infrastructure (infra/gcp-vision) and its
   workflow (.github/workflows/infra-gcp-vision.yml). No cloud: the workflow is parsed, ci.sh and the
   bootstrap run in a temporary copy (the bootstrap with --dry-run, which prints commands only, and a gcloud
   stub that records any call), and the Terraform files are read as text. The plan-level shape (job size,
   lifecycle ages, bindings) is pinned again by `terraform test` with a mocked provider
   (infra/gcp-vision/tests/vision.tftest.hcl).

   Pinned here:
   - the gate: apply jobs only while vars.GCP_VISION_APPLY == 'true'; otherwise apply-off plans read-only
     and writes "apply off: owner's yes pending (GCP_VISION_APPLY)"; production after approve-production;
   - keyless CI (Workload Identity Federation), its own identities, never gcp-app's or gcp-ops';
   - Doha only (me-central1, staging included), every switch off in both tfvars, the signed DPIA first;
   - CMEK, public access prevention, uniform access on every bucket; no project-wide role, no public
     member, no secret value; the job is a Cloud Run JOB of 8 vCPU / 32 GiB with one task. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const root = join(repo, "infra", "gcp-vision");
const wfText = readFileSync(join(repo, ".github", "workflows", "infra-gcp-vision.yml"), "utf8");
const wf = parse(wfText);
const steps = (job) => job.steps ?? [];
const usesAuth = (job) =>
  steps(job).some((s) => String(s.uses ?? "").startsWith("google-github-actions/auth@"));
const authStep = (job) =>
  steps(job).find((s) => String(s.uses ?? "").startsWith("google-github-actions/auth@"));
const ifOf = (job) =>
  String(job.if ?? "")
    .replace(/\s+/g, " ")
    .trim();
/** The top-level `&&` conjuncts of an `if:` (parenthesised groups stay whole). */
const conjuncts = (s) => {
  const out = [];
  let depth = 0;
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "(") depth++;
    if (s[i] === ")") depth--;
    if (depth === 0 && s.startsWith(" && ", i)) {
      out.push(cur.trim());
      cur = "";
      i += 3;
      continue;
    }
    cur += s[i];
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
};

const SWITCH_ON = "vars.GCP_VISION_APPLY == 'true'";
const SWITCH_OFF = "vars.GCP_VISION_APPLY != 'true'";
const APPLY_JOBS = ["apply-staging", "approve-production", "apply-production"];
const SUMMARY = "apply off: owner's yes pending (GCP_VISION_APPLY)";

/** Terraform text without comments (# and // to end of line, outside strings is close enough here). */
const tfFiles = readdirSync(root).filter((f) => f.endsWith(".tf"));
const stripComments = (t) =>
  t
    .split("\n")
    .map((l) => l.replace(/(^|\s)(#|\/\/).*$/, ""))
    .join("\n");
const tf = Object.fromEntries(
  tfFiles.map((f) => [f, stripComments(readFileSync(join(root, f), "utf8"))]),
);
const allTf = Object.values(tf).join("\n");
/** The body of `resource "<type>" "<name>" { ... }` (brace-matched). */
const block = (text, header) => {
  const start = text.indexOf(header);
  assert.ok(start >= 0, `missing: ${header}`);
  let depth = 0;
  for (let i = text.indexOf("{", start); i < text.length; i++) {
    if (text[i] === "{") depth++;
    if (text[i] === "}") depth--;
    if (depth === 0) return text.slice(start, i + 1);
  }
  throw new Error(`unclosed: ${header}`);
};
const tfvars = (env) => readFileSync(join(root, "envs", `${env}.tfvars`), "utf8");

// --- workflow ----------------------------------------------------------------------------------------------

test("every job runs on ubuntu-latest (or is the reusable approval); actions pinned to commit SHAs", () => {
  for (const [id, job] of Object.entries(wf.jobs)) {
    if (job.uses) {
      assert.equal(job.uses, "./.github/workflows/approve-production.yml", id);
      continue;
    }
    assert.equal(job["runs-on"], "ubuntu-latest", id);
    for (const s of steps(job))
      if (s.uses) assert.match(s.uses, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, `${id}: ${s.uses}`);
  }
});

test("id-token: write exactly on the jobs that authenticate to Google; the default is read-only", () => {
  assert.deepEqual(wf.permissions, { contents: "read" });
  for (const [id, job] of Object.entries(wf.jobs)) {
    if (job.uses) continue;
    assert.equal(job.permissions?.["id-token"] === "write", usesAuth(job), id);
  }
});

test("Google auth is Workload Identity Federation only, with this root's own variables", () => {
  assert.doesNotMatch(wfText, /credentials_json|GOOGLE_APPLICATION_CREDENTIALS|secrets\.GCP/);
  for (const [id, job] of Object.entries(wf.jobs)) {
    const auth = authStep(job);
    if (!auth) continue;
    assert.equal(auth.with.workload_identity_provider, "${{ env.WIF_PROVIDER }}", id);
    assert.match(auth.with.service_account, /^\$\{\{ env\.(PLAN|DEPLOY)_SA \}\}$/, id);
    for (const v of Object.values(job.env ?? {}))
      if (/vars/.test(String(v))) assert.match(String(v), /GCP_VISION_/, `${id}: ${v}`);
  }
  // never the gcp-app (GCP_STAGING_* / GCP_PRODUCTION_*) or gcp-ops (GCP_OPS_*) identities or roots
  assert.doesNotMatch(
    wfText,
    /vars\.GCP_(STAGING|PRODUCTION|OPS)_|'GCP_\{0\}_|infra\/gcp-(app|ops)/,
  );
});

test("the plan runs on pull requests only, with the read-only identity and no Environment", () => {
  const plan = wf.jobs.plan;
  assert.match(ifOf(plan), /^github\.event_name == 'pull_request'/);
  assert.match(plan.env.PLAN_SA, /GCP_VISION_\{0\}_PLAN_SA/);
  assert.equal(plan.environment, undefined);
  assert.deepEqual(plan.strategy.matrix.env, ["staging", "production"]);
  for (const id of ["plan", "apply-off"]) {
    assert.equal(authStep(wf.jobs[id]).with.service_account, "${{ env.PLAN_SA }}", id);
    assert.equal(wf.jobs[id].environment, undefined, id);
  }
});

test("the switch: every apply job needs vars.GCP_VISION_APPLY == 'true' as a top-level condition", () => {
  for (const id of APPLY_JOBS)
    assert.ok(conjuncts(ifOf(wf.jobs[id])).includes(SWITCH_ON), `${id}: ${ifOf(wf.jobs[id])}`);
  for (const id of ["apply-staging", "apply-production"]) {
    assert.equal(wf.jobs[id].env.GCP_VISION_APPLY, "${{ vars.GCP_VISION_APPLY }}", id);
    assert.match(
      steps(wf.jobs[id]).find((s) => s.id === "ready").run,
      /ci\.sh ready-apply (staging|production)/,
      id,
    );
  }
  // the deploy identity appears only in the switched apply jobs
  for (const [id, job] of Object.entries(wf.jobs))
    if (/DEPLOY_SA/.test(JSON.stringify(job.env ?? {})))
      assert.ok(["apply-staging", "apply-production"].includes(id), id);
});

test("switch off: apply-off plans read-only on main and says why in the job summary", () => {
  const off = wf.jobs["apply-off"];
  const c = conjuncts(ifOf(off));
  assert.ok(c.includes(SWITCH_OFF), ifOf(off));
  assert.ok(c.includes("github.ref == 'refs/heads/main'"), ifOf(off));
  const why = steps(off)[0];
  assert.ok(why.run.includes(`line="${SUMMARY}"`), why.run);
  assert.match(why.run, /GITHUB_STEP_SUMMARY/);
  assert.equal(off.environment, undefined);
  assert.doesNotMatch(JSON.stringify(off), /ci\.sh apply|DEPLOY_SA/);
  // the two sides of the switch cover the same events, so exactly one of them runs on a push to main
  const rest = (id) =>
    conjuncts(ifOf(wf.jobs[id])).filter((x) => x !== SWITCH_ON && x !== SWITCH_OFF);
  assert.deepEqual(rest("apply-off"), rest("apply-staging"));
});

test("production applies only after approve-production, in Environment production, after staging", () => {
  const prod = wf.jobs["apply-production"];
  assert.deepEqual([].concat(prod.needs), ["approve-production"]);
  assert.equal(prod.environment, "production");
  assert.equal(
    ifOf(prod),
    SWITCH_ON,
    "the switch only, no always(): a refused or expired approval stops it",
  );
  const approve = wf.jobs["approve-production"];
  assert.deepEqual([].concat(approve.needs), ["apply-staging"]);
  assert.match(ifOf(approve), /needs\.apply-staging\.outputs\.applied == 'true'/);
  assert.equal(approve.with.track, "gcp-vision");
  assert.match(approve.with.what, /academorix-prod, me-central1/);
  assert.equal(wf.jobs["apply-staging"].environment, "staging");
  for (const [id, job] of Object.entries(wf.jobs)) {
    if (job.uses) continue;
    for (const s of steps(job)) {
      if (/ci\.sh apply production/.test(s.run ?? "")) assert.equal(id, "apply-production");
      if (/ci\.sh apply staging/.test(s.run ?? "")) assert.equal(id, "apply-staging");
    }
  }
});

test("the test job checks fmt, validate, terraform test (mocked), shellcheck and the bootstrap dry run", () => {
  const runs = steps(wf.jobs.test)
    .map((s) => s.run ?? "")
    .join("\n");
  for (const re of [
    /terraform fmt -check -recursive infra\/gcp-vision/,
    /terraform init -backend=false -input=false && terraform validate/,
    /^terraform test$/m,
    /shellcheck infra\/gcp-vision\/scripts\/ci\.sh infra\/gcp-vision\/scripts\/bootstrap\.sh/,
    /bootstrap\.sh --env staging --dry-run/,
    /bootstrap\.sh --env production --dry-run/,
  ])
    assert.match(runs, re);
});

// --- ci.sh ------------------------------------------------------------------------------------------------

/** A throwaway copy of the root, so tfvars can be edited; a terraform stub records any call. */
const sandbox = () => {
  const dir = mkdtempSync(join(tmpdir(), "gcp-vision-"));
  cpSync(join(root, "envs"), join(dir, "envs"), { recursive: true });
  cpSync(join(root, "scripts"), join(dir, "scripts"), { recursive: true });
  const marker = join(dir, "called");
  for (const tool of ["terraform", "gcloud"]) {
    writeFileSync(join(dir, tool), `#!/bin/sh\necho "${tool} $*" >> "${marker}"\n`);
    chmodSync(join(dir, tool), 0o755);
  }
  return { dir, marker, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
};
const ci = (sb, args, env = {}) =>
  spawnSync("bash", [join(sb.dir, "scripts", "ci.sh"), ...args], {
    encoding: "utf8",
    env: { PATH: `${sb.dir}:${process.env.PATH}`, ...env },
  });
const setVar = (sb, env, line) => {
  const f = join(sb.dir, "envs", `${env}.tfvars`);
  const name = line.split("=")[0].trim();
  const kept = readFileSync(f, "utf8")
    .split("\n")
    .filter((l) => !new RegExp(`^\\s*${name}\\s*=`).test(l));
  writeFileSync(f, [...kept, line].join("\n"));
};

test("ci.sh ready: both committed tfvars can plan (every switch off)", () => {
  const sb = sandbox();
  try {
    for (const env of ["staging", "production"])
      assert.equal(ci(sb, ["ready", env]).status, 0, env);
  } finally {
    sb.cleanup();
  }
});

test("ci.sh ready refuses any region but me-central1, in staging too", () => {
  const sb = sandbox();
  try {
    for (const [env, region] of [
      ["staging", "europe-west1"],
      ["production", "me-central2"],
    ]) {
      setVar(sb, env, `region = "${region}"`);
      const r = ci(sb, ["ready", env]);
      assert.equal(r.status, 1, env);
      assert.match(r.stdout, /region must be me-central1/);
    }
  } finally {
    sb.cleanup();
  }
});

test("ci.sh ready refuses the wrong project for the environment", () => {
  const sb = sandbox();
  try {
    setVar(sb, "production", 'project = "academorix-staging"');
    const r = ci(sb, ["ready", "production"]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /project must be academorix-prod/);
  } finally {
    sb.cleanup();
  }
});

test("ci.sh ready: a production switch needs the signed DPIA; a switch needs Encore's account", () => {
  const sb = sandbox();
  try {
    setVar(sb, "production", "enable_registry = true");
    let r = ci(sb, ["ready", "production"]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /assessment_signed is not true/);
    setVar(sb, "production", "assessment_signed = true");
    assert.equal(ci(sb, ["ready", "production"]).status, 0);
    setVar(sb, "staging", "enable_video_store = true");
    r = ci(sb, ["ready", "staging"]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /encore_service_account is not set/);
  } finally {
    sb.cleanup();
  }
});

test("ci.sh ready-apply and apply refuse without GCP_VISION_APPLY=true, before terraform runs", () => {
  const sb = sandbox();
  try {
    for (const value of [undefined, "", "false", "TRUE", "yes"]) {
      const env = value === undefined ? {} : { GCP_VISION_APPLY: value };
      const r = ci(sb, ["ready-apply", "staging"], env);
      assert.equal(r.status, 1, String(value));
      assert.ok(r.stdout.includes(SUMMARY), r.stdout);
      const a = ci(sb, ["apply", "production"], env);
      assert.equal(a.status, 1, String(value));
      assert.match(a.stderr, /apply refused/);
    }
    assert.equal(existsSync(sb.marker), false, "terraform was never called");
    assert.equal(ci(sb, ["ready-apply", "staging"], { GCP_VISION_APPLY: "true" }).status, 0);
  } finally {
    sb.cleanup();
  }
});

// --- bootstrap ----------------------------------------------------------------------------------------------

const bootstrap = (sb, args) =>
  spawnSync("bash", [join(sb.dir, "scripts", "bootstrap.sh"), ...args], {
    encoding: "utf8",
    env: { PATH: `${sb.dir}:${process.env.PATH}` },
  });

test("bootstrap --dry-run prints the commands and calls nothing; region fixed to me-central1", () => {
  const sb = sandbox();
  try {
    for (const env of ["staging", "production"]) {
      const r = bootstrap(sb, ["--env", env, "--dry-run"]);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /DRY RUN/);
      assert.doesNotMatch(r.stdout, /\b(?:europe|us|asia)-[a-z]+\d\b|me-central2/);
    }
    assert.equal(existsSync(sb.marker), false, "no gcloud call in a dry run");
    assert.notEqual(
      bootstrap(sb, ["--env", "staging", "--region", "europe-west1", "--dry-run"]).status,
      0,
    );
  } finally {
    sb.cleanup();
  }
});

test("bootstrap: its own WIF gate (this workflow on main in an Environment), its own identities", () => {
  const sb = sandbox();
  try {
    const out = bootstrap(sb, ["--env", "production", "--dry-run"]).stdout;
    assert.ok(
      out.includes(
        'assertion.job_workflow_ref == "academorix/academorix-legacy/.github/workflows/infra-gcp-vision.yml@refs/heads/main"',
      ),
    );
    assert.ok(out.includes('"vision-apply-" + assertion.environment : "vision-plan"'));
    assert.ok(out.includes("attribute.gate/vision-apply-production"));
    assert.ok(out.includes("attribute.gate/vision-plan"));
    assert.doesNotMatch(
      out,
      /attribute\.gate\/(apply-|plan\b)/,
      "never the gcp-app / gcp-ops gate values",
    );
    assert.doesNotMatch(out, /keys create|credentials_json/);
    assert.doesNotMatch(out, /GCP_VISION_APPLY --/, "the switch is the owner's separate step");
  } finally {
    sb.cleanup();
  }
});

test("bootstrap: the runtime custom roles carry exactly the permissions the brief allows", () => {
  const text = readFileSync(join(root, "scripts", "bootstrap.sh"), "utf8");
  const perms = (id) => {
    const m = text.match(new RegExp(`role ${id} "[^"]*" \\\\\\n\\s*"([^"]+)"`));
    assert.ok(m, id);
    return m[1].split(",").sort();
  };
  assert.deepEqual(perms("academorixVisionJobRunner"), [
    "run.executions.get",
    "run.executions.list",
    "run.jobs.runWithOverrides",
  ]);
  assert.deepEqual(perms("academorixVisionApiUploads"), [
    "storage.objects.create",
    "storage.objects.delete",
    "storage.objects.get",
    "storage.objects.list",
  ]);
  assert.deepEqual(perms("academorixVisionApiResults"), [
    "storage.objects.delete",
    "storage.objects.get",
  ]);
  // the worker's account is created with no role; Terraform grants it bucket-prefix access only
  assert.doesNotMatch(
    text,
    /project_grant "serviceAccount:\$\{WORKER_SA\}"|--member="serviceAccount:\$\{WORKER_SA\}"/,
  );
});

// --- terraform text ---------------------------------------------------------------------------------------------

test("Doha only: the region validation, both tfvars, and no other region anywhere in the root", () => {
  assert.match(
    block(tf["variables.tf"], 'variable "region"'),
    /condition\s+= var\.region == "me-central1"/,
  );
  for (const env of ["staging", "production"])
    assert.match(tfvars(env), /^region\s+= "me-central1"$/m, env);
  const regions = (t) =>
    t.match(/\b(?:us|europe|asia|me|africa|northamerica|southamerica|australia)-[a-z]+\d\b/g) ?? [];
  for (const [f, t] of Object.entries({
    ...tf,
    staging: tfvars("staging"),
    production: tfvars("production"),
  }))
    for (const r of regions(t)) assert.equal(r, "me-central1", `${f}: ${r}`);
});

test("every switch defaults off and is off in both tfvars; production has not signed the DPIA", () => {
  const switches = [
    "enable_video_store",
    "enable_eval_bucket",
    "enable_registry",
    "enable_models_bucket",
    "enable_worker_job",
  ];
  for (const s of switches) {
    assert.match(block(tf["variables.tf"], `variable "${s}"`), /default\s+= false/, s);
    for (const env of ["staging", "production"])
      assert.match(tfvars(env), new RegExp(`^${s}\\s+= false$`, "m"), `${env}: ${s}`);
  }
  assert.match(block(tf["variables.tf"], 'variable "assessment_signed"'), /default\s+= false/);
  assert.match(tfvars("production"), /^assessment_signed = false$/m);
  // every resource and data source is counted by a switch (or keyed by the enabled buckets)
  for (const m of allTf.matchAll(/^(resource|data) "([\w]+)" "([\w]+)" \{/gm)) {
    const body = block(allTf, m[0]);
    assert.match(
      body,
      /^\s+(count\s+= (var\.enable_\w+|local\.any_bucket) \? 1 : 0|for_each\s+= local\.bucket_keys)$/m,
      `${m[2]}.${m[3]}`,
    );
  }
});

test("every bucket: CMEK, uniform access, public access prevention enforced, no force_destroy, in var.region", () => {
  const buckets = [...allTf.matchAll(/^resource "google_storage_bucket" "(\w+)"/gm)].map(
    (m) => m[1],
  );
  assert.deepEqual(buckets.sort(), ["eval", "models", "video"]);
  for (const b of buckets) {
    const body = block(tf["storage.tf"], `resource "google_storage_bucket" "${b}"`);
    assert.match(body, /location\s+= var\.region/, b);
    assert.match(body, /uniform_bucket_level_access = true/, b);
    assert.match(body, /public_access_prevention\s+= "enforced"/, b);
    assert.match(body, /force_destroy\s+= false/, b);
    assert.match(
      body,
      new RegExp(`default_kms_key_name = google_kms_crypto_key\\.${b}\\[0\\]\\.id`),
      b,
    );
  }
  for (const b of ["video", "eval"]) {
    const body = block(tf["storage.tf"], `resource "google_storage_bucket" "${b}"`);
    assert.match(body, /versioning \{\s+enabled = false\s+\}/, b);
    assert.match(body, /retention_duration_seconds = 0/, b);
  }
  // the store of children's footage and its key are never destroyed by a switch
  for (const header of [
    'resource "google_storage_bucket" "video"',
    'resource "google_kms_crypto_key" "video"',
  ])
    assert.match(block(allTf, header), /prevent_destroy = true/, header);
});

test("keys: one Doha key ring, every key rotated; the key policy is the Cloud Storage agent only", () => {
  assert.match(
    block(tf["main.tf"], 'resource "google_kms_key_ring" "vision"'),
    /location = var\.region/,
  );
  for (const k of ["video", "eval", "models"])
    assert.match(
      block(tf["main.tf"], `resource "google_kms_crypto_key" "${k}"`),
      /rotation_period\s+= local\.rotation_period/,
      k,
    );
  const keyPolicy = block(tf["main.tf"], 'data "google_iam_policy" "key"');
  assert.match(keyPolicy, /roles\/cloudkms\.cryptoKeyEncrypterDecrypter/);
  assert.match(keyPolicy, /google_storage_project_service_account\.gcs\[0\]\.email_address/);
});

test("least privilege: no project-wide role, no additive grant, no public member, no secret value", () => {
  assert.doesNotMatch(
    allTf,
    /google_project_iam_|_iam_member"|_iam_binding"/,
    "authoritative *_iam_policy only",
  );
  assert.doesNotMatch(allTf, /allUsers|allAuthenticatedUsers/);
  assert.doesNotMatch(allTf, /google_secret_manager_secret_version|secret_key_ref|value_source/);
  assert.doesNotMatch(
    allTf,
    /google_service_account"|google_service_account_key/,
    "identities come from the owner's bootstrap",
  );
  const policies = [...allTf.matchAll(/^resource "(\w+_iam_policy)" "(\w+)"/gm)]
    .map((m) => `${m[1]}.${m[2]}`)
    .sort();
  assert.deepEqual(policies, [
    "google_cloud_run_v2_job_iam_policy.worker",
    "google_kms_crypto_key_iam_policy.bucket_key",
    "google_storage_bucket_iam_policy.eval",
    "google_storage_bucket_iam_policy.models",
    "google_storage_bucket_iam_policy.video",
  ]);
});

test("bindings: the API runs one job; the worker reads raw/ and creates under derived/ only", () => {
  const job = block(tf["job.tf"], 'data "google_iam_policy" "job"');
  assert.match(job, /role\s+= local\.roles\.job_runner\s+members = \[local\.api_member\]/);
  assert.equal((job.match(/binding \{/g) ?? []).length, 1);
  const st = tf["storage.tf"];
  const video = st.slice(
    st.indexOf("video_bindings = concat("),
    st.indexOf('data "google_iam_policy" "video"'),
  );
  const entries = [
    ...video.matchAll(
      /\{\s+role\s+= ([^\n]+)\s+member\s+= ([^\n]+)\s+title\s+= [^\n]+\s+expression = ([^\n]+)\s+\}/g,
    ),
  ].map((m) => [m[1].trim(), m[2].trim(), m[3].trim()]);
  assert.deepEqual(entries, [
    [
      "local.roles.api_uploads",
      "local.api_member",
      '"resource.name == \\"${local.video_bucket_name}\\" || ${local.under.raw}"',
    ],
    ["local.roles.api_results", "local.api_member", "local.under.derived"],
    ['"roles/storage.objectViewer"', "local.worker_member", "local.under.raw"],
    ['"roles/storage.objectCreator"', "local.worker_member", "local.under.derived"],
  ]);
  assert.match(
    video,
    /var\.enable_worker_job \? \[/,
    "the worker's grants exist only with the job",
  );
  assert.match(
    tf["main.tf"],
    /worker_sa\s+= "academorix-vision-worker@\$\{var\.project\}\.iam\.gserviceaccount\.com"/,
  );
  assert.match(block(tf["main.tf"], "under = {"), /resource\.name\.startsWith/);
});

test("the job: a Cloud Run JOB (no service), 8 vCPU / 32 GiB, one task, timeout and retries within Cloud Run's limits", () => {
  assert.doesNotMatch(allTf, /google_cloud_run_v2_service|google_cloud_run_service/);
  const job = block(tf["job.tf"], 'resource "google_cloud_run_v2_job" "worker"');
  assert.match(job, /task_count\s+= 1/);
  assert.match(job, /parallelism = 1/);
  assert.match(job, /cpu\s+= local\.job_cpu/);
  assert.match(job, /memory = local\.job_memory/);
  assert.match(job, /location\s+= var\.region/);
  assert.match(job, /service_account\s+= local\.worker_sa/);
  assert.match(tf["main.tf"], /job_cpu\s+= "8"/);
  assert.match(tf["main.tf"], /job_memory = "32Gi"/);
  assert.match(
    block(tf["variables.tf"], 'variable "task_timeout_hours"'),
    /var\.task_timeout_hours <= 168/,
  );
  assert.match(block(tf["variables.tf"], 'variable "max_retries"'), /var\.max_retries <= 10/);
  // plain settings only; the per-job enrol token comes in the run overrides (ADR 0045)
  const envNames = [...job.matchAll(/name\s+= "([A-Z0-9_]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(envNames, [
    "VIDEO_BUCKET",
    "VIDEO_CALLBACK_URL",
    "VIDEO_DERIVED_PREFIX",
    "VIDEO_RAW_PREFIX",
    "WEIGHTS_BUCKET",
    "WEIGHTS_KEY",
    "WEIGHTS_SHA256",
  ]);
  assert.match(block(tf["variables.tf"], 'variable "worker_image"'), /@sha256:\[0-9a-f\]\{64\}\$/);
});

test("detector weights: a setting, never a football fine-tune (CTO ruling, 27 Nov)", () => {
  assert.match(
    block(tf["variables.tf"], 'variable "weights_key"'),
    /!can\(regex\("football", lower\(var\.weights_key\)\)\)/,
  );
  assert.match(
    block(tf["variables.tf"], 'variable "weights_sha256"'),
    /\^884bb351\[0-9a-f\]\{52\}c600\$/,
  );
  for (const env of ["staging", "production"])
    assert.doesNotMatch(tfvars(env), /football|884bb351/, env);
});
