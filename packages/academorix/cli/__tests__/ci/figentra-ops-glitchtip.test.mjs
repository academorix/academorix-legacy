#!/usr/bin/env node
/* ACA-2121: safety rules of GlitchTip in the ops Terraform root (infra/modules/gcp/glitchtip), read from the
   files. CI plans, applies and drift-checks the root (production only after the approval and the owner's
   hold), and nothing may make it public or serve it by accident. The shared platform (Cloud SQL, Redis, network, images) is checked in figentra-ops-root.test.mjs. */
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const root = join(repo, "infra/stacks/figentra/ops");
const MODULE_DIRS = ["app-base", "glitchtip", "twenty", "chatwoot"];
const read = (p) =>
  readFileSync(
    MODULE_DIRS.includes(p.split("/")[0]) ? join(repo, "infra/modules/gcp", p) : join(root, p),
    "utf8",
  );
const stripComments = (t) =>
  t
    .split("\n")
    .filter((l) => !/^\s*#/.test(l))
    .join("\n");
const main = stripComments(read("glitchtip/main.tf"));
const rootMain = stripComments(read("main.tf"));
const vars = read("variables.tf");
const block = (text, start) => {
  const from = text.indexOf(start);
  assert.ok(from >= 0, start);
  let depth = 0;
  for (let i = text.indexOf("{", from); i < text.length; i++) {
    if (text[i] === "{") depth++;
    if (text[i] === "}" && --depth === 0) return text.slice(from, i + 1);
  }
  throw new Error(`unclosed ${start}`);
};
const service = block(main, 'module "service"');
const base = block(main, 'module "base"');

test("the service is the shared cloud-run-service module and exists only when serve says so", () => {
  assert.match(service, /source\s*=\s*"\.\.\/cloud-run-service"/);
  assert.match(service, /count\s*=\s*var\.serve \? 1 : 0/);
  assert.match(rootMain, /serve\s*=\s*lookup\(var\.serve, "glitchtip", false\)/);
  assert.doesNotMatch(main, /resource "google_cloud_run_v2_service"/);
});

test("allUsers never appears in the module: public calls only through public_invoker = var.public_ingestion", () => {
  assert.doesNotMatch(main, /allUsers|allAuthenticatedUsers/);
  assert.match(service, /public_invoker\s*=\s*var\.public_ingestion/);
  assert.match(service, /invoker_members\s*=\s*\[\]/);
  // LB only (CTO 27 Nov): the ingress comes from the root, which takes INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER
  assert.match(service, /ingress\s*=\s*var\.ingress/);
  assert.doesNotMatch(main, /INGRESS_TRAFFIC_ALL"/);
});

test("exactly one instance (all_in_one runs the periodic jobs in the web process), registration off", () => {
  assert.match(service, /min_instances\s*=\s*1/);
  assert.match(service, /max_instances\s*=\s*1/);
  assert.match(service, /SERVER_ROLE\s*=\s*"all_in_one"/);
  assert.match(service, /ENABLE_USER_REGISTRATION\s*=\s*"false"/);
  assert.match(service, /ENABLE_ORGANIZATION_CREATION\s*=\s*"false"/);
  assert.match(service, /cpu_idle\s*=\s*false/);
});

test("the startup probe fits Cloud Run's 240 s ceiling (10 s apart in the module)", () => {
  const failures = Number(service.match(/startup_failure_threshold\s*=\s*(\d+)/)?.[1]);
  assert.ok(failures > 0 && failures * 10 <= 240, `probe window ${failures * 10} s`);
});

test("no password and no secret value: IAM database sign-in through the proxy, SECRET_KEY by name only", () => {
  assert.match(service, /DATABASE_URL\s*=\s*module\.base\.database_url/);
  assert.match(service, /cloud_sql_proxy\s*=\s*\{/);
  assert.match(
    service,
    /SECRET_KEY\s*=\s*\{\s*secret\s*=\s*module\.base\.secrets\["glitchtip-secret-key"\]\s*\}/,
  );
  assert.match(base, /secret_ids\s*=\s*\["glitchtip-secret-key"\]/);
  assert.doesNotMatch(main, /random_password|secret_data|password\s*=/);
  for (const f of readdirSync(join(root, "envs")))
    assert.doesNotMatch(read(`envs/${f}`), /password|secret_key|postgres:\/\//i, f);
});

test("attachments live in the app's private bucket and expire with the events", () => {
  assert.match(base, /source\s*=\s*"\.\.\/app-base"/);
  assert.match(base, /app\s*=\s*"glitchtip"/);
  assert.match(base, /bucket_suffix\s*=\s*"attachments"/);
  assert.match(base, /object_life_days\s*=\s*var\.event_life_days/);
  assert.match(service, /GS_BUCKET_NAME\s*=\s*module\.base\.bucket/);
  assert.match(service, /GLITCHTIP_MAX_EVENT_LIFE_DAYS\s*=\s*tostring\(var\.event_life_days\)/);
});

test("public_ingestion has no default; the CTO's yes (ruling 1, 27 Nov) is written in both tfvars", () => {
  const v = block(vars, 'variable "public_ingestion"');
  assert.doesNotMatch(v, /default\s*=/);
  assert.match(read("envs/production.tfvars"), /^public_ingestion\s*=\s*true$/m);
});

test("the web UI goes behind Cloudflare Access with every ingest path left out (runbook section 2)", () => {
  const runbook = readFileSync(join(repo, "docs/runbooks/gcp-glitchtip.md"), "utf8");
  const section = runbook.slice(runbook.indexOf("## 2."), runbook.indexOf("## 3."));
  for (const path of [
    "/api/*/store/",
    "/api/*/envelope/",
    "/api/*/security/",
    "/api/*/minidump/",
    "/api/embed/error-page/",
    "/v1/logs",
    "/_health/",
  ])
    assert.ok(section.includes(`\`errors.figentra.com${path}\``), path);
  assert.match(section, /@figentra\.com/);
  assert.match(section, /@academorix\.com/);
  assert.match(section, /Bypass/);
});

test("the image is the digest-pinned copy in this project's figentra-glitchtip registry", () => {
  assert.match(rootMain, /image\s*=\s*local\.images\["glitchtip"\]/);
  assert.match(
    read("glitchtip/variables.tf"),
    /figentra-glitchtip\/glitchtip:\[\^@\]\+@sha256:\[0-9a-f\]\{64\}/,
  );
  assert.match(rootMain, /"figentra-\$\{app\}@\$\{var\.project\}\.iam\.gserviceaccount\.com"/);
});

test("only infra-gcp.yml runs this root: plan, drift and its own apply jobs; the runbook exists", () => {
  const wf = parse(readFileSync(join(repo, ".github/workflows/infra-gcp.yml"), "utf8"));
  for (const id of ["test", "plan", "drift"])
    assert.deepEqual(wf.jobs[id].strategy.matrix.root, ["gcp-app", "figentra-ops"], id);
  for (const id of ["apply-staging", "apply-production"])
    assert.doesNotMatch(JSON.stringify(wf.jobs[id]), /figentra-ops/, id);
  assert.deepEqual([].concat(wf.jobs["apply-ops-production"].needs), ["approve-ops-production"]);
  assert.match(JSON.stringify(wf.jobs["apply-ops-production"]), /ci\.sh ready-apply production/);
  // its runtime account and repository come from the owner's bootstrap, never from Terraform
  const boot = readFileSync(join(repo, "infra/bootstrap/gcp/bootstrap.sh"), "utf8");
  assert.match(boot, /local APPS=\(glitchtip chatwoot twenty\)/);
  assert.match(boot, /figentra-glitchtip /);
  assert.doesNotMatch(main, /google_service_account"|google_artifact_registry_repository/);
  for (const f of readdirSync(join(repo, ".github/workflows")))
    if (f !== "infra-gcp.yml")
      assert.doesNotMatch(
        readFileSync(join(repo, ".github/workflows", f), "utf8"),
        /infra\/stacks\/figentra\/ops/,
        f,
      );
  assert.ok(existsSync(join(repo, "docs/runbooks/gcp-glitchtip.md")));
});
