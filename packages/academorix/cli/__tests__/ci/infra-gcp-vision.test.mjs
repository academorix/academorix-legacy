#!/usr/bin/env node
/* ACA-847 / ACA-841: the shape rules of the vision engine's Doha infrastructure (infra/gcp-vision) and its
   workflow (.github/workflows/infra-gcp-vision.yml). No cloud: the workflow is parsed, ci.sh and the
   bootstrap run in a temporary copy (the bootstrap with --dry-run, which prints commands only, and a gcloud
   stub that records any call), and the Terraform files are read as text. The plan-level shape (job size,
   lifecycle ages, bindings) is pinned again by `terraform test` with a mocked provider
   (infra/gcp-vision/__tests__/vision.tftest.hcl).

   Pinned here:
   - the gate: apply jobs only while vars.GCP_VISION_APPLY == 'true'; otherwise apply-off plans read-only
     and writes "apply off: owner's yes pending (GCP_VISION_APPLY)"; production after approve-production;
   - keyless CI (Workload Identity Federation), its own identities, never gcp-app's or gcp-ops';
   - storage in Doha only (me-central1, staging included); every switch off in production, the signed DPIA
     first; staging's switches set (V6, ACA-2506): stage 1 plans with Encore's account (in, 28 Nov), stage 2
     only once the image digests are in;
   - images pinned by digest (a tag refused, with or without a digest); the weights' SHA-256 in config; the
     callback secret by its Encore name only (VideoWorkerCallbackSecret);
   - CMEK, public access prevention, uniform access on every bucket; no project-wide role, no public
     member, no secret value; the job is a Cloud Run JOB of 8 vCPU / 32 GiB with one task;
   - the GPU job (owner decision 27 Nov, FIG-88; ACA-2269): europe-west4 only, us-central1 the one declared
     fallback (off by default), an L4 Cloud Run JOB; it stores nothing outside Doha (no bucket there, video
     by a signed URL of the blurred derived/ object into an in-memory volume), its account holds no grant on
     the video bucket (every derived/ write is an API-signed URL; the face-blur pass runs in Doha first);
     production needs the signed EU / US processing addendum (gpu_transfer_assessed) first;
   - the image job (ACA-2506): workflow_dispatch with `images` on main only, in Environment staging (the gate),
     the deploy identity by WIF, both images built from the guarded context and pinned by the digest read back
     from the registry; its pull request (GITHUB_TOKEN, no cloud) edits the two staging image lines only, and
     Actions only creates it: never a review, an approval, a label or a merge (the normal gate merges it). */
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

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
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
const REGION_RE = /\b(?:us|europe|asia|me|africa|northamerica|southamerica|australia)-[a-z]+\d\b/g;
const regionsIn = (t) => t.match(REGION_RE) ?? [];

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
  // the deploy identity appears only in the switched apply jobs and in the image job, which pushes and never
  // applies (its own test below)
  for (const [id, job] of Object.entries(wf.jobs))
    if (/DEPLOY_SA/.test(JSON.stringify(job.env ?? {})))
      assert.ok(["apply-staging", "apply-production", "images-staging"].includes(id), id);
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
    /^terraform test -test-directory=__tests__$/m,
    /shellcheck infra\/gcp-vision\/scripts\/ci\.sh infra\/gcp-vision\/scripts\/bootstrap\.sh/,
    /bootstrap\.sh --env staging --dry-run/,
    /bootstrap\.sh --env production --dry-run/,
  ])
    assert.match(runs, re);
});

// --- the image job (ACA-2506) ------------------------------------------------------------------------------

const IMAGES_IF = [
  "github.event_name == 'workflow_dispatch'",
  "inputs.images",
  "github.ref == 'refs/heads/main'",
];
const runsOf = (job) =>
  steps(job)
    .map((s) => s.run ?? "")
    .join("\n");
const stepIndex = (job, pred) => steps(job).findIndex(pred);

test("the image jobs run only by workflow_dispatch with `images` on main; apply-staging and apply-off stand aside", () => {
  const input = wf.on.workflow_dispatch.inputs.images;
  assert.equal(input.type, "boolean");
  assert.equal(input.default, false);
  // CI trim t5 (FIG-88, ADR 0088): images-staging carries a leading `false` (GCP retired), images-pr follows it.
  assert.equal(conjuncts(ifOf(wf.jobs["images-staging"]))[0], "false");
  assert.deepEqual(
    conjuncts(ifOf(wf.jobs["images-staging"])).slice(1),
    IMAGES_IF,
    "images-staging",
  );
  assert.deepEqual(conjuncts(ifOf(wf.jobs["images-pr"])), IMAGES_IF, "images-pr");
  for (const id of ["apply-staging", "apply-off"])
    assert.ok(
      conjuncts(ifOf(wf.jobs[id])).includes("!inputs.images"),
      `${id}: ${ifOf(wf.jobs[id])}`,
    );
  // an image run is never an apply: no terraform and no ci.sh apply/plan/init in either image job
  for (const id of ["images-staging", "images-pr"])
    assert.doesNotMatch(runsOf(wf.jobs[id]), /terraform|ci\.sh (apply|plan|init|ready-apply)/, id);
});

test("images-staging: Environment staging (the gate), the deploy identity by WIF, an access token that reaches docker on stdin", () => {
  const job = wf.jobs["images-staging"];
  assert.equal(
    job.environment,
    "staging",
    "the gate answers vision-apply-staging only in an Environment",
  );
  assert.deepEqual(job.permissions, { contents: "read", "id-token": "write" });
  assert.equal(job.env.WIF_PROVIDER, "${{ vars.GCP_VISION_STAGING_WIF_PROVIDER }}");
  assert.equal(job.env.DEPLOY_SA, "${{ vars.GCP_VISION_STAGING_DEPLOY_SA }}");
  const auth = authStep(job);
  assert.equal(auth.id, "auth");
  assert.equal(auth.with.service_account, "${{ env.DEPLOY_SA }}");
  assert.equal(auth.with.token_format, "access_token");
  assert.equal(auth.with.create_credentials_file, false);
  assert.doesNotMatch(
    JSON.stringify(job),
    /secrets\.|credentials_json|key_file|PRODUCTION|academorix-prod/,
  );
  // the token: one step's env, piped to docker login, never an argument
  const uses = steps(job).filter((s) =>
    JSON.stringify(s).includes("steps.auth.outputs.access_token"),
  );
  assert.equal(uses.length, 1);
  assert.equal(uses[0].env.ACCESS_TOKEN, "${{ steps.auth.outputs.access_token }}");
  assert.match(
    uses[0].run,
    /printf '%s' "\$ACCESS_TOKEN" \| docker login -u oauth2accesstoken --password-stdin "https:\/\/\$\{host\}"/,
  );
  assert.equal(uses[0].run.match(/ACCESS_TOKEN/g).length, 1);
  // built before the credential exists; signed out whatever happens
  const authAt = stepIndex(job, (s) => s.id === "auth");
  for (const f of ["Dockerfile.cpu", "Dockerfile.gpu"])
    assert.ok(stepIndex(job, (s) => (s.run ?? "").includes(`/${f}"`)) < authAt, f);
  const last = steps(job).at(-1);
  assert.equal(last.if, "always()");
  assert.match(last.run, /docker logout/);
});

test("images-staging: both images from the guarded context into staging's own repositories, handed on by digest", () => {
  const job = wf.jobs["images-staging"];
  assert.equal(job.env.CONTEXT, "workers/vision/video-analysis");
  assert.equal(
    job.env.CPU_REPO,
    "me-central1-docker.pkg.dev/academorix-staging/academorix-vision/worker",
  );
  assert.equal(
    job.env.GPU_REPO,
    "europe-west4-docker.pkg.dev/academorix-staging/academorix-vision-gpu/worker-gpu",
  );
  // the guard before any build: the Dockerfiles, the .dockerignore and the build-context test, which must pass;
  // and the registries switched on in staging's tfvars (stage 1)
  const ready = steps(job)[1].run;
  for (const f of [
    "Dockerfile.cpu",
    "Dockerfile.gpu",
    ".dockerignore",
    "src/worker/__tests__/build_context_test.py",
  ])
    assert.ok(ready.includes(f), f);
  assert.match(ready, /for s in enable_registry enable_gpu_registry; do/);
  const guardAt = stepIndex(job, (s) =>
    /-m pytest -p no:cacheprovider src\/worker\/__tests__\/build_context_test\.py$/m.test(
      s.run ?? "",
    ),
  );
  assert.ok(guardAt > 1);
  for (const f of ["Dockerfile.cpu", "Dockerfile.gpu"]) {
    const at = stepIndex(job, (s) => (s.run ?? "").includes(`-f "$CONTEXT/${f}"`));
    assert.ok(at > guardAt, f);
    const run = steps(job)[at].run;
    for (const part of [
      "docker buildx build --platform linux/amd64 --provenance=false --sbom=false",
      `-f "$CONTEXT/${f}" --target runtime --load`,
    ])
      assert.ok(run.includes(part), `${f}: ${part}`);
    assert.match(run.trim(), /"\$CONTEXT"$/, `${f}: the context is the worker directory`);
  }
  // pushed under a tag never reused; the digest read back from the registry is what leaves the job
  const runs = runsOf(job);
  assert.doesNotMatch(runs, /:latest|--push\b/);
  assert.match(runs, /tag="\$\{GITHUB_SHA::12\}-\$\{GITHUB_RUN_ID\}-\$\{GITHUB_RUN_ATTEMPT\}"/);
  assert.match(
    runs,
    /docker push "\$\{CPU_REPO\}:\$\{tag\}"\n\s*docker push "\$\{GPU_REPO\}:\$\{tag\}"/,
  );
  const digests = steps(job).find((s) => s.id === "digests").run;
  assert.match(
    digests,
    /docker buildx imagetools inspect "\$1" --format '\{\{json \.Manifest\}\}'/,
  );
  assert.ok(digests.includes('[[ "$d" =~ ^sha256:[0-9a-f]{64}$ ]]'));
  assert.match(digests, /echo "worker_image=\$\{CPU_REPO\}@\$\{cpu\}" >> "\$GITHUB_OUTPUT"/);
  assert.match(digests, /echo "gpu_worker_image=\$\{GPU_REPO\}@\$\{gpu\}" >> "\$GITHUB_OUTPUT"/);
  assert.deepEqual(job.outputs, {
    worker_image: "${{ steps.digests.outputs.worker_image }}",
    gpu_worker_image: "${{ steps.digests.outputs.gpu_worker_image }}",
  });
});

test("images-pr: GITHUB_TOKEN only (contents + pull-requests write), no Google, the two staging image lines only", () => {
  const job = wf.jobs["images-pr"];
  assert.deepEqual([].concat(job.needs), ["images-staging"]);
  assert.deepEqual(job.permissions, { contents: "write", "pull-requests": "write" });
  assert.equal(job.environment, undefined);
  assert.equal(usesAuth(job), false);
  assert.equal(steps(job)[0].with["persist-credentials"], false);
  assert.deepEqual(job.env, {
    WORKER_IMAGE: "${{ needs.images-staging.outputs.worker_image }}",
    GPU_WORKER_IMAGE: "${{ needs.images-staging.outputs.gpu_worker_image }}",
    TFVARS: "infra/gcp-vision/envs/staging.tfvars",
    PIN_BRANCH: "bot/vision-images-staging",
  });
  const step = steps(job).find((s) => /gh pr create/.test(s.run ?? ""));
  assert.deepEqual(step.env, { GH_TOKEN: "${{ github.token }}" });
  const run = step.run;
  assert.match(
    run,
    /node packages\/academorix\/cli\/bin\/academorix\.mjs ci vision-image-pin "\$TFVARS" --worker "\$WORKER_IMAGE" --gpu "\$GPU_WORKER_IMAGE"/,
  );
  // the diff is exactly the staging tfvars, ready to plan, and the only path committed
  assert.ok(run.includes('[ "$changed" = "$TFVARS" ]'));
  assert.match(run, /infra\/gcp-vision\/scripts\/ci\.sh ready staging/);
  assert.deepEqual(run.match(/git add .*/g), ['git add -- "$TFVARS"']);
  assert.ok(run.indexOf("ci.sh ready staging") < run.indexOf("git push"));
  // an open pull request gets a new commit on its branch; nothing is force-pushed; production never touched
  assert.match(run, /gh pr list --head "\$branch" --base main --state open/);
  assert.match(run, /git push origin "HEAD:refs\/heads\/\$\{branch\}"/);
  assert.doesNotMatch(
    JSON.stringify(job),
    /--force|push -f|\+refs|production\.tfvars|vars\.|secrets\./,
  );
});

test("images-pr: Actions only creates or updates the pin pull request; it never reviews, approves, labels or merges it", () => {
  const job = wf.jobs["images-pr"];
  // the token holds contents + pull-requests write and nothing beyond (no actions, checks, statuses, ...)
  assert.deepEqual(Object.keys(job.permissions).sort(), ["contents", "pull-requests"]);
  assert.equal(job.permissions.contents, "write");
  assert.equal(job.permissions["pull-requests"], "write");
  assert.deepEqual(wf.permissions, { contents: "read" });
  // no marketplace action that could review or merge: checkout and setup-node only
  assert.deepEqual(
    steps(job)
      .filter((s) => s.uses)
      .map((s) => String(s.uses).split("@")[0]),
    ["actions/checkout", "actions/setup-node"],
  );
  const run = steps(job)
    .map((s) => s.run ?? "")
    .join("\n");
  // every gh call is one of these four
  const calls = [...run.matchAll(/(?<![\w-])gh\s+([a-z-]+)(?:\s+([a-z-]+))?/g)].map((m) =>
    `${m[1]} ${m[2] ?? ""}`.trim(),
  );
  assert.deepEqual([...new Set(calls)].sort(), [
    "auth setup-git",
    "pr create",
    "pr edit",
    "pr list",
  ]);
  // gh pr edit changes the body only; gh pr create adds no label
  assert.deepEqual(run.match(/gh pr edit .*/g), [
    'gh pr edit "$pr" --body-file "$RUNNER_TEMP/body.md"',
  ]);
  // the push goes to the pin branch, never to main
  assert.doesNotMatch(run, /git push[^\n]*\bmain\b/);
  // no review, approval, label or merge, by gh, by the REST or GraphQL API, or by curl
  const forbidden = [
    /gh\s+pr\s+review/,
    /--approve/,
    /gh\s+pr\s+merge/,
    /--auto/,
    /gh\s+api/,
    /api\.github\.com/,
    /\bcurl\b|\bwget\b/,
    /\/reviews\b|\/merge\b/,
    /\bAPPROVE\b/,
    /addPullRequestReview|submitPullRequestReview|mergePullRequest|enablePullRequestAutoMerge/,
    /--add-label|--label\b|ready-to-merge/,
  ];
  const text = JSON.stringify(job);
  for (const re of forbidden) assert.doesNotMatch(text, re);
  // the patterns are not vacuous: each way to approve or merge is caught by one of them
  for (const sample of [
    "gh pr review 12 --approve",
    "gh pr merge 12 --squash",
    "gh pr merge --auto --squash 12",
    "gh api repos/o/r/pulls/12/reviews -f event=APPROVE",
    "gh api -X PUT repos/o/r/pulls/12/merge",
    "curl -X POST https://api.github.com/repos/o/r/pulls/12/reviews",
    "gh api graphql -f query='mutation { enablePullRequestAutoMerge(input: {}) { clientMutationId } }'",
    "gh pr edit 12 --add-label ready-to-merge",
  ])
    assert.ok(
      forbidden.some((re) => re.test(sample)),
      sample,
    );
  // and no other job of the workflow reviews or merges a pull request either
  for (const [id, other] of Object.entries(wf.jobs))
    assert.doesNotMatch(JSON.stringify(other), /gh\s+pr\s+(review|merge)|--approve\b/, id);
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

const STAGE_1 = [
  'encore_service_account = "encore-test@academorix-staging.iam.gserviceaccount.com"',
];
const STAGE_2 = [
  "enable_worker_job = true",
  "enable_gpu_job = true",
  `worker_image = "me-central1-docker.pkg.dev/academorix-staging/academorix-vision/worker@sha256:${"1".repeat(64)}"`,
  `gpu_worker_image = "europe-west4-docker.pkg.dev/academorix-staging/academorix-vision-gpu/worker-gpu@sha256:${"3".repeat(64)}"`,
];

test("ci.sh ready: production can plan (every switch off); staging stage 1 plans, stage 2 waits for the digests", () => {
  const sb = sandbox();
  try {
    assert.equal(ci(sb, ["ready", "production"]).status, 0, "production");
    // stage 1: Encore's account is in (owner input 1, 28 Nov), so the committed staging tfvars can plan
    let r = ci(sb, ["ready", "staging"]);
    assert.equal(r.status, 0, r.stdout);
    // without it, Encore's account is the only input stage 1 names
    setVar(sb, "staging", 'encore_service_account = ""');
    r = ci(sb, ["ready", "staging"]);
    assert.equal(r.status, 1, r.stdout);
    assert.equal(
      r.stdout.trim(),
      "envs/staging.tfvars: encore_service_account is not set (apps/academorix/docs/src/internal/runbooks/gcp-vision.md section 4)",
    );
    for (const line of STAGE_1) setVar(sb, "staging", line);
    r = ci(sb, ["ready", "staging"]);
    assert.equal(r.status, 0, r.stdout);
    // stage 2: the job switches without their images name exactly the two digests
    setVar(sb, "staging", "enable_worker_job = true");
    setVar(sb, "staging", "enable_gpu_job = true");
    r = ci(sb, ["ready", "staging"]);
    assert.equal(r.status, 1, r.stdout);
    assert.equal(
      r.stdout.trim(),
      "envs/staging.tfvars: enable_worker_job needs worker_image; enable_gpu_job needs gpu_worker_image",
    );
    for (const line of STAGE_2) setVar(sb, "staging", line);
    r = ci(sb, ["ready", "staging"]);
    assert.equal(r.status, 0, r.stdout);
  } finally {
    sb.cleanup();
  }
});

test("ci.sh ready: an image by tag is refused, with or without a digest; a switched-on job names its missing inputs", () => {
  for (const [line, why] of [
    [
      'worker_image = "me-central1-docker.pkg.dev/academorix-staging/academorix-vision/worker:latest"',
      /worker_image must be pinned by digest/,
    ],
    [
      `gpu_worker_image = "europe-west4-docker.pkg.dev/academorix-staging/academorix-vision-gpu/worker-gpu:v1@sha256:${"3".repeat(64)}"`,
      /gpu_worker_image must be pinned by digest/,
    ],
    ['weights_sha256 = ""', /enable_worker_job needs weights_sha256/],
    ["enable_gpu_registry = false", /enable_gpu_job needs enable_gpu_registry/],
    ["enable_models_bucket = false", /enable_worker_job needs enable_models_bucket/],
  ]) {
    const sb = sandbox();
    try {
      for (const input of [...STAGE_1, ...STAGE_2]) setVar(sb, "staging", input);
      setVar(sb, "staging", line);
      const r = ci(sb, ["ready", "staging"]);
      assert.equal(r.status, 1, line);
      assert.match(r.stdout, why, line);
    } finally {
      sb.cleanup();
    }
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
    setVar(sb, "staging", 'encore_service_account = ""');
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
    assert.equal(ci(sb, ["ready-apply", "production"], { GCP_VISION_APPLY: "true" }).status, 0);
    // staging's stage 1 is ready (Encore's account in, 28 Nov): the owner's switch applies it
    assert.equal(ci(sb, ["ready-apply", "staging"], { GCP_VISION_APPLY: "true" }).status, 0);
    // without Encore's account, the owner's switch alone does not apply it
    setVar(sb, "staging", 'encore_service_account = ""');
    const waiting = ci(sb, ["ready-apply", "staging"], { GCP_VISION_APPLY: "true" });
    assert.equal(waiting.status, 1, waiting.stdout);
    assert.match(waiting.stdout, /encore_service_account is not set/);
    assert.ok(!waiting.stdout.includes(SUMMARY), waiting.stdout);
    for (const line of STAGE_1) setVar(sb, "staging", line);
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

test("bootstrap --dry-run prints the commands and calls nothing; regions fixed (me-central1, GPU repo europe-west4)", () => {
  const sb = sandbox();
  try {
    for (const env of ["staging", "production"]) {
      const r = bootstrap(sb, ["--env", env, "--dry-run"]);
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /DRY RUN/);
      const seen = new Set(r.stdout.match(REGION_RE) ?? []);
      assert.ok(seen.has("me-central1"), env);
      for (const region of seen)
        assert.ok(["me-central1", "europe-west4"].includes(region), `${env}: ${region}`);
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
  // create backs the signed PUT URLs (blurred copy, result.json); derived/ only, by the Terraform binding
  assert.deepEqual(perms("academorixVisionApiResults"), [
    "storage.objects.create",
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

test("regions: storage in me-central1 only; the GPU job in europe-west4, us-central1 its one fallback", () => {
  assert.match(
    block(tf["variables.tf"], 'variable "region"'),
    /condition\s+= var\.region == "me-central1"/,
  );
  assert.match(
    block(tf["variables.tf"], 'variable "gpu_region"'),
    /condition\s+= var\.gpu_region == "europe-west4"/,
  );
  assert.match(
    block(tf["variables.tf"], 'variable "gpu_fallback_region"'),
    /condition\s+= var\.gpu_fallback_region == "us-central1"/,
  );
  for (const env of ["staging", "production"]) {
    assert.match(tfvars(env), /^region\s+= "me-central1"$/m, env);
    assert.match(tfvars(env), /^gpu_region\s+= "europe-west4"$/m, env);
    assert.match(tfvars(env), /^gpu_fallback_region\s+= "us-central1"$/m, env);
  }
  // No other region anywhere in the root; the two GPU regions only in their own variables and tfvars lines.
  const gpuVars = [
    "gpu_region",
    "gpu_fallback_region",
    "gpu_worker_image",
    "gpu_task_timeout_hours",
    "enable_gpu_us_fallback",
  ];
  const varsOutsideGpu = gpuVars.reduce(
    (text, v) => text.replace(block(text, `variable "${v}"`), ""),
    tf["variables.tf"],
  );
  for (const [f, text] of Object.entries({ ...tf, "variables.tf (non-GPU)": varsOutsideGpu })) {
    if (f === "variables.tf") continue;
    for (const r of regionsIn(text)) assert.equal(r, "me-central1", `${f}: ${r}`);
  }
  for (const env of ["staging", "production"])
    for (const line of tfvars(env)
      .split("\n")
      .filter((l) => !/^\s*#/.test(l)))
      for (const r of regionsIn(line))
        assert.ok(
          r === "me-central1" ||
            /^gpu_(region|fallback_region)\s+=/.test(line) ||
            (r === "europe-west4" &&
              /^gpu_worker_image\s+= "europe-west4-docker\.pkg\.dev\//.test(line)),
          `${env}: ${line}`,
        );
});

test("storage stays in Doha: every bucket and the key ring in var.region; the GPU file makes no bucket or key", () => {
  for (const m of allTf.matchAll(
    /^resource "(google_storage_bucket|google_kms_key_ring)" "(\w+)"/gm,
  ))
    assert.match(block(allTf, m[0]), /location\s+= var\.region/, `${m[1]}.${m[2]}`);
  assert.doesNotMatch(
    tf["gpu.tf"],
    /google_storage_bucket"|google_kms_|google_filestore|google_compute_disk/,
  );
  for (const f of ["main.tf", "storage.tf", "job.tf", "providers.tf"])
    assert.doesNotMatch(
      tf[f],
      /var\.gpu_(fallback_)?region/,
      `${f}: only gpu.tf places anything in a GPU region`,
    );
});

test("every switch defaults off and is off in production; staging's are set as V6 rules; production has not signed the DPIA", () => {
  // V6 (CTO Vision track ACA-2506, 28 Nov): staging stage 1 is on (the store, the models bucket, both
  // registries); the two jobs are stage 2, with the image digests that only exist once the registries do;
  // the evaluation bucket waits for the evaluation job and the US fallback for an EU capacity shortage.
  const staging = {
    enable_video_store: true,
    enable_eval_bucket: false,
    enable_registry: true,
    enable_models_bucket: true,
    enable_worker_job: false,
    enable_gpu_registry: true,
    enable_gpu_job: false,
    enable_gpu_us_fallback: false,
  };
  for (const [s, on] of Object.entries(staging)) {
    assert.match(block(tf["variables.tf"], `variable "${s}"`), /default\s+= false/, s);
    assert.match(tfvars("production"), new RegExp(`^${s}\\s+= false$`, "m"), `production: ${s}`);
    assert.match(tfvars("staging"), new RegExp(`^${s}\\s+= ${on}$`, "m"), `staging: ${s}`);
    assert.equal(
      tfvars("staging").match(new RegExp(`^${s}\\s*=`, "gm"))?.length,
      1,
      `staging: ${s} set exactly once`,
    );
  }
  // staging's own inputs that are not the owner's: the callback URL and the generic weights with the
  // register's SHA-256; Encore's account is owner input 1 (in, 28 Nov via the CTO: the Cloud Run service
  // encore-0f0fb8ac); the image digests stay the owner's (see the ready test)
  assert.match(
    tfvars("staging"),
    /^callback_url = "https:\/\/staging\.api\.academorix\.com\/video\/worker\/callback"$/m,
  );
  assert.match(tfvars("staging"), /^detector_weights = "rfdetr-small-coco"$/m);
  assert.match(
    tfvars("staging"),
    /^weights_key\s+= "models\/rfdetr-small-coco\/rf-detr-small\.pth"$/m,
  );
  assert.match(tfvars("staging"), /^weights_sha256\s+= "[0-9a-f]{64}"$/m);
  assert.match(
    tfvars("staging"),
    /^encore_service_account = "encore-c49a95df@academorix-staging\.iam\.gserviceaccount\.com"$/m,
  );
  // the image lines: set once each, empty until the image job's pull request pins staging's own repository by
  // digest (ACA-2506; vision-image-pin.mjs is the only writer)
  const pinned = {
    worker_image:
      /^"(|me-central1-docker\.pkg\.dev\/academorix-staging\/academorix-vision\/worker@sha256:[0-9a-f]{64})"$/,
    gpu_worker_image:
      /^"(|europe-west4-docker\.pkg\.dev\/academorix-staging\/academorix-vision-gpu\/worker-gpu@sha256:[0-9a-f]{64})"$/,
  };
  for (const [v, re] of Object.entries(pinned)) {
    const set = [...tfvars("staging").matchAll(new RegExp(`^${v}\\s*=\\s*(.*)$`, "gm"))];
    assert.equal(set.length, 1, `staging: ${v} set exactly once`);
    assert.match(set[0][1], re, `staging: ${v}`);
    assert.doesNotMatch(tfvars("production"), new RegExp(`^${v}\\s*=`, "m"), `production: ${v}`);
  }
  assert.match(block(tf["variables.tf"], 'variable "assessment_signed"'), /default\s+= false/);
  assert.match(tfvars("production"), /^assessment_signed = false$/m);
  assert.match(block(tf["variables.tf"], 'variable "gpu_transfer_assessed"'), /default\s+= false/);
  assert.match(tfvars("production"), /^gpu_transfer_assessed\s+= false$/m);
  // every resource and data source is counted by a switch (or keyed by the enabled buckets)
  for (const m of allTf.matchAll(/^(resource|data) "([\w]+)" "([\w]+)" \{/gm)) {
    const body = block(allTf, m[0]);
    assert.match(
      body,
      /^\s+(count\s+= (var\.enable_\w+|local\.any_bucket) \? 1 : 0|for_each\s+= local\.(bucket_keys|gpu_jobs))$/m,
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
    "google_cloud_run_v2_job_iam_policy.gpu",
    "google_cloud_run_v2_job_iam_policy.worker",
    "google_kms_crypto_key_iam_policy.bucket_key",
    "google_storage_bucket_iam_policy.eval",
    "google_storage_bucket_iam_policy.models",
    "google_storage_bucket_iam_policy.video",
  ]);
});

test("bindings: the API runs one job; the worker reads raw/ only; derived/ writes are API-signed URLs", () => {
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
  ]);
  // no direct create grant for any runtime account: the blurred copy and result.json arrive by signed URL
  assert.doesNotMatch(video, /objectCreator|objectAdmin/);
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
    "ACADEMORIX_DETECTOR_WEIGHTS",
    "VIDEO_BUCKET",
    "VIDEO_CALLBACK_URL",
    "VIDEO_DERIVED_PREFIX",
    "VIDEO_RAW_PREFIX",
    "VIDEO_RUNNER",
    "VIDEO_SCRATCH_DIR",
    "WEIGHTS_BUCKET",
    "WEIGHTS_KEY",
    "WEIGHTS_SHA256",
    "WEIGHTS_STORE",
  ]);
  assert.match(job, /name\s+= "VIDEO_RUNNER"\s+value = "cloudrun"/);
  assert.match(job, /name\s+= "WEIGHTS_STORE"\s+value = "gcs"/);
  assert.match(block(tf["variables.tf"], 'variable "worker_image"'), /@sha256:\[0-9a-f\]\{64\}\$/);
  // the face-blur pass works in RAM: one in-memory volume within the 32 GiB, mounted at VIDEO_SCRATCH_DIR
  assert.equal((job.match(/volumes \{/g) ?? []).length, 1);
  assert.match(
    job,
    /empty_dir \{\s+medium\s+= "MEMORY"\s+size_limit = "\$\{var\.cpu_scratch_gib\}Gi"/,
  );
  assert.match(job, /name\s+= "VIDEO_SCRATCH_DIR"\s+value = local\.job_scratch/);
  assert.match(job, /mount_path = local\.job_scratch/);
  assert.doesNotMatch(job, /gcs \{|nfs \{|cloud_sql_instance/);
  assert.match(
    block(tf["variables.tf"], 'variable "cpu_scratch_gib"'),
    /var\.cpu_scratch_gib <= 16/,
  );
});

test("the callback secret: named VideoWorkerCallbackSecret, the Encore secret the API reads; never a value here", () => {
  assert.match(tf["main.tf"], /^\s+callback_secret_name = "VideoWorkerCallbackSecret"$/m);
  assert.match(
    block(tf["outputs.tf"], 'output "callback_secret_name"'),
    /value\s+= local\.callback_secret_name/,
  );
  // the same name the API reads it by (an Encore secret, set by the owner)
  assert.match(
    readFileSync(
      join(repo, "services", "vision", "video-analysis", "src", "infra", "secrets.ts"),
      "utf8",
    ),
    /secret\("VideoWorkerCallbackSecret"\)/,
  );
  // a name only: no Secret Manager object, no secret env var on a job, nothing secret in a tfvars file
  assert.doesNotMatch(allTf, /google_secret_manager_|secret_key_ref|value_source/);
  for (const env of ["staging", "production"])
    assert.doesNotMatch(
      tfvars(env)
        .split("\n")
        .filter((l) => !/^\s*#/.test(l))
        .join("\n"),
      /secret/i,
      env,
    );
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

// --- the GPU job (owner decision 27 Nov: processing in the EU, US fallback; storage in Doha) -------------------

test("the GPU job: a Cloud Run JOB with one NVIDIA L4, 8 vCPU / 32 GiB, no zonal redundancy, at most 12 hours", () => {
  const job = block(tf["gpu.tf"], 'resource "google_cloud_run_v2_job" "gpu"');
  assert.match(job, /for_each\s+= local\.gpu_jobs/);
  assert.match(job, /location\s+= each\.value/);
  assert.match(job, /task_count\s+= 1/);
  assert.match(job, /parallelism = 1/);
  assert.match(job, /gpu_zonal_redundancy_disabled = true/);
  assert.match(job, /node_selector \{\s+accelerator = local\.gpu_type\s+\}/);
  assert.match(job, /"nvidia\.com\/gpu" = local\.gpu_count/);
  assert.match(job, /service_account\s+= local\.gpu_sa/);
  assert.match(job, /image = var\.gpu_worker_image/);
  for (const [k, v] of [
    ["gpu_type", '"nvidia-l4"'],
    ["gpu_count", '"1"'],
    ["gpu_cpu", '"8"'],
    ["gpu_memory", '"32Gi"'],
  ])
    assert.match(tf["gpu.tf"], new RegExp(`${k}\\s+= ${v}`), k);
  assert.match(
    block(tf["variables.tf"], 'variable "gpu_task_timeout_hours"'),
    /var\.gpu_task_timeout_hours <= 12/,
  );
  assert.match(
    block(tf["variables.tf"], 'variable "gpu_worker_image"'),
    /\^\$\{var\.gpu_region\}-docker.*academorix-vision-gpu\/worker-gpu@sha256:\[0-9a-f\]\{64\}\$/,
  );
  // the image lives in the EU repository (code only); the US fallback runs the same image
  assert.match(
    block(tf["gpu.tf"], 'resource "google_artifact_registry_repository" "gpu"'),
    /location\s+= var\.gpu_region/,
  );
  // plain settings only: no raw/ prefix (a signed URL of the blurred derived/ object), no secret
  const envNames = [...job.matchAll(/name\s+= "([A-Z0-9_]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(envNames, [
    "ACADEMORIX_DETECTOR_WEIGHTS",
    "VIDEO_BUCKET",
    "VIDEO_CALLBACK_URL",
    "VIDEO_DERIVED_PREFIX",
    "VIDEO_RUNNER",
    "VIDEO_SCRATCH_DIR",
    "VIDEO_SOURCE",
    "VISION_PROCESSING_REGION",
    "WEIGHTS_BUCKET",
    "WEIGHTS_KEY",
    "WEIGHTS_SHA256",
    "WEIGHTS_STORE",
  ]);
  assert.match(job, /name\s+= "VIDEO_SOURCE"\s+value = "signed-url"/);
  assert.match(job, /name\s+= "VIDEO_RUNNER"\s+value = "cloudrun"/);
  assert.match(job, /name\s+= "WEIGHTS_STORE"\s+value = "gcs"/);
  // V6: pinned by digest, a tag refused with or without a digest (its own validation, before the
  // repository check)
  assert.match(
    block(tf["variables.tf"], 'variable "gpu_worker_image"'),
    /\^\[\^:@\]\+\(:\[0-9\]\+\)\?\/\[\^:@\]\+@sha256:\[0-9a-f\]\{64\}\$/,
  );
});

test("footage is never stored outside Doha: signed URL into an in-memory volume, no EU bucket", () => {
  const job = block(tf["gpu.tf"], 'resource "google_cloud_run_v2_job" "gpu"');
  // the transient copy: RAM only, bounded, and the job's only volume
  assert.equal((job.match(/volumes \{/g) ?? []).length, 1);
  assert.match(
    job,
    /empty_dir \{\s+medium\s+= "MEMORY"\s+size_limit = "\$\{var\.gpu_scratch_gib\}Gi"/,
  );
  assert.doesNotMatch(job, /gcs \{|nfs \{|cloud_sql_instance/);
  assert.match(
    block(tf["variables.tf"], 'variable "gpu_scratch_gib"'),
    /var\.gpu_scratch_gib <= 16/,
  );
  // nothing at rest outside me-central1: the only buckets are the three Doha ones (pinned above)
  const buckets = [...allTf.matchAll(/^resource "google_storage_bucket" "(\w+)"/gm)].map(
    (m) => m[1],
  );
  assert.deepEqual(buckets.sort(), ["eval", "models", "video"]);
});

test("the GPU account: no grant on the video bucket (signed URLs only), reads the weights; the API runs the job", () => {
  assert.match(
    tf["gpu.tf"],
    /gpu_sa\s+= "academorix-vision-gpu@\$\{var\.project\}\.iam\.gserviceaccount\.com"/,
  );
  const st = tf["storage.tf"];
  const video = st.slice(
    st.indexOf("video_bindings = concat("),
    st.indexOf('data "google_iam_policy" "video"'),
  );
  const gpuGrants = [
    ...video.matchAll(
      /\{\s+role\s+= ([^\n]+)\s+member\s+= local\.gpu_member\s+title\s+= [^\n]+\s+expression = ([^\n]+)\s+\}/g,
    ),
  ].map((m) => [m[1].trim(), m[2].trim()]);
  assert.deepEqual(gpuGrants, []);
  assert.doesNotMatch(
    video,
    /local\.gpu_member/,
    "the signed URLs of the blurred derived/ object carry the API's grants; the GPU account needs none",
  );
  assert.match(
    st,
    /var\.enable_gpu_job \? \[local\.gpu_member\]/,
    "weights read only with the GPU job",
  );
  const runner = block(tf["gpu.tf"], 'data "google_iam_policy" "gpu_job"');
  assert.match(runner, /role\s+= local\.roles\.job_runner\s+members = \[local\.api_member\]/);
  assert.equal((runner.match(/binding \{/g) ?? []).length, 1);
  assert.match(
    block(tf["gpu.tf"], 'resource "google_cloud_run_v2_job_iam_policy" "gpu"'),
    /for_each\s+= local\.gpu_jobs/,
  );
});

test("derived/ outlives the GPU deadline: 2 days by default and in both tfvars, checked against the timeout", () => {
  const v = block(tf["variables.tf"], 'variable "derived_retention_days"');
  assert.match(v, /default\s+= 2\b/);
  assert.match(
    v,
    /!var\.enable_gpu_job \|\| var\.derived_retention_days \* 24 > var\.gpu_task_timeout_hours \* \(var\.max_retries \+ 1\)/,
  );
  for (const env of ["staging", "production"])
    assert.match(tfvars(env), /^derived_retention_days = 2$/m, env);
});

test("the US fallback: off by default and in both tfvars, only with the EU job, only in us-central1", () => {
  assert.match(block(tf["variables.tf"], 'variable "enable_gpu_us_fallback"'), /default\s+= false/);
  assert.match(
    block(tf["variables.tf"], 'variable "enable_gpu_us_fallback"'),
    /condition\s+= !var\.enable_gpu_us_fallback \|\| var\.enable_gpu_job/,
  );
  for (const env of ["staging", "production"])
    assert.match(tfvars(env), /^enable_gpu_us_fallback = false$/m, env);
  const g = tf["gpu.tf"];
  const jobs = g.slice(
    g.indexOf("gpu_jobs = merge("),
    g.indexOf("\n  )", g.indexOf("gpu_jobs = merge(")),
  );
  assert.ok(jobs.length > 0);
  assert.match(jobs, /var\.enable_gpu_job \? \{ eu = var\.gpu_region \} : \{\}/);
  assert.match(
    jobs,
    /var\.enable_gpu_job && var\.enable_gpu_us_fallback \? \{ us = var\.gpu_fallback_region \} : \{\}/,
  );
  // the GPU job keeps the Doha CPU job as the second runner, and production needs the addendum
  assert.match(
    block(tf["variables.tf"], 'variable "enable_gpu_job"'),
    /var\.enable_worker_job && var\.enable_gpu_registry/,
  );
  assert.match(
    block(tf["variables.tf"], 'variable "gpu_transfer_assessed"'),
    /var\.enable_gpu_registry, var\.enable_gpu_job, var\.enable_gpu_us_fallback/,
  );
});

test("ci.sh ready: the GPU regions are europe-west4 and us-central1 only; production GPU needs the addendum", () => {
  const sb = sandbox();
  try {
    for (const [line, why] of [
      ['gpu_region = "europe-west1"', /gpu_region must be europe-west4/],
      ['gpu_region = "me-central1"', /gpu_region must be europe-west4/],
      ['gpu_fallback_region = "us-east4"', /gpu_fallback_region must be us-central1/],
    ]) {
      const s = sandbox();
      try {
        setVar(s, "staging", line);
        const r = ci(s, ["ready", "staging"]);
        assert.equal(r.status, 1, line);
        assert.match(r.stdout, why);
      } finally {
        s.cleanup();
      }
    }
    setVar(sb, "production", "assessment_signed = true");
    setVar(sb, "production", "enable_gpu_registry = true");
    let r = ci(sb, ["ready", "production"]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /gpu_transfer_assessed is not true/);
    setVar(sb, "production", "gpu_transfer_assessed = true");
    r = ci(sb, ["ready", "production"]);
    assert.equal(r.status, 0, r.stdout);
    // a GPU switch alone is a switch: it needs Encore's account in staging too
    setVar(sb, "staging", 'encore_service_account = ""');
    setVar(sb, "staging", "enable_gpu_job = true");
    r = ci(sb, ["ready", "staging"]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /encore_service_account is not set/);
  } finally {
    sb.cleanup();
  }
});

test("bootstrap: the GPU account has no role; the CI conditions cover the GPU repository and job only", () => {
  const text = readFileSync(join(root, "scripts", "bootstrap.sh"), "utf8");
  assert.match(text, /^GPU_REGION="europe-west4"$/m);
  assert.match(text, /sa_create academorix-vision-gpu /);
  assert.doesNotMatch(
    text,
    /project_grant "serviceAccount:\$\{GPU_SA\}"|--member="serviceAccount:\$\{GPU_SA\}"/,
  );
  assert.match(text, /locations\/\$\{GPU_REGION\}\/repositories\/academorix-vision-gpu/);
  assert.match(text, /\/jobs\/academorix-vision-gpu\\"\)/);
});
