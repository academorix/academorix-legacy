#!/usr/bin/env node
/* ACA-2103 piece 2: the shape rules of .github/workflows/infra-gcp.yml (GCP Terraform): hosted
   runners only, SHA-pinned actions, id-token only where Google auth happens, no JSON keys, and
   production applied only after approve-production inside Environment `production`.
   gcp-ops (ACA-2121, ACA-2119, ACA-2122): the root in the plan / apply / drift jobs with its own
   identities, its own approval and hold, the digest-preserving image mirror, infra/gcp-ops/scripts/ci.sh
   and the bootstrap's --root gcp-ops (run with --dry-run only: it prints the commands, changes nothing). */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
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
  for (const id of ["plan", "drift"]) {
    const auth = steps(wf.jobs[id]).find((s) =>
      String(s.uses ?? "").startsWith("google-github-actions/auth@"),
    );
    assert.match(auth.with.service_account, /PLAN_SA/, id);
    assert.equal(wf.jobs[id].environment, undefined, id);
  }
});

// --- gcp-ops ---------------------------------------------------------------------------------------

test("gcp-ops is a root of the test, plan and drift matrices", () => {
  for (const id of ["test", "plan", "drift"])
    assert.deepEqual(wf.jobs[id].strategy.matrix.root, ["gcp-app", "gcp-ops"], id);
  for (const id of ["plan", "drift"])
    assert.deepEqual(wf.jobs[id].strategy.matrix.env, ["staging", "production"], id);
});

test("plan and drift take each root's own read-only identity (GCP_OPS_* for gcp-ops, never a fallback)", () => {
  for (const id of ["plan", "drift"]) {
    const env = wf.jobs[id].env;
    for (const [k, suffix] of [
      ["WIF_PROVIDER", "WIF_PROVIDER"],
      ["PLAN_SA", "PLAN_SA"],
    ]) {
      const v = env[k].replace(/\s+/g, " ");
      assert.ok(
        v.includes(
          `vars[format('GCP_{0}{1}_${suffix}', matrix.root == 'gcp-ops' && 'OPS_' || '', matrix.env == 'production' && 'PRODUCTION' || 'STAGING')]`,
        ),
        `${id}.${k}: ${v}`,
      );
    }
    const ready = steps(wf.jobs[id]).find((s) => s.id === "ready").run;
    assert.match(ready, /infra\/\$\{\{ matrix\.root \}\}\/scripts\/ci\.sh ready/);
  }
});

test("gcp-ops applies staging on main, then production only after its own approval in Environment production", () => {
  const st = wf.jobs["apply-ops-staging"];
  assert.equal(st.environment, "staging");
  assert.deepEqual([].concat(st.needs), ["test"]);
  assert.match(st.if, /github\.ref == 'refs\/heads\/main'/);
  assert.equal(st.env.DEPLOY_SA, "${{ vars.GCP_OPS_STAGING_DEPLOY_SA }}");
  assert.equal(st.env.WIF_PROVIDER, "${{ vars.GCP_OPS_STAGING_WIF_PROVIDER }}");
  const approve = wf.jobs["approve-ops-production"];
  assert.equal(approve.uses, "./.github/workflows/approve-production.yml");
  assert.deepEqual([].concat(approve.needs), ["apply-ops-staging"]);
  assert.match(approve.if, /needs\.apply-ops-staging\.outputs\.applied == 'true'/);
  assert.equal(approve.with.track, "gcp-ops");
  assert.match(approve.with.what, /academorix-ops/);
  const prod = wf.jobs["apply-ops-production"];
  assert.deepEqual([].concat(prod.needs), ["approve-ops-production"]);
  assert.equal(prod.environment, "production");
  assert.equal(prod.if, undefined, "no always(): a refused or expired approval stops it");
  assert.equal(prod.env.DEPLOY_SA, "${{ vars.GCP_OPS_PRODUCTION_DEPLOY_SA }}");
  assert.equal(prod.env.GCP_OPS_PRODUCTION_APPLY_OK, "${{ vars.GCP_OPS_PRODUCTION_APPLY_OK }}");
  assert.match(
    steps(prod).find((s) => s.id === "ready").run,
    /gcp-ops\/scripts\/ci\.sh ready-apply production/,
  );
  // the hold variable appears only as that env key and its vars reference (and in comments)
  const uses = text
    .split("\n")
    .filter((l) => !/^\s*#/.test(l) && /GCP_OPS_PRODUCTION_APPLY_OK/.test(l));
  assert.equal(uses.length, 1, uses.join("\n"));
});

test("the two roots never use each other's deploy identity", () => {
  for (const id of ["apply-staging", "apply-production"])
    assert.doesNotMatch(JSON.stringify(wf.jobs[id]), /GCP_OPS_|gcp-ops/, id);
  for (const id of ["apply-ops-staging", "apply-ops-production"]) {
    const job = JSON.stringify(wf.jobs[id]);
    assert.doesNotMatch(job, /vars\.GCP_(STAGING|PRODUCTION)_|infra\/gcp-app/, id);
  }
});

test("the image mirror runs in the ops apply jobs only, after Google auth and before terraform apply", () => {
  for (const [id, env] of [
    ["apply-ops-staging", "staging"],
    ["apply-ops-production", "production"],
  ]) {
    const s = steps(wf.jobs[id]);
    const auth = s.findIndex((x) => String(x.uses ?? "").startsWith("google-github-actions/auth@"));
    const mirror = s.findIndex((x) => new RegExp(`ci\\.sh mirror ${env}`).test(x.run ?? ""));
    const apply = s.findIndex((x) => new RegExp(`ci\\.sh apply ${env}`).test(x.run ?? ""));
    assert.ok(auth >= 0 && auth < mirror && mirror < apply, `${id}: ${auth} ${mirror} ${apply}`);
    assert.match(s[mirror].run, /skopeo login -u oauth2accesstoken --password-stdin/);
  }
  for (const [id, job] of Object.entries(wf.jobs))
    if (!["apply-ops-staging", "apply-ops-production"].includes(id))
      assert.doesNotMatch(JSON.stringify(job), /ci\.sh mirror/, id);
});

test("the no-cloud test job shellchecks the ops script and dry-runs the ops bootstrap", () => {
  const t = steps(wf.jobs.test);
  assert.match(
    t.find((s) => (s.run ?? "").startsWith("shellcheck")).run,
    /infra\/gcp-ops\/scripts\/ci\.sh/,
  );
  const dry = t.find((s) => /bootstrap/.test(s.name ?? "")).run;
  for (const env of ["staging", "production"])
    assert.match(dry, new RegExp(`--root gcp-ops --env ${env} --dry-run`));
});

// --- infra/gcp-ops/scripts/ci.sh, run for real against copies of the env files ---------------------

/** Run the ops `ci.sh <cmd> <env>` in a copy whose env file is `tfvars` (default: the committed one). */
function ops(cmd, env, tfvars, vars = {}) {
  const dir = mkdtempSync(join(tmpdir(), "gcp-ops-ci-"));
  try {
    for (const p of ["scripts", "envs", "images.json"])
      cpSync(join(repo, "infra/gcp-ops", p), join(dir, "infra/gcp-ops", p), { recursive: true });
    if (tfvars !== undefined)
      writeFileSync(join(dir, "infra/gcp-ops/envs", `${env}.tfvars`), tfvars);
    const r = spawnSync("bash", [join(dir, "infra/gcp-ops/scripts/ci.sh"), cmd, env], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, ...vars },
    });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const committed = (env) => readFileSync(join(repo, "infra/gcp-ops/envs", `${env}.tfvars`), "utf8");
const decided = (env) => `${committed(env)}\npublic_ingestion = false\n`;

test("ops ci.sh ready: the committed files are not ready (GlitchTip's public_ingestion is undecided) and say why", () => {
  for (const env of ["staging", "production"]) {
    const r = ops("ready", env);
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /public_ingestion is not decided/);
  }
  for (const env of ["staging", "production"])
    assert.equal(ops("ready", env, decided(env)).status, 0);
});

test("ops ci.sh ready refuses a project or region outside the ruling (never academorix-prod)", () => {
  const prod = decided("production").replace(
    'project     = "academorix-ops"',
    'project = "academorix-prod"',
  );
  const r = ops("ready", "production", prod);
  assert.equal(r.status, 1);
  assert.match(r.out, /project must be academorix-ops/);
  const st = decided("staging").replace('region      = "europe-west1"', 'region = "me-central1"');
  assert.match(ops("ready", "staging", st).out, /region must be europe-west1/);
});

test("ops ci.sh ready-apply: production is held until the owner sets GCP_OPS_PRODUCTION_APPLY_OK=true", () => {
  for (const v of [undefined, "", "TRUE", "1", "yes", "false"]) {
    const r = ops(
      "ready-apply",
      "production",
      decided("production"),
      v === undefined ? {} : { GCP_OPS_PRODUCTION_APPLY_OK: v },
    );
    assert.equal(r.status, 1, String(v));
    assert.match(r.out, /GCP_OPS_PRODUCTION_APPLY_OK/);
  }
  const ok = ops("ready-apply", "production", decided("production"), {
    GCP_OPS_PRODUCTION_APPLY_OK: "true",
  });
  assert.equal(ok.status, 0, ok.out);
  // the hold does not hide the other reasons
  const both = ops("ready-apply", "production", undefined, {});
  assert.match(both.out, /public_ingestion/);
  assert.match(both.out, /GCP_OPS_PRODUCTION_APPLY_OK/);
  assert.equal(ops("ready-apply", "staging", decided("staging")).status, 0);
});

test("ops ci.sh images: every images.json pin goes to the environment's own registry with the SAME digest", () => {
  const pins = JSON.parse(readFileSync(join(repo, "infra/gcp-ops/images.json"), "utf8")).images;
  for (const [env, reg] of [
    ["staging", "europe-west1-docker.pkg.dev/academorix-staging"],
    ["production", "me-central1-docker.pkg.dev/academorix-ops"],
  ]) {
    const r = ops("images", env);
    assert.equal(r.status, 0, r.out);
    const lines = r.out.trim().split("\n");
    assert.equal(lines.length, Object.keys(pins).length);
    for (const p of Object.values(pins))
      assert.ok(
        lines.includes(
          `${p.source}@${p.digest} ${reg}/${p.repository}/${p.name}:${p.tag} ${p.digest}`,
        ),
        `${env}: ${p.source}`,
      );
    assert.equal(ops("registry", env).out.trim(), reg.split("/")[0]);
  }
  const script = readFileSync(join(repo, "infra/gcp-ops/scripts/ci.sh"), "utf8");
  assert.match(script, /skopeo copy --all --preserve-digests/);
  assert.match(script, /\[ "\$got" = "\$digest" \]/);
});

// --- infra/gcp-bootstrap.sh --root gcp-ops (dry run only) --------------------------------------------

const bootstrap = (...args) => {
  const r = spawnSync("bash", [join(repo, "infra/gcp-bootstrap.sh"), ...args], {
    encoding: "utf8",
    env: { PATH: process.env.PATH },
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};
const cmds = (out) => out.split("\n").filter((l) => l.startsWith("+ "));

test("bootstrap gcp-ops production: academorix-ops in Doha; the project is created by the owner, never by the script", () => {
  const r = bootstrap("--root", "gcp-ops", "--env", "production", "--dry-run");
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /## 0\. Project academorix-ops \(OWNER/);
  assert.match(r.out, /gcloud projects create academorix-ops/);
  assert.match(r.out, /gcloud billing projects link academorix-ops/);
  const c = cmds(r.out);
  assert.ok(c.length > 30);
  assert.ok(
    c.every((l) => !/projects create|billing/.test(l)),
    "printed as a step, never run",
  );
  assert.ok(
    c.every((l) =>
      /--project academorix-ops|projects add-iam-policy-binding academorix-ops/.test(l),
    ),
    "one project only",
  );
  assert.doesNotMatch(r.out, /academorix-prod\b/);
  assert.ok(
    c.some((l) =>
      /storage buckets create gs:\/\/academorix-ops-tfstate --location=me-central1/.test(l),
    ),
  );
});

test("bootstrap gcp-ops enables the root's APIs (Direct VPC egress: no connector)", () => {
  const api = cmds(bootstrap("--root", "gcp-ops", "--env", "staging", "--dry-run").out).find((l) =>
    l.includes("services enable"),
  );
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
  ])
    assert.match(api, new RegExp(` ${a}\\.googleapis\\.com`), a);
  assert.doesNotMatch(api, /vpcaccess/);
});

test("bootstrap gcp-ops: WIF pool github for this repository only; its own plan / deploy pair", () => {
  const r = bootstrap("--root", "gcp-ops", "--env", "production", "--dry-run");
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
      /add-iam-policy-binding tf-ops-deploy@academorix-ops\.iam\.gserviceaccount\.com --role=roles\/iam\.workloadIdentityUser --member=principalSet:\/\/.*\/attribute\.gate\/apply-production /.test(
        l,
      ),
    ),
  );
  assert.ok(
    c.every((l) => !/ tf-(plan|deploy)@/.test(l)),
    "never the gcp-app pair",
  );
  for (const v of ["WIF_PROVIDER", "DEPLOY_SA", "PLAN_SA"])
    assert.match(r.out, new RegExp(`gh variable set GCP_OPS_PRODUCTION_${v} `));
});

test("bootstrap gcp-ops: no broad role, no secret value, and the state grants cover the gcp-ops/ prefix only", () => {
  for (const env of ["staging", "production"]) {
    const c = cmds(bootstrap("--root", "gcp-ops", "--env", env, "--dry-run").out);
    const all = c.join("\n");
    assert.doesNotMatch(
      all,
      /roles\/(owner|editor|viewer|secretmanager\.(admin|secretAccessor|secretVersionAdder|secretVersionManager)|storage\.admin|iam\.serviceAccountAdmin|resourcemanager\.projectIamAdmin)\b/,
    );
    assert.doesNotMatch(all, /secrets versions|secretmanager\.versions|--data-file|keys create/);
    const state = c.filter((l) =>
      /buckets add-iam-policy-binding gs:\/\/academorix-(staging|ops)-tfstate/.test(l),
    );
    assert.equal(state.length, 2);
    for (const l of state) assert.match(l, /objects\/gcp-ops\//);
  }
});

test("bootstrap gcp-ops: the deploy identity is held to the ops resources by name where Google allows it", () => {
  const c = cmds(bootstrap("--root", "gcp-ops", "--env", "staging", "--dry-run").out);
  const grant = (member, role) =>
    c.find((l) =>
      l.includes(
        `projects add-iam-policy-binding academorix-staging --member=serviceAccount:${member}@academorix-staging.iam.gserviceaccount.com --role=${role} `,
      ),
    );
  const cond = (member, role) => grant(member, role)?.match(/--condition=(.*) --quiet$/)?.[1];
  assert.match(
    cond("tf-ops-deploy", "roles/cloudsql.admin"),
    /projects\/academorix-staging\/instances\/academorix-ops/,
  );
  const runConds = (member, role) =>
    c
      .filter((l) =>
        l.includes(
          `projects add-iam-policy-binding academorix-staging --member=serviceAccount:${member}@academorix-staging.iam.gserviceaccount.com --role=${role} `,
        ),
      )
      .map((l) => l.match(/--condition=(.*) --quiet$/)[1]);
  for (const [member, role] of [
    ["tf-ops-deploy", "roles/run.admin"],
    ["tf-ops-plan", "roles/run.viewer"],
  ]) {
    const conds = runConds(member, role);
    assert.equal(conds.length, 2, `${role}: one binding per name form`);
    assert.match(
      conds[0],
      /^expression=resource\.name\.startsWith\("projects\/academorix-staging\//,
    );
    assert.match(conds[1], /^expression=resource\.name\.startsWith\("projects\/<PROJECT_NUMBER>\//);
    for (const cnd of conds) {
      assert.match(cnd, /academorix-glitchtip.*academorix-chatwoot.*academorix-twenty/);
      assert.doesNotMatch(cnd, /academorix-scan/);
      for (const kind of ["services", "workerPools", "jobs"])
        for (const app of ["glitchtip", "chatwoot", "twenty"])
          assert.ok(
            cnd.includes(`/locations/europe-west1/${kind}/academorix-${app}")`),
            `${role} ${kind} ${app}`,
          );
    }
  }
  assert.match(
    cond("tf-ops-deploy", "projects/academorix-staging/roles/academorixOpsSecretNames"),
    /secrets\/glitchtip-.*secrets\/chatwoot-.*secrets\/twenty-.*secrets\/ops-/,
  );
  assert.match(
    cond("tf-ops-deploy", "projects/academorix-staging/roles/academorixOpsBucketAdmin"),
    /buckets\/academorix-staging-glitchtip-/,
  );
  assert.equal(
    cond("tf-ops-deploy", "projects/academorix-staging/roles/academorixOpsCreate"),
    "None",
  );
  const roles = c
    .filter((l) => /iam roles create academorixOps(SecretNames|SecretView)/.test(l))
    .join("\n");
  assert.doesNotMatch(roles, /versions/, "secret metadata and IAM only, never a value");
  const create = c.find((l) => /iam roles create academorixOpsCreate/.test(l));
  assert.match(create, /run\.workerpools\.create/);
  assert.doesNotMatch(create, /\.delete|setIamPolicy|versions/);
});

test("bootstrap gcp-ops: runtime accounts, Cloud SQL on the ops instance only, act-as, and the mirror's repositories", () => {
  const c = cmds(bootstrap("--root", "gcp-ops", "--env", "production", "--dry-run").out);
  const repos = new Set(
    Object.values(
      JSON.parse(readFileSync(join(repo, "infra/gcp-ops/images.json"), "utf8")).images,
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
    const sa = `academorix-${app}@academorix-ops.iam.gserviceaccount.com`;
    assert.ok(
      c.some((l) => l.includes(`service-accounts create academorix-${app} `)),
      app,
    );
    for (const role of ["roles/cloudsql.client", "roles/cloudsql.instanceUser"])
      assert.ok(
        c.some((l) =>
          l.includes(
            `--member=serviceAccount:${sa} --role=${role} --condition=expression=resource.name == "projects/academorix-ops/instances/academorix-ops"`,
          ),
        ),
        `${app} ${role}`,
      );
    assert.ok(
      c.some((l) =>
        l.includes(
          `service-accounts add-iam-policy-binding ${sa} --member=serviceAccount:tf-ops-deploy@academorix-ops.iam.gserviceaccount.com --role=roles/iam.serviceAccountUser`,
        ),
      ),
      app,
    );
  }
});

test("bootstrap refuses gcp-ops in academorix-prod and the care-files flag; staging warns about the shared project", () => {
  assert.equal(
    bootstrap(
      "--root",
      "gcp-ops",
      "--env",
      "production",
      "--project",
      "academorix-prod",
      "--dry-run",
    ).status,
    2,
  );
  assert.equal(
    bootstrap("--root", "gcp-ops", "--env", "staging", "--care-files-bucket", "x", "--dry-run")
      .status,
    2,
  );
  assert.equal(bootstrap("--root", "gcp-nope", "--env", "staging", "--dry-run").status, 2);
  assert.match(
    bootstrap("--root", "gcp-ops", "--env", "staging", "--dry-run").out,
    /academorix-staging is shared with gcp-app and Encore/,
  );
  assert.doesNotMatch(
    bootstrap("--root", "gcp-ops", "--env", "production", "--dry-run").out,
    /is shared with/,
  );
});

test("bootstrap gcp-app is unchanged by the ops root: its pair, scanner grants and variables", () => {
  const r = bootstrap("--env", "production", "--care-files-bucket", "example-bucket", "--dry-run");
  assert.equal(r.status, 0, r.out);
  const c = cmds(r.out);
  assert.ok(c.some((l) => /service-accounts create tf-deploy /.test(l)));
  assert.ok(
    c.some((l) =>
      l.includes(
        '--role=roles/run.admin --condition=expression=resource.name == "projects/academorix-prod/locations/me-central1/services/academorix-scan" || resource.name.startsWith("projects/academorix-prod/locations/me-central1/services/academorix-scan/") || resource.name == "projects/<PROJECT_NUMBER>/locations/me-central1/services/academorix-scan" || resource.name.startsWith("projects/<PROJECT_NUMBER>/locations/me-central1/services/academorix-scan/"),title=academorix-scan only',
      ),
    ),
  );
  assert.ok(c.some((l) => /set-cleanup-policies academorix-scan /.test(l)));
  assert.doesNotMatch(r.out, /tf-ops-|academorix-ops|GCP_OPS_/);
  assert.match(r.out, /gh variable set GCP_PRODUCTION_DEPLOY_SA /);
});

// --- IAM condition grammar, Cloud Run names, propagation waits (owner's staging run, 27 Nov) ----------

const BOOT_RUNS = [
  ["--root", "gcp-ops", "--env", "staging", "--dry-run"],
  ["--root", "gcp-ops", "--env", "production", "--dry-run"],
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
    assert.ok(conds.length >= 2, args.join(" "));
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

test("bootstrap: every Cloud Run condition is startsWith / == on the FULL name, in both name forms", () => {
  const full =
    /^resource\.name(?:\.startsWith\(| == )"projects\/(academorix-staging|academorix-ops|academorix-prod|<PROJECT_NUMBER>)\/locations\/(europe-west1|me-central1)\/(services|workerPools|jobs)\/academorix-(glitchtip|chatwoot|twenty|scan)\/?"\)?$/;
  for (const args of BOOT_RUNS) {
    const c = cmds(bootstrap(...args).out);
    const runLines = c.filter((l) => /--role=roles\/run\.(admin|viewer) /.test(l));
    assert.ok(runLines.length >= 2, args.join(" "));
    const forms = new Set();
    for (const l of runLines) {
      const e = l.match(/--condition=expression=(.*?),title=/)[1];
      for (const clause of e.split(" || ")) {
        const m = clause.match(full);
        assert.ok(m, `not a full Cloud Run name: ${clause}`);
        forms.add(m[1] === "<PROJECT_NUMBER>" ? "number" : "id");
      }
    }
    assert.deepEqual([...forms].sort(), ["id", "number"], args.join(" "));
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
const stubRun = (mode) => {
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
  const r = spawnSync(
    "bash",
    [join(repo, "infra/gcp-bootstrap.sh"), "--root", "gcp-ops", "--env", "staging"],
    { encoding: "utf8", input: "y\n", env: { PATH: `${dir}:${process.env.PATH}` } },
  );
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
    /service account tf-ops-plan@academorix-staging\.iam\.gserviceaccount\.com is still not visible after 60 s/,
  );
  assert.match(r.out, /it is idempotent/);
  assert.equal(r.sleeps.filter((s) => s === "3").length, 20);
  assert.ok(r.calls.every((l) => !l.includes("add-iam-policy-binding")));
});
