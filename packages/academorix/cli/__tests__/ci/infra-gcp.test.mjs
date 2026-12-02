#!/usr/bin/env node
/* ACA-2103 piece 2: the shape rules of .github/workflows/infra-gcp.yml (GCP Terraform): hosted
   runners only, SHA-pinned actions, id-token only where Google auth happens, no JSON keys, and
   production applied only after approve-production inside Environment `production`.
   figentra-ops (ACA-2121, ACA-2119, ACA-2122): PRODUCTION ONLY (owner decision 27 Nov, no staging ops path
   anywhere); the root in the plan / apply / drift jobs with its own identities, its own approval, the
   digest-preserving image mirror, infra/figentra-ops/scripts/ci.sh and the bootstrap's --root figentra-ops (run with
   --dry-run only: it prints the commands, changes nothing). ACA-2121 apply switch: the figentra-ops apply jobs run
   only while vars.FIGENTRA_OPS_APPLY == 'true' (the owner's step after the cost yes) and the production approval;
   otherwise ops-apply-off plans read-only and says why in the job summary. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const text = readFileSync(join(repo, ".github", "workflows", "infra-gcp.yml"), "utf8");
const wf = parse(text);
const steps = (job) => job.steps ?? [];
const usesAuth = (job) =>
  steps(job).some((s) => String(s.uses ?? "").startsWith("google-github-actions/auth@"));

test("every job runs on ubuntu-latest (or is the reusable approval)", () => {
  for (const [id, job] of Object.entries(wf.jobs)) {
    if (job.uses) {
      assert.equal(job.uses, "./.github/workflows/approve-production.yml", id);
      continue;
    }
    assert.equal(job["runs-on"], "ubuntu-latest", id);
  }
});

test("every action is pinned to a commit SHA", () => {
  for (const [id, job] of Object.entries(wf.jobs))
    for (const s of steps(job))
      if (s.uses) assert.match(s.uses, /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, `${id}: ${s.uses}`);
});

test("id-token: write exactly on the jobs that authenticate to Google; workflow default is read-only", () => {
  assert.deepEqual(wf.permissions, { contents: "read" });
  for (const [id, job] of Object.entries(wf.jobs)) {
    if (job.uses) continue;
    assert.equal(job.permissions?.["id-token"] === "write", usesAuth(job), id);
  }
});

test("Google auth is Workload Identity Federation only (no JSON keys)", () => {
  assert.doesNotMatch(text, /credentials_json|GOOGLE_APPLICATION_CREDENTIALS|secrets\.GCP/);
  for (const job of Object.values(wf.jobs))
    for (const s of steps(job))
      if (String(s.uses ?? "").startsWith("google-github-actions/auth@")) {
        assert.ok(s.with.workload_identity_provider);
        assert.ok(s.with.service_account);
      }
});

test("production applies only after approve-production, in Environment production, from main via staging", () => {
  const prod = wf.jobs["apply-production"];
  assert.deepEqual([].concat(prod.needs), ["approve-production"]);
  assert.equal(prod.environment, "production");
  assert.equal(prod.if, undefined, "no always(): a refused or expired approval stops it");
  assert.deepEqual([].concat(wf.jobs["approve-production"].needs), ["apply-staging"]);
  const staging = wf.jobs["apply-staging"];
  assert.equal(staging.environment, "staging");
  assert.match(staging.if, /github\.ref == 'refs\/heads\/main'/);
  for (const [id, job] of Object.entries(wf.jobs))
    if (!job.uses && steps(job).some((s) => /ci\.sh apply production/.test(s.run ?? "")))
      assert.ok(["apply-production", "apply-ops-production"].includes(id), id);
});

test("pull requests and drift use the read-only plan identity, never the deploy one", () => {
  for (const id of ["plan", "drift", "ops-apply-off"]) {
    const auth = steps(wf.jobs[id]).find((s) =>
      String(s.uses ?? "").startsWith("google-github-actions/auth@"),
    );
    assert.match(auth.with.service_account, /PLAN_SA/, id);
    assert.equal(wf.jobs[id].environment, undefined, id);
  }
});

// --- figentra-ops ---------------------------------------------------------------------------------------

test("figentra-ops is a root of the test, plan and drift matrices, production only (no staging ops infra)", () => {
  for (const id of ["test", "plan", "drift"])
    assert.deepEqual(wf.jobs[id].strategy.matrix.root, ["gcp-app", "figentra-ops"], id);
  for (const id of ["plan", "drift"]) {
    assert.deepEqual(wf.jobs[id].strategy.matrix.env, ["staging", "production"], id);
    // owner decision 27 Nov: the ops root has no staging, so its staging leg is excluded
    assert.deepEqual(
      wf.jobs[id].strategy.matrix.exclude,
      [{ root: "figentra-ops", env: "staging" }],
      id,
    );
  }
});

test("no staging ops path anywhere: no staging ops job, variable, tfvars or bootstrap run", () => {
  assert.equal(wf.jobs["apply-ops-staging"], undefined);
  assert.doesNotMatch(
    text,
    /FIGENTRA_OPS_STAGING_|--root figentra-ops --env staging|figentra-ops\/scripts\/ci\.sh \S+ "?staging/,
  );
  for (const [id, job] of Object.entries(wf.jobs))
    if (/ops/.test(id)) assert.doesNotMatch(JSON.stringify(job), /staging/, id);
  assert.throws(() => readFileSync(join(repo, "infra/figentra-ops/envs/staging.tfvars")), /ENOENT/);
  assert.throws(
    () => readFileSync(join(repo, "infra/figentra-ops/envs/staging.gcs.tfbackend")),
    /ENOENT/,
  );
});

test("plan and drift take each root's own read-only identity (FIGENTRA_OPS_* for figentra-ops, never a fallback)", () => {
  for (const id of ["plan", "drift"]) {
    const env = wf.jobs[id].env;
    for (const [k, suffix] of [
      ["WIF_PROVIDER", "WIF_PROVIDER"],
      ["PLAN_SA", "PLAN_SA"],
    ]) {
      const v = env[k].replace(/\s+/g, " ");
      assert.ok(
        v.includes(
          `vars[format('{0}_{1}_${suffix}', matrix.root == 'figentra-ops' && 'FIGENTRA_OPS' || 'GCP', matrix.env == 'production' && 'PRODUCTION' || 'STAGING')]`,
        ),
        `${id}.${k}: ${v}`,
      );
    }
    const ready = steps(wf.jobs[id]).find((s) => s.id === "ready").run;
    assert.match(ready, /infra\/\$\{\{ matrix\.root \}\}\/scripts\/ci\.sh ready/);
  }
});

test("figentra-ops applies production only after its own approval, in Environment production, behind the switch", () => {
  const approve = wf.jobs["approve-ops-production"];
  assert.equal(approve.uses, "./.github/workflows/approve-production.yml");
  assert.deepEqual([].concat(approve.needs), ["test"]);
  assert.match(approve.if, /github\.ref == 'refs\/heads\/main'/);
  assert.equal(approve.with.track, "figentra-ops");
  assert.match(approve.with.what, /figentra-ops/);
  const prod = wf.jobs["apply-ops-production"];
  assert.deepEqual([].concat(prod.needs), ["approve-ops-production"]);
  assert.equal(prod.environment, "production");
  assert.equal(
    prod.if,
    "vars.FIGENTRA_OPS_APPLY == 'true'",
    "the switch only, no always(): a refused or expired approval stops it",
  );
  assert.equal(prod.env.DEPLOY_SA, "${{ vars.FIGENTRA_OPS_PRODUCTION_DEPLOY_SA }}");
  assert.equal(
    prod.env.FIGENTRA_OPS_APPLY,
    "${{ vars.FIGENTRA_OPS_APPLY }}",
    "repeated inside the job",
  );
  assert.match(
    steps(prod).find((s) => s.id === "ready").run,
    /figentra-ops\/scripts\/ci\.sh ready-apply production/,
  );
  // the old second hold is folded into the one switch
  assert.doesNotMatch(text, /FIGENTRA_OPS_PRODUCTION_APPLY_OK/);
});

test("the two roots never use each other's deploy identity", () => {
  for (const id of ["apply-staging", "apply-production"])
    assert.doesNotMatch(JSON.stringify(wf.jobs[id]), /FIGENTRA_OPS_|figentra-ops/, id);
  const job = JSON.stringify(wf.jobs["apply-ops-production"]);
  assert.doesNotMatch(job, /vars\.GCP_(STAGING|PRODUCTION)_|infra\/gcp-app/);
});

test("the image mirror runs in the ops apply job only, after Google auth and before terraform apply", () => {
  const s = steps(wf.jobs["apply-ops-production"]);
  const auth = s.findIndex((x) => String(x.uses ?? "").startsWith("google-github-actions/auth@"));
  const mirror = s.findIndex((x) => /ci\.sh mirror production/.test(x.run ?? ""));
  const apply = s.findIndex((x) => /ci\.sh apply production/.test(x.run ?? ""));
  assert.ok(auth >= 0 && auth < mirror && mirror < apply, `${auth} ${mirror} ${apply}`);
  assert.match(s[mirror].run, /skopeo login -u oauth2accesstoken --password-stdin/);
  for (const [id, job] of Object.entries(wf.jobs))
    if (id !== "apply-ops-production")
      assert.doesNotMatch(JSON.stringify(job), /ci\.sh mirror/, id);
});

// --- the figentra-ops apply switch (ACA-2121): nothing is created before the owner's cost yes ----------------

const SWITCH = "vars.FIGENTRA_OPS_APPLY == 'true'";
const OFF = "vars.FIGENTRA_OPS_APPLY != 'true'";
const OPS_APPLY_JOBS = ["approve-ops-production", "apply-ops-production"];
const SUMMARY =
  "figentra-ops apply is off: FIGENTRA_OPS_APPLY is not 'true' (the owner sets it after the cost yes; see apps/academorix/docs/src/internal/runbooks/gcp-infra.md)";
const ifOf = (job) =>
  String(job.if ?? "")
    .replace(/\s+/g, " ")
    .trim();
/** `s` split on the operator `op` outside parentheses (parenthesised groups stay whole). */
const splitTop = (s, op) => {
  const out = [];
  let depth = 0;
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "(") depth++;
    if (s[i] === ")") depth--;
    if (depth === 0 && s.startsWith(` ${op} `, i)) {
      out.push(cur.trim());
      cur = "";
      i += op.length + 1;
      continue;
    }
    cur += s[i];
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
};
const conjuncts = (job) => splitTop(ifOf(job), "&&");

test("every figentra-ops apply job runs only while vars.FIGENTRA_OPS_APPLY == 'true' (a top-level &&, never always())", () => {
  for (const id of OPS_APPLY_JOBS) {
    const job = wf.jobs[id];
    assert.equal(splitTop(ifOf(job), "||").length, 1, `${id}: no top-level ||`);
    assert.ok(conjuncts(job).includes(SWITCH), `${id}: ${ifOf(job)}`);
    assert.doesNotMatch(ifOf(job), /always\(\)|failure\(\)|cancelled\(\)/, id);
  }
  // whatever job applies or mirrors figentra-ops, or takes its deploy identity, is one of them
  for (const [id, job] of Object.entries(wf.jobs)) {
    const s = JSON.stringify(job);
    if (/figentra-ops\/scripts\/ci\.sh (apply|mirror)|FIGENTRA_OPS_PRODUCTION_DEPLOY_SA/.test(s))
      assert.ok(OPS_APPLY_JOBS.includes(id), `${id} applies figentra-ops outside the switch`);
  }
});

test("with the switch off, ops-apply-off plans figentra-ops production read-only and writes why in the job summary", () => {
  const off = wf.jobs["ops-apply-off"];
  const approve = wf.jobs["approve-ops-production"];
  assert.deepEqual([].concat(off.needs), ["test"]);
  // the exact complement of the approval's condition: same trigger, switch negated
  assert.deepEqual(
    conjuncts(off),
    conjuncts(approve).map((c) => (c === SWITCH ? OFF : c)),
  );
  assert.equal(off.environment, undefined, "no Environment: never the deploy identity");
  assert.equal(off.strategy, undefined, "production only: no matrix");
  assert.equal(off.env.WIF_PROVIDER, "${{ vars.FIGENTRA_OPS_PRODUCTION_WIF_PROVIDER }}");
  assert.equal(off.env.PLAN_SA, "${{ vars.FIGENTRA_OPS_PRODUCTION_PLAN_SA }}");
  const s = steps(off);
  const why = s[0];
  assert.equal(why.if, undefined, "always written first, bootstrapped or not");
  assert.ok(why.run.includes(SUMMARY), why.run);
  assert.match(why.run, />> "\$GITHUB_STEP_SUMMARY"/);
  const plan = s.find((x) => /ci\.sh"? plan|"\$s" plan/.test(x.run ?? ""));
  assert.ok(plan, "a plan step");
  assert.match(plan.run, /"\$s" plan production -lock=false/);
  assert.match(plan.run, /GITHUB_STEP_SUMMARY/);
  const job = JSON.stringify(off);
  assert.doesNotMatch(job, /ci\.sh apply|ci\.sh mirror|DEPLOY_SA|gcp-app|approve-production/);
  assert.equal(text.split(SUMMARY).length, 2, "the summary line, once");
});

test("plan-on-PR, drift and every gcp-app job carry no apply switch; the gcp-app apply chain is unchanged", () => {
  for (const [id, job] of Object.entries(wf.jobs))
    if (![...OPS_APPLY_JOBS, "ops-apply-off"].includes(id))
      assert.doesNotMatch(JSON.stringify(job), /FIGENTRA_OPS_APPLY\b/, id);
  assert.equal(
    ifOf(wf.jobs.plan),
    "github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository",
  );
  assert.equal(
    ifOf(wf.jobs.drift),
    "github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && inputs.action == 'drift')",
  );
  assert.equal(
    ifOf(wf.jobs["apply-staging"]),
    "github.ref == 'refs/heads/main' && (github.event_name == 'push' || (github.event_name == 'workflow_dispatch' && inputs.action == 'apply'))",
  );
  assert.deepEqual(
    conjuncts(wf.jobs["approve-ops-production"]).filter((c) => c !== SWITCH),
    conjuncts(wf.jobs["apply-staging"]),
    "the ops approval takes the same main-only trigger as the gcp-app apply",
  );
  assert.equal(
    ifOf(wf.jobs["approve-production"]),
    "needs.apply-staging.outputs.applied == 'true'",
  );
  assert.equal(wf.jobs["apply-production"].if, undefined);
});

test("the runbook gives the owner the switch: FIGENTRA_OPS_APPLY=true after the cost yes, and how to turn it off", () => {
  const rb = readFileSync(
    join(repo, "apps/academorix/docs/src/internal/runbooks/gcp-infra.md"),
    "utf8",
  );
  assert.match(rb, /FIGENTRA_OPS_APPLY=true/);
  assert.match(rb, /Settings → Secrets and variables → Actions → Variables/);
  assert.match(rb, /gh variable delete FIGENTRA_OPS_APPLY/);
  assert.match(rb, /`ops-apply-off`/);
});

test("the no-cloud test job shellchecks the ops script and dry-runs the ops bootstrap (production only)", () => {
  const t = steps(wf.jobs.test);
  assert.match(
    t.find((s) => (s.run ?? "").startsWith("shellcheck")).run,
    /infra\/figentra-ops\/scripts\/ci\.sh/,
  );
  const dry = t.find((s) => /bootstrap/.test(s.name ?? "")).run;
  assert.match(dry, /--root figentra-ops --env production --dry-run/);
  assert.doesNotMatch(dry, /--root figentra-ops --env staging/);
});

// --- infra/figentra-ops/scripts/ci.sh, run for real against copies of the env files ---------------------

/** Run the ops `ci.sh <cmd> <env>` in a copy whose env file is `tfvars` (default: the committed one). */
function ops(cmd, env, tfvars, vars = {}) {
  const dir = mkdtempSync(join(tmpdir(), "figentra-ops-ci-"));
  try {
    for (const p of ["scripts", "envs", "images.json"])
      cpSync(join(repo, "infra/figentra-ops", p), join(dir, "infra/figentra-ops", p), {
        recursive: true,
      });
    if (tfvars !== undefined)
      writeFileSync(join(dir, "infra/figentra-ops/envs", `${env}.tfvars`), tfvars);
    const r = spawnSync("bash", [join(dir, "infra/figentra-ops/scripts/ci.sh"), cmd, env], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, ...vars },
    });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const committed = (env) =>
  readFileSync(join(repo, "infra/figentra-ops/envs", `${env}.tfvars`), "utf8");
// The committed file carries the CTO's access rulings (27 Nov); `undecided` drops GlitchTip's decision again.
const decided = (env) => committed(env);
const undecided = (env) => committed(env).replace(/^public_ingestion\s*=.*$/m, "");

test("ops ci.sh refuses staging for every command: the ops root is production only", () => {
  for (const cmd of [
    "ready",
    "ready-apply",
    "registry",
    "images",
    "mirror",
    "init",
    "plan",
    "apply",
  ]) {
    const r = ops(cmd, "staging", undefined, { FIGENTRA_OPS_APPLY: "true" });
    assert.equal(r.status, 2, `${cmd}: ${r.out}`);
    assert.match(r.out, /no staging environment \(production only/, cmd);
  }
});

test("ops ci.sh ready: the committed file is ready (CTO ruling 1); without public_ingestion it says why", () => {
  const r = ops("ready", "production");
  assert.equal(r.status, 0, r.out);
  const u = ops("ready", "production", undecided("production"));
  assert.equal(u.status, 1, u.out);
  assert.match(u.out, /public_ingestion is not decided/);
  // CTO 27 Nov: Chatwoot's Cloudflare Access decision has no default either
  const c = ops(
    "ready",
    "production",
    committed("production").replace(/^chatwoot_behind_cloudflare_access\s*=.*$/m, ""),
  );
  assert.equal(c.status, 1, c.out);
  assert.match(c.out, /chatwoot_behind_cloudflare_access is not decided/);
});

test("ops ci.sh ready refuses a project or region outside the rulings (never an app project)", () => {
  for (const other of [
    "academorix-prod",
    "academorix-staging",
    "academorix-ops",
    "figentra-ops-staging",
    "figentra-tools",
  ]) {
    const prod = decided("production").replace(
      'project     = "figentra-ops"',
      `project = "${other}"`,
    );
    const r = ops("ready", "production", prod);
    assert.equal(r.status, 1, other);
    assert.match(r.out, /project must be figentra-ops,/, other);
  }
  const reg = decided("production").replace(
    'region      = "me-central1"',
    'region = "europe-west1"',
  );
  assert.match(ops("ready", "production", reg).out, /region must be me-central1/);
});

test("ops ci.sh ready-apply: refused unless the owner's switch FIGENTRA_OPS_APPLY is exactly true", () => {
  for (const v of [undefined, "", "TRUE", "1", "yes", "false"]) {
    const r = ops(
      "ready-apply",
      "production",
      decided("production"),
      v === undefined ? {} : { FIGENTRA_OPS_APPLY: v },
    );
    assert.equal(r.status, 1, String(v));
    assert.match(r.out, /FIGENTRA_OPS_APPLY/);
  }
  const ok = ops("ready-apply", "production", decided("production"), {
    FIGENTRA_OPS_APPLY: "true",
  });
  assert.equal(ok.status, 0, ok.out);
  // the switch does not hide the other reasons
  const both = ops("ready-apply", "production", undecided("production"), {});
  assert.match(both.out, /public_ingestion/);
  assert.match(both.out, /FIGENTRA_OPS_APPLY/);
});

test("ops ci.sh images: every images.json pin goes to the ops registry with the SAME digest", () => {
  const pins = JSON.parse(
    readFileSync(join(repo, "infra/figentra-ops/images.json"), "utf8"),
  ).images;
  const reg = "me-central1-docker.pkg.dev/figentra-ops";
  const r = ops("images", "production");
  assert.equal(r.status, 0, r.out);
  const lines = r.out.trim().split("\n");
  assert.equal(lines.length, Object.keys(pins).length);
  for (const p of Object.values(pins))
    assert.ok(
      lines.includes(
        `${p.source}@${p.digest} ${reg}/${p.repository}/${p.name}:${p.tag} ${p.digest}`,
      ),
      p.source,
    );
  assert.equal(ops("registry", "production").out.trim(), reg.split("/")[0]);
  const script = readFileSync(join(repo, "infra/figentra-ops/scripts/ci.sh"), "utf8");
  assert.match(script, /skopeo copy --all --preserve-digests/);
  assert.match(script, /\[ "\$got" = "\$digest" \]/);
});

// --- infra/gcp-bootstrap.sh --root figentra-ops (dry run only) --------------------------------------------

const bootstrap = (...args) => {
  const r = spawnSync("bash", [join(repo, "infra/gcp-bootstrap.sh"), ...args], {
    encoding: "utf8",
    env: { PATH: process.env.PATH },
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};
const cmds = (out) => out.split("\n").filter((l) => l.startsWith("+ "));

test("bootstrap figentra-ops: the ops tools' own project in Doha, created by the owner, never by the script", () => {
  for (const [env, project] of [["production", "figentra-ops"]]) {
    const r = bootstrap("--root", "figentra-ops", "--env", env, "--dry-run");
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, new RegExp(`## 0\\. Project ${project} \\(OWNER`));
    assert.match(r.out, new RegExp(`gcloud projects create ${project} `));
    assert.match(r.out, new RegExp(`gcloud billing projects link ${project} `));
    const c = cmds(r.out);
    assert.ok(c.length > 30);
    assert.ok(
      c.every((l) => !/projects create|billing/.test(l)),
      "printed as a step, never run",
    );
    assert.ok(
      c.every((l) =>
        new RegExp(`--project ${project} |projects add-iam-policy-binding ${project} `).test(l),
      ),
      `${env}: one project only`,
    );
    assert.doesNotMatch(r.out, /academorix-prod\b|academorix-staging\b|europe-west1/, env);
    assert.ok(
      c.some((l) =>
        l.includes(`storage buckets create gs://${project}-tfstate --location=me-central1 `),
      ),
      env,
    );
  }
});

test("bootstrap figentra-ops enables the root's APIs (Direct VPC egress: no connector)", () => {
  const api = cmds(
    bootstrap("--root", "figentra-ops", "--env", "production", "--dry-run").out,
  ).find((l) => l.includes("services enable"));
  for (const a of [
    "run",
    "sqladmin",
    "redis",
    "secretmanager",
    "artifactregistry",
    "compute",
    "servicenetworking",
    "cloudscheduler",
    "iam",
    "iamcredentials",
    "sts",
    "storage",
    "certificatemanager",
  ])
    assert.match(api, new RegExp(` ${a}\\.googleapis\\.com`), a);
  assert.doesNotMatch(api, /vpcaccess/);
});

test("bootstrap figentra-ops: the load-balancer path's roles, project-wide in the ops project only", () => {
  const c = cmds(bootstrap("--root", "figentra-ops", "--env", "production", "--dry-run").out);
  const P = "figentra-ops";
  for (const [member, role] of [
    ["tf-ops-deploy", "roles/compute.loadBalancerAdmin"],
    ["tf-ops-deploy", "roles/compute.securityAdmin"],
    ["tf-ops-deploy", "roles/certificatemanager.editor"],
    ["tf-ops-plan", "roles/certificatemanager.viewer"],
  ])
    assert.ok(
      c.includes(
        `+ gcloud projects add-iam-policy-binding ${P} --member=serviceAccount:${member}@${P}.iam.gserviceaccount.com --role=${role} --condition=None --quiet`,
      ),
      `${member} ${role}`,
    );
  // gcp-app never gets them (Encore's project)
  const app = cmds(
    bootstrap("--env", "production", "--care-files-bucket", "example-bucket", "--dry-run").out,
  ).join("\n");
  assert.doesNotMatch(app, /loadBalancerAdmin|compute\.securityAdmin|certificatemanager/);
});

test("the no-cloud test job runs the figentra-ops terraform test (mocked provider) after validate", () => {
  const t = steps(wf.jobs.test);
  const i = t.findIndex((s) => /terraform test/.test(s.run ?? ""));
  assert.ok(i > t.findIndex((s) => /terraform validate/.test(s.run ?? "")), "after validate");
  assert.equal(t[i].if, "matrix.root == 'figentra-ops'");
  assert.equal(
    t[i].run,
    "terraform test -test-directory=__tests__ -var-file=envs/production.tfvars",
  );
  assert.equal(t[i]["working-directory"], "infra/${{ matrix.root }}");
});

test("bootstrap figentra-ops: WIF pool github for this repository only; its own plan / deploy pair", () => {
  const r = bootstrap("--root", "figentra-ops", "--env", "production", "--dry-run");
  const c = cmds(r.out);
  assert.ok(c.some((l) => /workload-identity-pools create github /.test(l)));
  assert.ok(
    c.some((l) =>
      l.includes(
        '--attribute-condition=assertion.repository == "academorix/academorix-legacy" && assertion.repository_owner == "academorix"',
      ),
    ),
  );
  assert.ok(c.some((l) => /service-accounts create tf-ops-plan /.test(l)));
  assert.ok(c.some((l) => /service-accounts create tf-ops-deploy /.test(l)));
  assert.ok(
    c.some((l) =>
      /add-iam-policy-binding tf-ops-deploy@figentra-ops\.iam\.gserviceaccount\.com --role=roles\/iam\.workloadIdentityUser --member=principalSet:\/\/.*\/attribute\.gate\/apply-production /.test(
        l,
      ),
    ),
  );
  assert.ok(
    c.every((l) => !/ tf-(plan|deploy)@/.test(l)),
    "never the gcp-app pair",
  );
  for (const v of ["WIF_PROVIDER", "DEPLOY_SA", "PLAN_SA"])
    assert.match(r.out, new RegExp(`gh variable set FIGENTRA_OPS_PRODUCTION_${v} `));
});

test("bootstrap figentra-ops: no broad role, no secret value, and the state grants cover the figentra-ops/ prefix only", () => {
  for (const env of ["production"]) {
    const c = cmds(bootstrap("--root", "figentra-ops", "--env", env, "--dry-run").out);
    const all = c.join("\n");
    assert.doesNotMatch(
      all,
      /roles\/(owner|editor|viewer|secretmanager\.(admin|secretAccessor|secretVersionAdder|secretVersionManager)|storage\.admin|iam\.serviceAccountAdmin|resourcemanager\.projectIamAdmin)\b/,
    );
    assert.doesNotMatch(all, /secrets versions|secretmanager\.versions|--data-file|keys create/);
    const state = c.filter((l) =>
      /buckets add-iam-policy-binding gs:\/\/figentra-ops-tfstate/.test(l),
    );
    assert.equal(state.length, 2);
    for (const l of state) assert.match(l, /objects\/figentra-ops\//);
  }
});

test("bootstrap figentra-ops: Cloud Run by the project boundary; everything else held to the ops resources by name", () => {
  const c = cmds(bootstrap("--root", "figentra-ops", "--env", "production", "--dry-run").out);
  const P = "figentra-ops";
  const grants = (member, role) =>
    c.filter((l) =>
      l.includes(
        `projects add-iam-policy-binding ${P} --member=serviceAccount:${member}@${P}.iam.gserviceaccount.com --role=${role} `,
      ),
    );
  const cond = (member, role) => grants(member, role)[0]?.match(/--condition=(.*) --quiet$/)?.[1];
  assert.match(
    cond("tf-ops-deploy", "roles/cloudsql.admin"),
    /projects\/figentra-ops\/instances\/figentra-ops"/,
  );
  // CTO ruling 27 Nov: Cloud Run is not among the services that give resource.name to IAM conditions, so
  // run.admin / run.viewer are UNCONDITIONED on the ops project (one binding each), which holds the ops tools only
  for (const [member, role] of [
    ["tf-ops-deploy", "roles/run.admin"],
    ["tf-ops-plan", "roles/run.viewer"],
  ]) {
    assert.equal(grants(member, role).length, 1, role);
    assert.equal(cond(member, role), "None", role);
  }
  assert.match(
    cond("tf-ops-deploy", `projects/${P}/roles/figentraOpsSecretNames`),
    /secrets\/glitchtip-.*secrets\/chatwoot-.*secrets\/twenty-.*secrets\/ops-/,
  );
  assert.match(
    cond("tf-ops-deploy", `projects/${P}/roles/figentraOpsBucketAdmin`),
    /buckets\/figentra-ops-glitchtip-/,
  );
  assert.equal(cond("tf-ops-deploy", `projects/${P}/roles/figentraOpsCreate`), "None");
  const roles = c
    .filter((l) => /iam roles create figentraOps(SecretNames|SecretView)/.test(l))
    .join("\n");
  assert.doesNotMatch(roles, /versions/, "secret metadata and IAM only, never a value");
  const create = c.find((l) => /iam roles create figentraOpsCreate/.test(l));
  assert.match(
    create,
    /cloudsql\.instances\.create,secretmanager\.secrets\.create,storage\.buckets\.create/,
  );
  assert.doesNotMatch(
    create,
    /run\.|\.delete|setIamPolicy|versions/,
    "Cloud Run creates come with run.admin",
  );
});

test("bootstrap figentra-ops: runtime accounts, Cloud SQL on the ops instance only, act-as, and the mirror's repositories", () => {
  const c = cmds(bootstrap("--root", "figentra-ops", "--env", "production", "--dry-run").out);
  const repos = new Set(
    Object.values(
      JSON.parse(readFileSync(join(repo, "infra/figentra-ops/images.json"), "utf8")).images,
    ).map((i) => i.repository),
  );
  for (const r of repos) {
    const create = c.find((l) => l.includes(`artifacts repositories create ${r} `));
    assert.match(create, /--repository-format=docker --location=me-central1 --immutable-tags/, r);
    assert.ok(
      c.some(
        (l) =>
          l.includes(`repositories add-iam-policy-binding ${r} `) &&
          l.includes("tf-ops-deploy@") &&
          l.includes("roles/artifactregistry.writer"),
      ),
      r,
    );
  }
  const made = c
    .filter((l) => /artifacts repositories create /.test(l))
    .map((l) => l.split(" ")[5]);
  assert.deepEqual(new Set(made), repos, "exactly the images.json repositories");
  assert.ok(
    c.every((l) => !/set-cleanup-policies/.test(l)),
    "no cleanup: every pinned digest stays deployable",
  );
  for (const app of ["glitchtip", "chatwoot", "twenty"]) {
    const sa = `figentra-${app}@figentra-ops.iam.gserviceaccount.com`;
    assert.ok(
      c.some((l) => l.includes(`service-accounts create figentra-${app} `)),
      app,
    );
    for (const role of ["roles/cloudsql.client", "roles/cloudsql.instanceUser"])
      assert.ok(
        c.some((l) =>
          l.includes(
            `--member=serviceAccount:${sa} --role=${role} --condition=expression=resource.name == "projects/figentra-ops/instances/figentra-ops"`,
          ),
        ),
        `${app} ${role}`,
      );
    assert.ok(
      c.some((l) =>
        l.includes(
          `service-accounts add-iam-policy-binding ${sa} --member=serviceAccount:tf-ops-deploy@figentra-ops.iam.gserviceaccount.com --role=roles/iam.serviceAccountUser`,
        ),
      ),
      app,
    );
  }
});

test("bootstrap figentra-ops: the project guard is EXACTLY figentra-ops, made in the Figentra organization", () => {
  const boot = readFileSync(join(repo, "infra/gcp-bootstrap.sh"), "utf8");
  assert.match(
    boot,
    /figentra-ops\) STAGING_PROJECT=""; STAGING_REGION=""; PROD_PROJECT="figentra-ops" ;;/,
  );
  assert.match(boot, /\[ "\$PROJECT" = "\$PROD_PROJECT" \]/);
  assert.match(boot, /^FIGENTRA_ORG_ID="289941899649"$/m);
  const r = bootstrap("--root", "figentra-ops", "--env", "production", "--dry-run");
  assert.equal(r.status, 0, r.out);
  assert.match(
    r.out,
    /gcloud projects create figentra-ops --name='Figentra ops' --organization=289941899649\n/,
  );
  assert.match(
    r.out,
    /gcloud billing projects link figentra-ops --billing-account=<BILLING_ACCOUNT_ID>/,
  );
  // the old root name is gone
  assert.equal(bootstrap("--root", "gcp-ops", "--env", "production", "--dry-run").status, 2);
  const vars = readFileSync(join(repo, "infra/figentra-ops/variables.tf"), "utf8");
  assert.match(vars, /condition\s*=\s*var\.project == "figentra-ops"/);
});

test("bootstrap refuses figentra-ops staging outright: production only, nothing printed or made", () => {
  for (const extra of [[], ["--project", "figentra-ops"], ["--project", "figentra-ops-staging"]]) {
    const r = bootstrap("--root", "figentra-ops", "--env", "staging", ...extra, "--dry-run");
    assert.equal(r.status, 2, extra.join(" "));
    assert.match(r.out, /--root figentra-ops has no staging environment \(production only/);
    assert.deepEqual(cmds(r.out), [], "no command printed");
  }
});

test("bootstrap refuses figentra-ops anywhere but its own project in Doha, and the care-files flag", () => {
  for (const project of [
    "academorix-prod",
    "academorix-staging",
    "academorix-ops",
    "figentra-ops-staging",
    "figentra-tools",
  ]) {
    const r = bootstrap(
      "--root",
      "figentra-ops",
      "--env",
      "production",
      "--project",
      project,
      "--dry-run",
    );
    assert.equal(r.status, 2, project);
    assert.match(r.out, /goes into its own project only/);
  }
  assert.equal(
    bootstrap(
      "--root",
      "figentra-ops",
      "--env",
      "production",
      "--region",
      "europe-west1",
      "--dry-run",
    ).status,
    2,
  );
  assert.equal(
    bootstrap(
      "--root",
      "figentra-ops",
      "--env",
      "production",
      "--care-files-bucket",
      "x",
      "--dry-run",
    ).status,
    2,
  );
  assert.equal(bootstrap("--root", "gcp-nope", "--env", "production", "--dry-run").status, 2);
  for (const env of ["production"]) {
    const out = bootstrap("--root", "figentra-ops", "--env", env, "--dry-run").out;
    assert.doesNotMatch(out, /is shared with/, env);
    assert.match(out, /holds the ops tools only/, env);
  }
});

test("bootstrap gcp-app: its pair, the scanner's Cloud Run grants on the service itself, and variables", () => {
  const r = bootstrap("--env", "production", "--care-files-bucket", "example-bucket", "--dry-run");
  assert.equal(r.status, 0, r.out);
  const c = cmds(r.out);
  assert.ok(c.some((l) => /service-accounts create tf-deploy /.test(l)));
  const D = "serviceAccount:tf-deploy@academorix-prod.iam.gserviceaccount.com";
  const Pl = "serviceAccount:tf-plan@academorix-prod.iam.gserviceaccount.com";
  // CTO ruling 27 Nov: the owner creates the service once (a placeholder nobody may call)...
  const deploy = c.findIndex((l) => l.startsWith("+ gcloud run deploy academorix-scan "));
  assert.ok(deploy >= 0);
  assert.match(
    c[deploy],
    /--region=me-central1 --service-account=academorix-scan@academorix-prod\.iam\.gserviceaccount\.com --no-allow-unauthenticated --ingress=all /,
  );
  assert.doesNotMatch(c[deploy], /allow-unauthenticated(?! )|allUsers/);
  // ...then the deploy and plan identities get resource-level roles on that one service
  const onService = (member, role) =>
    c.findIndex(
      (l) =>
        l ===
        `+ gcloud run services add-iam-policy-binding academorix-scan --region=me-central1 --member=${member} --role=${role} --project academorix-prod --quiet`,
    );
  assert.ok(onService(D, "roles/run.admin") > deploy, "run.admin on the service, after its create");
  assert.ok(onService(Pl, "roles/run.viewer") > deploy, "run.viewer on the service");
  // no project-wide Cloud Run role: only run.operations.get (custom), read-only
  const projectRun = c.filter(
    (l) => /projects add-iam-policy-binding /.test(l) && /--role=roles\/run\./.test(l),
  );
  assert.deepEqual(projectRun, []);
  assert.ok(
    c.some((l) =>
      l.includes(
        `projects add-iam-policy-binding academorix-prod --member=${D} --role=projects/academorix-prod/roles/academorixRunOperations --condition=None `,
      ),
    ),
  );
  const opsRole = c.find((l) => /iam roles create academorixRunOperations /.test(l));
  assert.match(opsRole, /--permissions=run\.operations\.get --/);
  assert.doesNotMatch(r.out, /academorixRunCreate|run\.services\.create/);
  // act-as on the scanner's runtime account only
  assert.ok(
    c.some((l) =>
      l.includes(
        `service-accounts add-iam-policy-binding academorix-scan@academorix-prod.iam.gserviceaccount.com --member=${D} --role=roles/iam.serviceAccountUser `,
      ),
    ),
  );
  assert.ok(c.some((l) => /set-cleanup-policies academorix-scan /.test(l)));
  assert.doesNotMatch(r.out, /tf-ops-|figentra-ops|FIGENTRA_OPS_/);
  assert.match(r.out, /gh variable set GCP_PRODUCTION_DEPLOY_SA /);
  // Terraform adopts the owner's service instead of creating it (tf-deploy cannot create one)
  const main = readFileSync(join(repo, "infra/gcp-app/main.tf"), "utf8");
  assert.match(
    main,
    /import \{\s*to = module\.scan\.module\.service\.google_cloud_run_v2_service\.this\s*id = "projects\/\$\{var\.project\}\/locations\/\$\{var\.region\}\/services\/academorix-scan"\s*\}/,
  );
});

test("gcp-app turns the Vision API on through Terraform, with Service Usage roles that cannot disable (ACA-987)", () => {
  const r = bootstrap("--env", "production", "--care-files-bucket", "example-bucket", "--dry-run");
  assert.equal(r.status, 0, r.out);
  const c = cmds(r.out);
  const D = "serviceAccount:tf-deploy@academorix-prod.iam.gserviceaccount.com";
  const Pl = "serviceAccount:tf-plan@academorix-prod.iam.gserviceaccount.com";
  const enable = c.find((l) => /iam roles create academorixServiceEnable /.test(l));
  assert.match(
    enable,
    /--permissions=serviceusage\.services\.enable,serviceusage\.services\.get,serviceusage\.services\.list,serviceusage\.operations\.get --/,
  );
  const view = c.find((l) => /iam roles create academorixServiceView /.test(l));
  assert.match(view, /--permissions=serviceusage\.services\.get,serviceusage\.services\.list --/);
  assert.doesNotMatch(r.out, /serviceusage\.services\.disable|roles\/serviceusage\./);
  for (const [member, role] of [
    [D, "academorixServiceEnable"],
    [Pl, "academorixServiceView"],
  ])
    assert.ok(
      c.some((l) =>
        l.includes(
          `projects add-iam-policy-binding academorix-prod --member=${member} --role=projects/academorix-prod/roles/${role} --condition=None `,
        ),
      ),
      role,
    );
  // The API itself is never enabled by the owner's script: CI's apply does it.
  assert.doesNotMatch(r.out, /vision\.googleapis\.com/);
  const tf = readFileSync(join(repo, "infra/gcp-app/vision-api.tf"), "utf8");
  assert.match(tf, /resource "google_project_service" "vision" \{/);
  assert.match(tf, /service\s*=\s*"vision\.googleapis\.com"/);
  assert.match(tf, /disable_on_destroy\s*=\s*false/);
});

// --- IAM condition grammar, Cloud Run names, propagation waits (owner's staging run, 27 Nov) ----------

const BOOT_RUNS = [
  ["--root", "figentra-ops", "--env", "production", "--dry-run"],
  ["--env", "staging", "--care-files-bucket", "example-bucket", "--dry-run"],
  ["--env", "production", "--care-files-bucket", "example-bucket", "--dry-run"],
];
const conditionsOf = (c) =>
  c
    .map((l) => l.match(/--condition=(expression=.*?),title=/)?.[1])
    .filter(Boolean)
    .map((e) => e.slice("expression=".length));

test("bootstrap: every IAM condition uses functions IAM has (no contains() / matches()), at most 12 logic operators", () => {
  for (const args of BOOT_RUNS) {
    const r = bootstrap(...args);
    assert.equal(r.status, 0, r.out);
    const conds = conditionsOf(cmds(r.out));
    if (args.includes("figentra-ops")) assert.ok(conds.length >= 2, args.join(" "));
    for (const e of conds) {
      assert.doesNotMatch(e, /\.contains\(|\.matches\(|\bcontains\(|\bmatches\(/, e);
      // Only ==, startsWith() and endsWith() on resource.name (IAM attribute reference).
      for (const fn of e.matchAll(/resource\.name\.(\w+)\(/g))
        assert.ok(["startsWith", "endsWith"].includes(fn[1]), `${fn[1]} in ${e}`);
      const opCount = (e.match(/\|\||&&|!(?!=)/g) ?? []).length;
      assert.ok(opCount <= 12, `${opCount} logic operators (limit 12): ${e}`);
    }
  }
});

// CTO ruling 27 Nov: a resource.name condition is honoured only for the services Google lists (Cloud SQL,
// Secret Manager, Cloud Storage are; Cloud Run is not). No binding may lean on one for anything else.
test("bootstrap: conditions only on Cloud SQL, Secret Manager and Storage names; none on any Cloud Run role", () => {
  const listed =
    /^resource\.name(?:\.startsWith\(| == )"projects\/(?:[\w<>-]+\/instances\/|[\w<>-]+\/secrets\/|_\/buckets\/)/;
  for (const args of BOOT_RUNS) {
    const r = bootstrap(...args);
    const c = cmds(r.out);
    for (const l of c.filter((x) => /--condition=expression=/.test(x))) {
      const role = l.match(/--role=(\S+)/)[1];
      assert.doesNotMatch(role, /^roles\/run\./, `${args.join(" ")}: ${l}`);
      const e = l.match(/--condition=expression=(.*?),title=/)[1];
      for (const clause of e.split(" || "))
        assert.match(clause, listed, `${args.join(" ")}: not a listed service: ${clause}`);
      assert.doesNotMatch(e, /\/(services|workerPools|jobs)\//, e);
    }
    assert.doesNotMatch(
      r.out,
      /^!! Cloud Run|resource\.name to IAM conditions: if/m,
      args.join(" "),
    );
  }
  const script = readFileSync(join(repo, "infra/gcp-bootstrap.sh"), "utf8");
  assert.doesNotMatch(script, /run_names|RUN_BY_|SCAN_ONLY/);
});

// Item 2 of the ruling: the run roles of the ops root are unconditioned and exist ONLY in the two ops projects;
// gcp-app never gets a project-level Cloud Run role (the scanner's are on the service itself).
test("bootstrap: project-level Cloud Run roles are unconditioned and only in figentra-ops", () => {
  for (const args of BOOT_RUNS) {
    const c = cmds(bootstrap(...args).out);
    const run = c.filter(
      (l) => /projects add-iam-policy-binding /.test(l) && /--role=roles\/run\./.test(l),
    );
    if (!args.includes("figentra-ops")) {
      assert.deepEqual(run, [], args.join(" "));
      continue;
    }
    assert.equal(run.length, 2, args.join(" "));
    for (const l of run) {
      assert.match(
        l,
        /^\+ gcloud projects add-iam-policy-binding figentra-ops --member=serviceAccount:tf-ops-(deploy|plan)@figentra-ops\.iam\.gserviceaccount\.com --role=roles\/run\.(admin|viewer) --condition=None --quiet$/,
      );
    }
  }
});

test("bootstrap: every new service account is waited for, every binding retried once on 'does not exist'", () => {
  for (const args of BOOT_RUNS) {
    const r = bootstrap(...args);
    const c = cmds(r.out);
    const made = c
      .filter((l) => /iam service-accounts create /.test(l))
      .map((l) => l.split(" ")[5]);
    assert.ok(made.length >= 3, args.join(" "));
    for (const sa of made) {
      const created = c.findIndex((l) => l.includes(`iam service-accounts create ${sa} `));
      const waited = c.findIndex(
        (l) =>
          l.startsWith(`+ wait for ${sa}@`) &&
          l.includes(`gcloud iam service-accounts describe ${sa}@`) &&
          l.includes("(every 3 s, up to 60 s)"),
      );
      assert.ok(waited === created + 1, `${sa}: the wait follows its create`);
    }
    assert.match(
      r.out,
      /Every add-iam-policy-binding below is retried once after 10 s when Google answers "does not exist"/,
    );
  }
  const script = readFileSync(join(repo, "infra/gcp-bootstrap.sh"), "utf8");
  assert.doesNotMatch(
    script,
    /\brun gcloud [^\n]*add-iam-policy-binding/,
    "every binding goes through bind",
  );
  assert.match(script, /grep -qi "does not exist"/);
  assert.match(script, /sleep 10/);
  assert.match(script, /for _ in \$\(seq 1 20\)/);
  assert.match(script, /sleep 3/);
});

test("bootstrap --dry-run runs no gcloud and never sleeps", () => {
  const stub = mkdtempSync(join(tmpdir(), "gcp-boot-stub-"));
  try {
    const marker = join(stub, "called");
    for (const bin of ["gcloud", "sleep"])
      writeFileSync(join(stub, bin), `#!/bin/sh\necho ${bin} >> "${marker}"\nexit 0\n`, {
        mode: 0o755,
      });
    for (const args of BOOT_RUNS) {
      const r = spawnSync("bash", [join(repo, "infra/gcp-bootstrap.sh"), ...args], {
        encoding: "utf8",
        env: { PATH: `${stub}:${process.env.PATH}` },
      });
      assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    }
    assert.throws(() => readFileSync(marker, "utf8"), /ENOENT/, "nothing ran");
  } finally {
    rmSync(stub, { recursive: true, force: true });
  }
});

// A real (not dry) run against a stub gcloud: new accounts answer "missing" twice, every binding first
// answers "does not exist". The script waits, retries each binding once, and finishes.
const stubRun = (
  mode,
  args = ["--root", "figentra-ops", "--env", "production"],
  scanExists = false,
) => {
  const dir = mkdtempSync(join(tmpdir(), "gcp-boot-real-"));
  const log = join(dir, "gcloud.log");
  const sleeps = join(dir, "sleep.log");
  writeFileSync(
    join(dir, "gcloud"),
    [
      "#!/bin/sh",
      `echo "$*" >> "${log}"`,
      'case "$*" in',
      '  "config get-value account"*) echo owner@example.com; exit 0 ;;',
      '  "projects describe"*) echo 123456789; exit 0 ;;',
      '  "iam service-accounts describe"*)',
      `    [ "${mode}" = never ] && exit 1`,
      `    f="${dir}/sa-$(printf '%s' "$4" | tr -c 'a-z0-9' _)"`,
      '    n=$(cat "$f" 2>/dev/null || echo 0); n=$((n + 1)); echo "$n" > "$f"',
      '    [ "$n" -ge 3 ] && exit 0; exit 1 ;;',
      `  "run services describe"*) exit ${scanExists ? 0 : 1} ;;`,
      '  *" describe "*) exit 1 ;;',
      "  *add-iam-policy-binding*)",
      `    f="${dir}/b-$(printf '%s' "$*" | cksum | cut -d' ' -f1)"`,
      '    [ -f "$f" ] && exit 0',
      '    touch "$f"; echo "ERROR: (gcloud.projects.add-iam-policy-binding) INVALID_ARGUMENT: Service account x does not exist." >&2; exit 1 ;;',
      "  *) exit 0 ;;",
      "esac",
      "",
    ].join("\n"),
    { mode: 0o755 },
  );
  writeFileSync(join(dir, "sleep"), `#!/bin/sh\necho "$1" >> "${sleeps}"\n`, { mode: 0o755 });
  const r = spawnSync("bash", [join(repo, "infra/gcp-bootstrap.sh"), ...args], {
    encoding: "utf8",
    input: "y\n",
    env: { PATH: `${dir}:${process.env.PATH}` },
  });
  const read = (f) => {
    try {
      return readFileSync(f, "utf8").trim().split("\n").filter(Boolean);
    } catch {
      return [];
    }
  };
  const out = {
    status: r.status,
    out: `${r.stdout}${r.stderr}`,
    calls: read(log),
    sleeps: read(sleeps),
  };
  rmSync(dir, { recursive: true, force: true });
  return out;
};

test("bootstrap (stub gcloud): waits for each new account and retries each binding once after 10 s", () => {
  const r = stubRun("late");
  assert.equal(r.status, 0, r.out);
  const binds = r.calls.filter((l) => l.includes("add-iam-policy-binding"));
  const distinct = new Set(binds);
  assert.ok(distinct.size > 20);
  for (const b of distinct)
    assert.equal(binds.filter((x) => x === b).length, 2, `retried exactly once: ${b}`);
  assert.equal(r.sleeps.filter((s) => s === "10").length, distinct.size);
  // five new accounts (tf-ops-plan, tf-ops-deploy, three runtime), one 3 s poll each
  assert.equal(r.sleeps.filter((s) => s === "3").length, 5);
  assert.match(r.out, /retrying once in 10 s/);
  assert.ok(r.calls.every((l) => !/conditions?.*contains\(/.test(l)));
});

test("bootstrap (stub gcloud): an account that never appears stops the run after 60 s with a clear message", () => {
  const r = stubRun("never");
  assert.equal(r.status, 1);
  assert.match(
    r.out,
    /service account tf-ops-plan@figentra-ops\.iam\.gserviceaccount\.com is still not visible after 60 s/,
  );
  assert.match(r.out, /it is idempotent/);
  assert.equal(r.sleeps.filter((s) => s === "3").length, 20);
  assert.ok(r.calls.every((l) => !l.includes("add-iam-policy-binding")));
});

test("bootstrap gcp-app (stub gcloud): the scanner service is created once, then left alone; its grants either way", () => {
  const args = ["--env", "staging", "--care-files-bucket", "example-bucket"];
  for (const scanExists of [false, true]) {
    const r = stubRun("late", args, scanExists);
    assert.equal(r.status, 0, r.out);
    const deploys = r.calls.filter((l) => l.startsWith("run deploy academorix-scan "));
    assert.equal(deploys.length, scanExists ? 0 : 1, `exists=${scanExists}`);
    for (const role of ["roles/run.admin", "roles/run.viewer"])
      assert.ok(
        r.calls.some(
          (l) =>
            l.startsWith("run services add-iam-policy-binding academorix-scan ") &&
            l.includes(`--role=${role} `),
        ),
        `${role} exists=${scanExists}`,
      );
    assert.ok(
      r.calls.every(
        (l) => !(l.startsWith("projects add-iam-policy-binding") && /roles\/run\./.test(l)),
      ),
    );
  }
});
