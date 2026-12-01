#!/usr/bin/env node
/* ACA-2122: Twenty in the ops Terraform root (infra/figentra-ops/twenty), CTO ruling 4 (27 Nov), read from the
   files: Cloud Run server + a worker pool, the free self-hosted edition only (never a paid key, nothing
   settable from the admin panel), sign-up closed (open only in a setup window behind Access), LOGIC_FUNCTION_TYPE
   on as the 17 Nov demo findings need (LOCAL, never LAMBDA), telemetry off, Resend SMTP only, nothing public
   or serving by accident. The shared platform is checked in figentra-ops-root.test.mjs. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const read = (p) => readFileSync(join(repo, p), "utf8");
const stripComments = (t) =>
  t
    .split("\n")
    .filter((l) => !/^\s*#/.test(l))
    .map((l) => l.replace(/\s#\s.*$/, ""))
    .join("\n");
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

const main = stripComments(read("infra/figentra-ops/twenty/main.tf"));
const tvars = read("infra/figentra-ops/twenty/variables.tf");
const rootMain = stripComments(read("infra/figentra-ops/main.tf"));
const rootVars = read("infra/figentra-ops/variables.tf");
const server = block(main, 'module "server"');
const worker = block(main, 'module "worker"');
const env = block(main, "\n  env = {");
const secretEnv = block(main, "\n  secret_env = {");
const twentyModule = block(rootMain, 'module "twenty"');
const tfvars = ["production"].map((f) => [f, read(`infra/figentra-ops/envs/${f}.tfvars`)]);
const everything = [
  ["twenty/main.tf", main],
  ["twenty/variables.tf", stripComments(tvars)],
  ["main.tf", rootMain],
  ["variables.tf", stripComments(rootVars)],
  ...tfvars.map(([f, t]) => [f, stripComments(t)]),
];

test("server is the shared cloud-run-service module, the worker the shared worker-pool module, both only when serving", () => {
  assert.match(server, /source\s*=\s*"\.\.\/\.\.\/gcp-modules\/cloud-run-service"/);
  assert.match(worker, /source\s*=\s*"\.\.\/\.\.\/gcp-modules\/cloud-run-worker-pool"/);
  for (const [name, b] of [
    ["server", server],
    ["worker", worker],
  ])
    assert.match(b, /count\s*=\s*var\.serve \? 1 : 0/, name);
  assert.match(twentyModule, /serve\s*=\s*lookup\(var\.serve, "twenty", false\)/);
  assert.doesNotMatch(main, /resource "google_cloud_run_v2_(service|worker_pool|job)"/);
  for (const [f, t] of tfvars) assert.match(t, /^serve\s*=\s*\{\}$/m, f);
});

test("server: one instance only (migrations and upgrade never run twice), always warm, probes on /healthz", () => {
  assert.match(server, /min_instances\s*=\s*1\b/);
  assert.match(server, /max_instances\s*=\s*1\b/);
  assert.match(server, /command\s*=\s*local\.command/);
  assert.match(main, /entrypoint\s*=\s*\["\/app\/entrypoint\.sh"\]/);
  assert.match(server, /args\s*=\s*\["node", "dist\/main"\]/);
  assert.match(server, /port\s*=\s*3000\b/);
  assert.match(server, /health_path\s*=\s*"\/healthz"/);
  const failures = Number(server.match(/startup_failure_threshold\s*=\s*(\d+)/)?.[1]);
  assert.ok(failures * 10 <= 240, `${failures} x 10 s`);
});

test("worker: always one instance, never migrates or registers cron jobs, nobody can call it", () => {
  assert.match(worker, /instance_count\s*=\s*1\b/);
  assert.match(worker, /args\s*=\s*\["yarn", "worker:prod"\]/);
  assert.match(worker, /DISABLE_DB_MIGRATIONS\s*=\s*"true"/);
  assert.match(worker, /DISABLE_CRON_JOBS_REGISTRATION\s*=\s*"true"/);
  assert.doesNotMatch(env, /DISABLE_DB_MIGRATIONS|DISABLE_CRON_JOBS_REGISTRATION/);
  for (const b of [server, worker]) {
    assert.match(b, /cloud_sql_proxy\s*=\s*local\.cloud_sql_proxy/);
    assert.match(b, /vpc_egress\s*=\s*var\.vpc_egress/);
    assert.match(b, /gcs_volumes\s*=\s*local\.storage/);
    assert.match(b, /secret_env\s*=\s*local\.secret_env/);
  }
});

test("the free self-hosted edition only: no paid key anywhere, settings only from Terraform", () => {
  for (const [f, t] of everything) assert.doesNotMatch(t, /ENTERPRISE_KEY|BILLING|STRIPE/i, f);
  assert.match(env, /IS_CONFIG_VARIABLES_IN_DB_ENABLED\s*=\s*"false"/);
  assert.match(env, /IS_MULTIWORKSPACE_ENABLED\s*=\s*"false"/);
  assert.match(
    read("apps/academorix/help/src/internal/runbooks/gcp-twenty.md"),
    /free self-hosted edition/i,
  );
});

// CTO, 27 Nov: no second ingress and no `gcloud run services proxy`. The setup window is reached through the
// load balancer behind the admin-only Access application, and sign-up closes again when it ends.
test("sign-up closed; open only in a setup window behind the admin-only Access application", () => {
  assert.match(env, /IS_SIGN_UP_DISABLED\s*=\s*var\.setup_window \? "false" : "true"/);
  assert.match(env, /IS_WORKSPACE_CREATION_LIMITED_TO_SERVER_ADMINS\s*=\s*"true"/);
  assert.match(env, /SERVER_URL\s*=\s*var\.public_url/);
  assert.doesNotMatch(main, /localhost:8080/);
  const window = block(rootVars, 'variable "twenty_setup_window"');
  assert.match(window, /default\s*=\s*false/);
  assert.match(
    window,
    /!var\.twenty_setup_window \|\| \(var\.twenty_public_access == true && var\.twenty_behind_cloudflare_access\)/,
  );
  assert.match(twentyModule, /setup_window\s*=\s*var\.twenty_setup_window/);
  // the safe default is committed: sign-up closed, not public, the window shut
  for (const [f, t] of tfvars) {
    assert.match(stripComments(t), /^twenty_setup_window\s*=\s*false$/m, f);
    assert.match(stripComments(t), /^twenty_public_access\s*=\s*false$/m, f);
  }
  const runbook = read("apps/academorix/help/src/internal/runbooks/gcp-twenty.md");
  assert.doesNotMatch(runbook, /gcloud run services proxy figentra-twenty/);
  assert.match(runbook, /Figentra CRM \(setup\)/);
  assert.match(runbook, /named\s+admins only, session 1h, MFA required/);
  assert.match(runbook, /`twenty_setup_window = false` in the next pull request/);
});

test("LOGIC_FUNCTION_TYPE per the 17 Nov demo findings: LOCAL by default, never LAMBDA", () => {
  assert.match(env, /LOGIC_FUNCTION_TYPE\s*=\s*var\.logic_function_type/);
  assert.match(block(rootVars, 'variable "twenty_logic_function_type"'), /default\s*=\s*"LOCAL"/);
  assert.match(
    block(tvars, 'variable "logic_function_type"'),
    /contains\(\["LOCAL", "DISABLED"\], var\.logic_function_type\)/,
  );
  assert.match(twentyModule, /logic_function_type\s*=\s*var\.twenty_logic_function_type/);
  for (const [f, t] of everything) assert.doesNotMatch(t, /"LAMBDA"|LAMBDA_|E_2_B|E2B_API_KEY/, f);
  assert.match(env, /CODE_INTERPRETER_TYPE\s*=\s*"DISABLED"/);
  // CTO ruling 2 (27 Nov): LOCAL accepted while only staff write functions; the risk stays recorded
  const runbook = read("apps/academorix/help/src/internal/runbooks/gcp-twenty.md");
  assert.match(runbook, /CTO ruling 2 \(27 Nov\)/);
  assert.match(runbook, /before any customer-written function/);
  assert.match(runbook, /no sandboxing/);
});

test("public only behind Cloudflare Access (CTO ruling 1), and never serving without the decision", () => {
  assert.doesNotMatch(main, /allUsers|allAuthenticatedUsers/);
  assert.match(server, /invoker_members\s*=\s*\[\]/);
  assert.match(server, /public_invoker\s*=\s*var\.public_access == true/);
  const decision = block(rootVars, 'variable "twenty_public_access"');
  assert.match(decision, /default\s*=\s*null/);
  assert.match(
    decision,
    /var\.twenty_public_access != null \|\| !lookup\(var\.serve, "twenty", false\)/,
  );
  const access = block(rootVars, 'variable "twenty_behind_cloudflare_access"');
  assert.match(access, /default\s*=\s*false/);
  assert.match(
    access,
    /var\.twenty_behind_cloudflare_access \|\| var\.twenty_public_access != true/,
  );
  for (const [f, t] of tfvars)
    assert.doesNotMatch(stripComments(t), /^twenty_(public_access\s*=\s*true|behind_)/m, f);
  const runbook = read("apps/academorix/help/src/internal/runbooks/gcp-twenty.md");
  assert.match(runbook, /`@figentra\.com` and `@academorix\.com`/);
});

test("telemetry off, no AI provider and no outside processor configured", () => {
  assert.match(env, /TELEMETRY_ENABLED\s*=\s*"false"/);
  for (const [f, t] of everything)
    assert.doesNotMatch(
      t,
      /OPENAI|ANTHROPIC|GOOGLE_API_KEY|XAI_API_KEY|GROQ|MISTRAL|TYPESAFE_AI|SENTRY_DSN|AUTH_GOOGLE|AUTH_MICROSOFT|MESSAGING_PROVIDER|CALENDAR_PROVIDER/,
      f,
    );
  assert.match(env, /SERVER_URL/);
  assert.match(
    read("infra/figentra-ops/envs/production.tfvars"),
    /^twenty_public_url\s*=\s*"https:\/\/crm\.figentra\.com"$/m,
  );
});

test("mail through Resend SMTP only, its key from the shared secret", () => {
  assert.match(env, /EMAIL_DRIVER\s*=\s*"smtp"/);
  assert.match(env, /EMAIL_SMTP_HOST\s*=\s*"smtp\.resend\.com"/);
  assert.match(env, /EMAIL_SMTP_PORT\s*=\s*"587"/);
  assert.match(env, /EMAIL_FROM_ADDRESS\s*=\s*"crm@figentra\.com"/);
  assert.match(secretEnv, /EMAIL_SMTP_PASSWORD\s*=\s*\{\s*secret\s*=\s*var\.smtp_secret_id\s*\}/);
  assert.doesNotMatch(env, /EMAIL_SMTP_NO_TLS/);
  assert.match(twentyModule, /smtp_secret_id\s*=\s*google_secret_manager_secret\.smtp\.id/);
});

test("secrets come from names, never values; the database URL carries no password", () => {
  for (const [k, name] of [
    ["APP_SECRET", "twenty-app-secret"],
    ["ENCRYPTION_KEY", "twenty-encryption-key"],
  ])
    assert.match(
      secretEnv,
      new RegExp(
        `${k}\\s*=\\s*\\{\\s*secret\\s*=\\s*module\\.base\\.secrets\\["${name}"\\]\\s*\\}`,
      ),
      k,
    );
  assert.doesNotMatch(env, /APP_SECRET|ENCRYPTION_KEY|PASSWORD/);
  assert.match(env, /PG_DATABASE_URL\s*=\s*module\.base\.database_url/);
  assert.match(
    read("infra/figentra-ops/app-base/outputs.tf"),
    /"postgres:\/\/\$\{urlencode\(google_sql_user\.this\.name\)\}@127\.0\.0\.1:5432\//,
  );
  assert.match(env, /REDIS_URL\s*=\s*var\.redis_url/);
  assert.match(twentyModule, /local\.redis_url\["twenty"\]/);
});

test("Redis TLS in production (CTO ruling 3): rediss:// and the instance's CA through NODE_EXTRA_CA_CERTS", () => {
  assert.match(twentyModule, /redis_ca_pem\s*=\s*local\.redis_ca_pem/);
  assert.match(
    main,
    /redis_tls_env\s*=\s*var\.redis_ca_pem == "" \? \{\} : \{ REDIS_CA_PEM = var\.redis_ca_pem \}/,
  );
  assert.match(main, /run_env\s*=\s*merge\(local\.env, local\.redis_tls_env\)/);
  assert.match(
    main,
    /command\s*=\s*var\.redis_ca_pem == "" \? local\.entrypoint : concat\(\["sh", "-c", local\.redis_tls_shim, "redis-tls"\], local\.entrypoint\)/,
  );
  const from = main.indexOf("redis_tls_shim = join(");
  assert.ok(from >= 0, "redis_tls_shim");
  const shim = main.slice(from, main.indexOf("])", from));
  assert.match(shim, /export NODE_EXTRA_CA_CERTS=\/tmp\/redis-ca\.pem/);
  assert.match(shim, /exec \\"\$@\\"/);
  for (const [name, b] of [
    ["server", server],
    ["worker", worker],
  ]) {
    assert.match(b, /command\s*=\s*local\.command/, name);
    assert.match(b, /env\s*=\s*(merge\()?local\.run_env/, name);
  }
  // TLS is never weakened: no setting turns certificate checks off
  for (const [f, t] of everything)
    assert.doesNotMatch(t, /NODE_TLS_REJECT_UNAUTHORIZED|rejectUnauthorized/, f);
});

test("files: the private bucket mounted at Twenty's local storage with the runtime identity; no storage key", () => {
  assert.match(env, /STORAGE_TYPE\s*=\s*"local"/);
  const storage = block(main, "storage = {");
  assert.match(storage, /mount_path\s*=\s*"\/app\/packages\/twenty-server\/\.local-storage"/);
  assert.match(storage, /"uid=1000", "gid=1000"/);
  assert.doesNotMatch(
    main,
    /STORAGE_S3|google_service_account_key|google_storage_hmac_key|ACCESS_KEY/,
  );
});

test("the image is Twenty's digest-pinned copy in this project's registry", () => {
  assert.match(twentyModule, /image\s*=\s*local\.images\["twenty"\]/);
  assert.match(block(tvars, 'variable "image"'), /figentra-twenty\/twenty:\[\^@\]\+@sha256/);
});

test("the owner's bootstrap makes the twenty runtime account and its repository; the deploy identity may act as it", () => {
  const r = spawnSync(
    "bash",
    [
      join(repo, "infra/gcp-bootstrap.sh"),
      "--root",
      "figentra-ops",
      "--env",
      "production",
      "--dry-run",
    ],
    { encoding: "utf8", env: { PATH: process.env.PATH } },
  );
  assert.equal(r.status, 0, r.stderr);
  const c = r.stdout.split("\n").filter((l) => l.startsWith("+ "));
  const sa = "figentra-twenty@figentra-ops.iam.gserviceaccount.com";
  assert.ok(c.some((l) => l.includes("service-accounts create figentra-twenty ")));
  assert.ok(c.some((l) => l.includes("artifacts repositories create figentra-twenty ")));
  for (const role of ["roles/cloudsql.client", "roles/cloudsql.instanceUser"])
    assert.ok(
      c.some((l) =>
        l.includes(
          `--member=serviceAccount:${sa} --role=${role} --condition=expression=resource.name == "projects/figentra-ops/instances/figentra-ops"`,
        ),
      ),
      role,
    );
  assert.ok(
    c.some((l) =>
      l.includes(
        `add-iam-policy-binding ${sa} --member=serviceAccount:tf-ops-deploy@figentra-ops.iam.gserviceaccount.com --role=roles/iam.serviceAccountUser`,
      ),
    ),
  );
  // its Cloud Run resources (server service and worker pool) are reached by the deploy
  // identity's run.admin on the ops project itself, unconditioned: Cloud Run takes no resource-name
  // condition, so the project is the boundary (CTO ruling 27 Nov)
  const run = c.find((l) =>
    l.includes("tf-ops-deploy@figentra-ops.iam.gserviceaccount.com --role=roles/run.admin "),
  );
  assert.match(run, /^\+ gcloud projects add-iam-policy-binding figentra-ops /);
  assert.match(run, /--condition=None --quiet$/);
  for (const m of read("infra/figentra-ops/twenty/main.tf").matchAll(
    /^\s*name\s*=\s*"(figentra-twenty[^"]*)"/gm,
  ))
    assert.ok(m[1].startsWith("figentra-twenty"), m[1]);
  // its secrets fall inside the secret-names condition (never a value)
  const sec = c.find((l) =>
    l.includes("--role=projects/figentra-ops/roles/figentraOpsSecretNames "),
  );
  assert.match(sec, /secrets\/twenty-/);
});

test("CI plans, applies and drift-checks the root holding twenty; production only behind its approval", () => {
  const wf = parse(read(".github/workflows/infra-gcp.yml"));
  for (const id of ["plan", "drift"])
    assert.ok(wf.jobs[id].strategy.matrix.root.includes("figentra-ops"), id);
  // production only (owner decision 27 Nov): no staging ops apply job
  assert.equal(wf.jobs["apply-ops-staging"], undefined);
  assert.equal(wf.jobs["apply-ops-production"].environment, "production");
  assert.deepEqual([].concat(wf.jobs["apply-ops-production"].needs), ["approve-ops-production"]);
});
