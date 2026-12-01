#!/usr/bin/env node
/* ACA-2119: Chatwoot in the ops Terraform root (infra/figentra-ops/chatwoot), CTO ruling 3 (27 Nov), read from the
   files: Cloud Run web + a Sidekiq worker pool with min instances 1, telemetry and hub push off, Resend SMTP
   only, sign-up closed, two-step sign-in (MFA encryption keys as secret names), Arabic and English, retention
   per privacy policy v1.0, nothing public or serving by accident, and support.chat.provider still `none`.
   The shared platform (Cloud SQL, Redis, buckets, secrets, images) is checked in figentra-ops-root.test.mjs. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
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

const main = stripComments(read("infra/figentra-ops/chatwoot/main.tf"));
const cvars = read("infra/figentra-ops/chatwoot/variables.tf");
const rootMain = stripComments(read("infra/figentra-ops/main.tf"));
const rootVars = read("infra/figentra-ops/variables.tf");
const pool = stripComments(read("infra/gcp-modules/cloud-run-worker-pool/main.tf"));
const poolVars = read("infra/gcp-modules/cloud-run-worker-pool/variables.tf");
const web = block(main, 'module "web"');
const worker = block(main, 'module "worker"');
const env = block(main, "\n  env = {");
const secretEnv = block(main, "\n  secret_env = {");
const job = block(main, 'resource "google_cloud_run_v2_job" "retention"');
const scheduler = block(main, 'resource "google_cloud_scheduler_job" "retention"');

test("web is the shared cloud-run-service module, the worker the shared worker-pool module, both only when serving", () => {
  assert.match(web, /source\s*=\s*"\.\.\/\.\.\/gcp-modules\/cloud-run-service"/);
  assert.match(worker, /source\s*=\s*"\.\.\/\.\.\/gcp-modules\/cloud-run-worker-pool"/);
  for (const [name, b] of [
    ["web", web],
    ["worker", worker],
    ["job", job],
    ["scheduler", scheduler],
  ])
    assert.match(b, /count\s*=\s*var\.serve \? 1 : 0/, name);
  assert.match(rootMain, /serve\s*=\s*lookup\(var\.serve, "chatwoot", false\)/);
  assert.doesNotMatch(main, /resource "google_cloud_run_v2_(service|worker_pool)"/);
  assert.match(read("infra/figentra-ops/envs/production.tfvars"), /^serve\s*=\s*\{\}$/m);
});

test("the Sidekiq worker: min instances 1, a fixed count that never reaches zero, nobody can call it", () => {
  assert.match(worker, /instance_count\s*=\s*1\b/);
  assert.match(worker, /args\s*=\s*\["bundle", "exec", "sidekiq", "-C", "config\/sidekiq\.yml"\]/);
  assert.match(pool, /scaling_mode\s*=\s*"MANUAL"/);
  assert.match(pool, /manual_instance_count\s*=\s*var\.instance_count/);
  assert.match(block(poolVars, 'variable "instance_count"'), /var\.instance_count >= 1/);
  assert.doesNotMatch(pool, /iam_(binding|member|policy)|allUsers/);
  assert.match(pool, /"--private-ip"/);
  assert.match(pool, /"--auto-iam-authn"/);
  assert.match(block(poolVars, 'variable "image"'), /@sha256:\[0-9a-f\]\{64\}\$/);
});

test("web: at least one warm instance; Rails prepares the database before it serves", () => {
  assert.match(web, /min_instances\s*=\s*1\b/);
  assert.match(web, /db:chatwoot_prepare && exec bundle exec rails s -p 3000/);
  assert.match(web, /health_path\s*=\s*"\/api"/);
  const failures = Number(web.match(/startup_failure_threshold\s*=\s*(\d+)/)?.[1]);
  assert.ok(failures * 10 <= 240, `${failures} x 10 s`);
  for (const b of [web, worker]) {
    assert.match(b, /cloud_sql_proxy\s*=\s*local\.cloud_sql_proxy/);
    assert.match(b, /vpc_egress\s*=\s*var\.vpc_egress/);
    assert.match(b, /gcs_volumes\s*=\s*local\.storage/);
  }
});

test("private until behind Cloudflare Access (CTO 27 Nov), never serving without the decision", () => {
  assert.doesNotMatch(main, /allUsers|allAuthenticatedUsers/);
  assert.match(web, /invoker_members\s*=\s*\[\]/);
  assert.match(web, /public_invoker\s*=\s*var\.public_access == true/);
  const decision = block(rootVars, 'variable "chatwoot_public_access"');
  assert.match(decision, /default\s*=\s*null/);
  assert.match(
    decision,
    /var\.chatwoot_public_access != null \|\| !lookup\(var\.serve, "chatwoot", false\)/,
  );
  // public ONLY behind Access: a bool with no default, refusing chatwoot_public_access = true without it
  const access = block(rootVars, 'variable "chatwoot_behind_cloudflare_access"');
  assert.match(access, /type\s*=\s*bool/);
  assert.doesNotMatch(access, /default\s*=/);
  assert.match(
    access,
    /condition\s*=\s*var\.chatwoot_behind_cloudflare_access \|\| var\.chatwoot_public_access != true/,
  );
  for (const f of ["production"]) {
    const t = stripComments(read(`infra/figentra-ops/envs/${f}.tfvars`));
    assert.match(t, /^chatwoot_public_access\s*=\s*false$/m, f);
    assert.match(t, /^chatwoot_behind_cloudflare_access\s*=\s*false$/m, f);
  }
  // the daily two-step count stays as a second signal behind Access
  assert.match(read("infra/figentra-ops/chatwoot/main.tf"), /job: "chatwoot-access-check"/);
  assert.match(
    read("apps/academorix/docs/src/internal/runbooks/gcp-chatwoot.md"),
    /Two-step stays a second signal/,
  );
});

// Evaluates the root's variable validations for one set of values, without a cloud: a scratch copy of
// variables.tf, `terraform console -input=false` with -var. Skipped where terraform is not installed.
// `terraform console` reports a failed validation as an error but still exits 0, so the answer is read from
// its output, not its status. (The missing-value case is covered above: the variable has no default, and
// ci.sh ready refuses a tfvars without it, packages/academorix/cli/__tests__/ci/infra-gcp.test.mjs.)
const terraform = spawnSync("terraform", ["version"], { encoding: "utf8" }).status === 0;
const consoleWith = (vars) => {
  const dir = mkdtempSync(join(tmpdir(), "figentra-ops-vars-"));
  try {
    writeFileSync(join(dir, "variables.tf"), rootVars);
    const args = ["console", "-input=false"];
    for (const [k, v] of Object.entries(vars)) args.push(`-var=${k}=${v}`);
    const r = spawnSync("terraform", [`-chdir=${dir}`, ...args], {
      encoding: "utf8",
      input: "var.chatwoot_public_access\n",
      env: { PATH: process.env.PATH, HOME: process.env.HOME, TF_IN_AUTOMATION: "1" },
    });
    // oxlint-disable-next-line no-control-regex -- strips terraform's ANSI colours
    const out = `${r.stdout}${r.stderr}`.replace(/\u001b\[[0-9;]*m/g, "");
    return { status: r.status, out, flat: out.replace(/[\s│]+/g, " ") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
const base = {
  environment: "production",
  project: "figentra-ops",
  region: "me-central1",
  glitchtip_public_url: "https://errors.figentra.com",
  chatwoot_public_url: "https://desk.figentra.com",
  twenty_public_url: "https://crm.figentra.com",
  public_ingestion: "true",
  chatwoot_retention_days: "730",
  db_tier: "db-custom-2-7680",
  db_high_availability: "true",
  redis_tier: "STANDARD_HA",
  redis_transit_encryption_mode: "SERVER_AUTHENTICATION",
  cloud_sql_proxy_cpu: "1",
  cloud_sql_proxy_memory: "256Mi",
};

test(
  "terraform refuses a public Chatwoot without Cloudflare Access, and accepts it behind Access",
  { skip: !terraform && "terraform not installed" },
  () => {
    const refused = consoleWith({
      ...base,
      chatwoot_public_access: "true",
      chatwoot_behind_cloudflare_access: "false",
    });
    assert.equal(refused.status, 0, refused.out);
    assert.match(refused.out, /Error: Invalid value for variable/);
    assert.match(
      refused.flat,
      /chatwoot_public_access = true needs chatwoot_behind_cloudflare_access = true/,
    );
    for (const [pub, behind] of [
      ["true", "true"],
      ["false", "false"],
      ["false", "true"],
    ]) {
      const ok = consoleWith({
        ...base,
        chatwoot_public_access: pub,
        chatwoot_behind_cloudflare_access: behind,
      });
      assert.equal(ok.status, 0, ok.out);
      assert.doesNotMatch(ok.out, /Error:/, `${pub}/${behind}: ${ok.out}`);
      assert.match(ok.out, new RegExp(`^${pub}$`, "m"), ok.out);
    }
  },
);

// CTO, 27 Nov: no second ingress and no `gcloud run services proxy`. The super admin is made through the
// same load balancer, behind its own Access application (named admins, MFA, 1h), so the old
// "made privately first" variable is gone and public Chatwoot still needs Access.
test("no proxy path: a public Chatwoot needs Access, and the super admin is made behind the admin-only application", () => {
  assert.doesNotMatch(rootVars, /chatwoot_super_admin_made/);
  for (const f of ["production"])
    assert.doesNotMatch(
      stripComments(read(`infra/figentra-ops/envs/${f}.tfvars`)),
      /chatwoot_super_admin_made/,
      f,
    );
  assert.match(
    block(rootVars, 'variable "chatwoot_behind_cloudflare_access"'),
    /var\.chatwoot_behind_cloudflare_access \|\| var\.chatwoot_public_access != true/,
  );
  const runbook = read("apps/academorix/docs/src/internal/runbooks/gcp-chatwoot.md");
  assert.doesNotMatch(runbook, /chatwoot_super_admin_made = true/);
  assert.doesNotMatch(runbook, /gcloud run services proxy figentra-chatwoot/);
  assert.match(runbook, /Figentra Desk \(super admin\)/);
  assert.match(runbook, /named admins only, session 1h, MFA\s+required/);
});

test("two-step for every agent: policy plus a daily count of who has not (no names in logs)", () => {
  const script = read("infra/figentra-ops/chatwoot/main.tf").match(
    /<<-RUBY\n([\s\S]*?)\n\s*RUBY/,
  )?.[1];
  assert.match(script, /job: "chatwoot-access-check"/);
  assert.match(script, /otp_required_for_login: false/);
  assert.match(script, /GlobalConfigService\.load\("ENABLE_ACCOUNT_SIGNUP", "false"\)/);
  const check = script.slice(script.indexOf("chatwoot-access-check"));
  assert.doesNotMatch(check, /email|display_name|full_name|pluck/);
  assert.match(script, /rescue StandardError/);
  const runbook = read("apps/academorix/docs/src/internal/runbooks/gcp-chatwoot.md");
  assert.match(runbook, /no setting that forces two-step/);
  assert.match(runbook, /without_two_step/);
});

test("Redis TLS in production (CTO ruling 3): rediss://, peer verified, the instance's CA beside the system bundle", () => {
  assert.match(block(rootMain, 'module "chatwoot"'), /redis_ca_pem\s*=\s*local\.redis_ca_pem/);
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
  // the system bundle is kept (Resend SMTP and webhooks need it) and the Redis CA added to it
  assert.match(shim, /\/etc\/ssl\/cert\.pem \/etc\/ssl\/certs\/ca-certificates\.crt/);
  assert.match(shim, /export SSL_CERT_FILE=\/tmp\/ca-with-redis\.pem/);
  assert.match(shim, /exit 1/);
  for (const [name, b] of [
    ["web", web],
    ["worker", worker],
    ["job", job],
  ]) {
    assert.match(b, /command\s*=\s*local\.command/, name);
    assert.match(b, /local\.run_env/, name);
  }
  // the peer is always verified: Chatwoot turns checks off only with REDIS_OPENSSL_VERIFY_MODE=none
  assert.doesNotMatch(main, /REDIS_OPENSSL_VERIFY_MODE|VERIFY_NONE/);
});

test("telemetry and hub push off, sign-up closed, Rack::Attack on", () => {
  assert.match(env, /DISABLE_TELEMETRY\s*=\s*"true"/);
  assert.match(env, /ENABLE_PUSH_RELAY_SERVER\s*=\s*"false"/);
  assert.match(env, /ENABLE_ACCOUNT_SIGNUP\s*=\s*"false"/);
  assert.match(env, /ENABLE_RACK_ATTACK\s*=\s*"true"/);
  assert.match(env, /FORCE_SSL\s*=\s*"true"/);
  assert.match(env, /FRONTEND_URL\s*=\s*var\.public_url/);
  assert.match(
    read("infra/figentra-ops/envs/production.tfvars"),
    /^chatwoot_public_url\s*=\s*"https:\/\/desk\.figentra\.com"$/m,
  );
});

test("mail through Resend SMTP only, its key from the shared secret", () => {
  assert.match(env, /SMTP_ADDRESS\s*=\s*"smtp\.resend\.com"/);
  assert.match(env, /SMTP_PORT\s*=\s*"587"/);
  assert.match(env, /SMTP_ENABLE_STARTTLS_AUTO\s*=\s*"true"/);
  assert.match(env, /MAILER_SENDER_EMAIL\s*=\s*"Figentra Desk <desk@figentra\.com>"/);
  assert.match(secretEnv, /SMTP_PASSWORD\s*=\s*\{\s*secret\s*=\s*var\.smtp_secret_id\s*\}/);
  assert.doesNotMatch(
    main,
    /sendgrid|mailgun|postmark|amazonses|MAILER_INBOUND_EMAIL_DOMAIN|RAILS_INBOUND_EMAIL/i,
  );
  assert.match(rootMain, /smtp_secret_id\s*=\s*google_secret_manager_secret\.smtp\.id/);
});

test("two-step sign-in: the MFA encryption keys come from secret names, never values", () => {
  for (const k of [
    "ACTIVE_RECORD_ENCRYPTION_PRIMARY_KEY",
    "ACTIVE_RECORD_ENCRYPTION_DETERMINISTIC_KEY",
    "ACTIVE_RECORD_ENCRYPTION_KEY_DERIVATION_SALT",
    "SECRET_KEY_BASE",
  ])
    assert.match(
      secretEnv,
      new RegExp(`${k}\\s*=\\s*\\{\\s*secret\\s*=\\s*module\\.base\\.secrets\\[`),
      k,
    );
  assert.doesNotMatch(env, /ACTIVE_RECORD_ENCRYPTION|SECRET_KEY_BASE|PASSWORD/);
});

test("Arabic and English: English before sign-in, Arabic per account and agent", () => {
  assert.match(env, /DEFAULT_LOCALE\s*=\s*"en"/);
  assert.match(read("apps/academorix/docs/src/internal/runbooks/gcp-chatwoot.md"), /Arabic/);
});

test("files: the private bucket mounted with the runtime identity; no storage key or HMAC key anywhere", () => {
  assert.match(env, /ACTIVE_STORAGE_SERVICE\s*=\s*"local"/);
  assert.match(block(main, "storage = {"), /mount_path\s*=\s*"\/app\/storage"/);
  assert.doesNotMatch(
    main,
    /GCS_CREDENTIALS|google_service_account_key|google_storage_hmac_key|STORAGE_SECRET_ACCESS_KEY/,
  );
  assert.doesNotMatch(env, /DATABASE_URL|POSTGRES_PASSWORD/);
});

test("retention per privacy policy v1.0.1: at most 24 months after the last contact, run daily", () => {
  const policy = read("apps/academorix/docs/src/internal/policies/legal/v1.0.1/privacy.en.md");
  assert.match(policy, /support data: your messages, call notes and anything you attach/);
  assert.match(policy, /demo and contact requests: up to 24 months after our last contact/);
  // CTO ruling 6: the period is a setting written in each tfvars (no default, no number in the job), the
  // policy ceiling held once, by the root's validation
  const setting = block(rootVars, 'variable "chatwoot_retention_days"');
  assert.doesNotMatch(setting, /default\s*=/);
  assert.match(setting, /var\.chatwoot_retention_days <= 730/);
  assert.match(
    read("infra/figentra-ops/envs/production.tfvars"),
    /^chatwoot_retention_days\s*=\s*730$/m,
  );
  assert.doesNotMatch(block(cvars, 'variable "retention_days"'), /730/);
  assert.match(rootMain, /retention_days\s*=\s*var\.chatwoot_retention_days/);
  const script = read("infra/figentra-ops/chatwoot/main.tf").match(
    /<<-RUBY\n([\s\S]*?)\n\s*RUBY/,
  )?.[1];
  assert.ok(script, "retention script");
  assert.match(script, /Conversation\.where\("COALESCE\(conversations\.last_activity_at/);
  assert.match(script, /Contact\.where\("COALESCE\(contacts\.last_activity_at/);
  assert.match(script, /destroy!/);
  assert.match(script, /raise "RETENTION_DAYS must be at least 30" unless days >= 30/);
  assert.doesNotMatch(script, /730/);
  assert.match(job, /RETENTION_DAYS\s*=\s*tostring\(var\.retention_days\)/);
  assert.match(job, /"--quitquitquit"/);
  assert.match(job, /"--auto-iam-authn"/);
  assert.match(scheduler, /schedule\s*=\s*"30 3 \* \* \*"/);
  assert.match(scheduler, /jobs\/\$\{google_cloud_run_v2_job\.retention\[0\]\.name\}:run/);
  assert.match(scheduler, /service_account_email\s*=\s*var\.service_account_email/);
  const runner = block(main, 'resource "google_cloud_run_v2_job_iam_member" "retention_runner"');
  assert.match(runner, /role\s*=\s*"roles\/run\.invoker"/);
  assert.match(runner, /name\s*=\s*google_cloud_run_v2_job\.retention\[0\]\.name/);
});

test("support.chat.provider stays none: the platform default is unchanged", () => {
  const settings = read(
    "services/platform/support/src/modules/support_chat/support_chat.settings.ts",
  );
  const entry = settings.slice(settings.indexOf('"support.chat.provider"'));
  assert.match(entry.slice(0, 600), /default:\s*"none"/);
  assert.doesNotMatch(main, /support\.chat\.provider/);
});

test("the owner's bootstrap makes the chatwoot runtime account and its repository; the deploy identity may act as it", () => {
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
  const sa = "figentra-chatwoot@figentra-ops.iam.gserviceaccount.com";
  assert.ok(c.some((l) => l.includes("service-accounts create figentra-chatwoot ")));
  assert.ok(c.some((l) => l.includes("artifacts repositories create figentra-chatwoot ")));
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
  // its Cloud Run resources (web service, worker pool, retention job) are reached by the deploy
  // identity's run.admin on the ops project itself, unconditioned: Cloud Run takes no resource-name
  // condition, so the project is the boundary (CTO ruling 27 Nov)
  const run = c.find((l) =>
    l.includes("tf-ops-deploy@figentra-ops.iam.gserviceaccount.com --role=roles/run.admin "),
  );
  assert.match(run, /^\+ gcloud projects add-iam-policy-binding figentra-ops /);
  assert.match(run, /--condition=None --quiet$/);
  for (const m of read("infra/figentra-ops/chatwoot/main.tf").matchAll(
    /^\s*name\s*=\s*"(figentra-chatwoot[^"]*)"/gm,
  ))
    assert.ok(m[1].startsWith("figentra-chatwoot"), m[1]);
  // its secrets fall inside the secret-names condition (never a value)
  const sec = c.find((l) =>
    l.includes("--role=projects/figentra-ops/roles/figentraOpsSecretNames "),
  );
  assert.match(sec, /secrets\/chatwoot-/);
});

test("CI plans, applies and drift-checks the root holding chatwoot; production only behind its approval", () => {
  const wf = parse(read(".github/workflows/infra-gcp.yml"));
  for (const id of ["plan", "drift"])
    assert.ok(wf.jobs[id].strategy.matrix.root.includes("figentra-ops"), id);
  // production only (owner decision 27 Nov): no staging ops apply job
  assert.equal(wf.jobs["apply-ops-staging"], undefined);
  assert.equal(wf.jobs["apply-ops-production"].environment, "production");
  assert.deepEqual([].concat(wf.jobs["apply-ops-production"].needs), ["approve-ops-production"]);
});
