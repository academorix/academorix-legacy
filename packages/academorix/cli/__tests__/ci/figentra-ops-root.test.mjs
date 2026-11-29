#!/usr/bin/env node
/* ACA-2121 / ACA-2119 / ACA-2122: the shared rules of the ops Terraform root (infra/stacks/figentra/ops), read from the
   files (CTO rulings 1-2 and the project-boundary ruling, 27 Nov): production only (owner decision 27 Nov:
   no staging ops infra) in the ops tools' own project in Doha (figentra-ops), one module per app, one shared private Cloud
   SQL with a database and IAM user per app, one shared private Redis for Chatwoot and Twenty on separate
   indexes, one private bucket per app, Secret Manager names only (no value, no
   password anywhere), images pinned by digest from this project's Artifact Registry. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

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
    .map((l) => l.replace(/\s#\s.*$/, ""))
    .join("\n");
const tfFiles = (dir = root, rel = "") =>
  readdirSync(dir).flatMap((f) => {
    if (f.startsWith(".")) return [];
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return tfFiles(p, join(rel, f));
    return f.endsWith(".tf") ? [join(rel, f)] : [];
  });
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
const apps = ["glitchtip", "chatwoot", "twenty"];
const all = [
  ...tfFiles(),
  ...MODULE_DIRS.flatMap((m) => tfFiles(join(repo, "infra/modules/gcp", m), m)),
].map((f) => [f, stripComments(read(f))]);
const vars = read("variables.tf");

test("production only, in the ops tools' own project in me-central1: figentra-ops", () => {
  // owner decision 27 Nov: no staging ops infra; CTO ruling 27 Nov: the project is the boundary
  assert.match(
    block(vars, 'variable "environment"'),
    /condition\s*=\s*var\.environment == "production"/,
  );
  assert.match(vars, /condition\s*=\s*var\.project == "figentra-ops"/);
  assert.match(vars, /condition\s*=\s*var\.region == "me-central1"/);
  const prod = read("envs/production.tfvars");
  assert.match(prod, /^environment\s*=\s*"production"$/m);
  assert.match(prod, /^project\s*=\s*"figentra-ops"$/m);
  assert.match(prod, /^region\s*=\s*"me-central1"$/m);
  assert.deepEqual(readdirSync(join(root, "envs")).sort(), [
    "production.tfbackend",
    "production.tfvars",
  ]);
  assert.equal(
    read("envs/production.tfbackend"),
    'bucket = "figentra-ops-tfstate"\nprefix = "figentra-ops"\n',
  );
  // neither app project (academorix-prod: children's data; academorix-staging: Encore and the scanner)
  for (const [f, t] of all) assert.doesNotMatch(t, /"academorix-(prod|staging)[-"]/, f);
  for (const f of readdirSync(join(root, "envs")))
    assert.doesNotMatch(stripComments(read(`envs/${f}`)), /academorix-(prod|staging)\b/, f);
});

test("one module per app, each on ../app-base, called from the root", () => {
  const main = stripComments(read("main.tf"));
  for (const app of apps) {
    assert.match(
      main,
      new RegExp(`module "${app}" \\{\\s*source\\s*=\\s*"\\.\\./\\.\\./\\.\\./modules/gcp/${app}"`),
      app,
    );
    const m = block(stripComments(read(`${app}/main.tf`)), 'module "base"');
    assert.match(m, /source\s*=\s*"\.\.\/app-base"/, app);
    assert.match(m, new RegExp(`app\\s*=\\s*"${app}"`), app);
    assert.match(m, /sql_instance\s*=\s*var\.cloud_sql\.instance/, app);
  }
});

test("one shared Cloud SQL: private, TLS, IAM sign-in, backed up in the region, protected twice", () => {
  const db = stripComments(read("database.tf"));
  assert.equal((db.match(/resource "google_sql_database_instance"/g) ?? []).length, 1);
  for (const [f, t] of all)
    if (f !== "database.tf") assert.doesNotMatch(t, /resource "google_sql_database_instance"/, f);
  assert.match(db, /ipv4_enabled\s*=\s*false/);
  assert.match(db, /private_network\s*=\s*google_compute_network\.ops\.id/);
  assert.match(db, /ssl_mode\s*=\s*"ENCRYPTED_ONLY"/);
  assert.match(db, /name\s*=\s*"cloudsql\.iam_authentication"\s*\n\s*value\s*=\s*"on"/);
  assert.match(db, /point_in_time_recovery_enabled\s*=\s*true/);
  assert.match(db, /location\s*=\s*var\.region/);
  assert.match(db, /deletion_protection\s*=\s*true/);
  assert.match(db, /deletion_protection_enabled\s*=\s*true/);
  assert.match(db, /availability_type\s*=\s*var\.db_high_availability \? "REGIONAL" : "ZONAL"/);
  assert.doesNotMatch(db, /authorized_networks|0\.0\.0\.0\/0/);
});

test("a database and an IAM database user per app, with no password", () => {
  const base = stripComments(read("app-base/main.tf"));
  assert.match(base, /resource "google_sql_database" "this"[^}]*name\s*=\s*var\.app/s);
  const user = block(base, 'resource "google_sql_user" "this"');
  assert.match(user, /type\s*=\s*"CLOUD_IAM_SERVICE_ACCOUNT"/);
  assert.match(user, /trimsuffix|local\.db_user/);
  assert.doesNotMatch(user, /password/);
  assert.match(
    read("app-base/outputs.tf"),
    /postgres:\/\/\$\{urlencode\(google_sql_user\.this\.name\)\}@127\.0\.0\.1:5432\//,
  );
});

test("no database role for an app user (no cloudsqlsuperuser); nothing serves before the ownership step (CTO ruling 4)", () => {
  const user = block(stripComments(read("app-base/main.tf")), 'resource "google_sql_user" "this"');
  assert.match(user, /database_roles\s*=\s*\[\]/);
  for (const [f, text] of all) assert.doesNotMatch(text, /"cloudsqlsuperuser"/, f);
  // no other database user or role grant anywhere in the root
  for (const [f, text] of all)
    if (f !== join("app-base", "main.tf"))
      assert.doesNotMatch(text, /database_roles|resource "google_sql_user"/, f);
  const done = block(vars, 'variable "db_ownership_done"');
  assert.match(done, /type\s*=\s*bool/);
  assert.match(done, /default\s*=\s*false/);
  assert.match(
    done,
    /var\.db_ownership_done \|\| length\(\[for app, on in var\.serve : app if on\]\) == 0/,
  );
  // committed as not done: the owner flips it in a pull request after the SQL step and its check
  assert.match(read("envs/production.tfvars"), /^db_ownership_done\s*=\s*false$/m);
  // the runbook writes the SQL out for every app: ownership, no superuser, extensions, and the check
  const runbook = readFileSync(join(repo, "docs/runbooks/gcp-infra.md"), "utf8");
  const s = runbook.slice(runbook.indexOf("### 13.6"));
  for (const app of apps) {
    const u = `"figentra-${app}@figentra-ops.iam"`;
    assert.ok(s.includes(`ALTER DATABASE ${app} OWNER TO ${u};`), app);
    assert.ok(s.includes(`REVOKE cloudsqlsuperuser FROM ${u};`), app);
    assert.ok(s.includes(`REVOKE ALL ON DATABASE ${app} FROM PUBLIC;`), app);
    assert.ok(s.includes(`REVOKE ${u} FROM postgres;`), app);
  }
  for (const ext of [
    "pg_trgm",
    "vector",
    "pgcrypto",
    "pg_stat_statements",
    '"uuid-ossp"',
    "unaccent",
    "citext",
  ])
    assert.ok(s.includes(`CREATE EXTENSION IF NOT EXISTS ${ext};`), ext);
  assert.match(s, /must not serve/);
  assert.match(s, /db_ownership_done = true/);
});

test("one shared Redis for Chatwoot and Twenty, private only, on separate indexes; GlitchTip does not use it", () => {
  const redis = stripComments(read("redis.tf"));
  assert.match(redis, /connect_mode\s*=\s*"PRIVATE_SERVICE_ACCESS"/);
  assert.match(redis, /authorized_network\s*=\s*google_compute_network\.ops\.id/);
  assert.match(redis, /"maxmemory-policy"\s*=\s*"noeviction"/);
  // production only: deletion protection always on (lever 2 still creates it only when needed)
  assert.match(redis, /deletion_protection\s*=\s*true/);
  const main = stripComments(read("main.tf"));
  const idx = block(main, "redis_db = {");
  const chat = Number(idx.match(/chatwoot\s*=\s*(\d+)/)?.[1]);
  const twenty = Number(idx.match(/twenty\s*=\s*(\d+)/)?.[1]);
  assert.ok(chat >= 0 && twenty >= 0 && chat !== twenty, `indexes ${chat} / ${twenty}`);
  assert.doesNotMatch(idx, /glitchtip/);
  assert.doesNotMatch(block(main, 'module "glitchtip"'), /redis/);
  for (const app of ["chatwoot", "twenty"])
    assert.match(
      block(main, `module "${app}"`),
      new RegExp(`local\\.redis_url\\["${app}"\\]`),
      app,
    );
  assert.match(main, /for app, db in local\.redis_db :/);
});

test("Redis (CTO ruling 3): AUTH off, TLS on with the instance's own CA", () => {
  const redis = stripComments(read("redis.tf"));
  assert.match(redis, /auth_enabled\s*=\s*false/);
  assert.match(redis, /transit_encryption_mode\s*=\s*var\.redis_transit_encryption_mode/);
  const mode = block(vars, 'variable "redis_transit_encryption_mode"');
  assert.doesNotMatch(mode, /default\s*=/);
  assert.match(
    mode,
    /condition\s*=\s*var\.redis_transit_encryption_mode == "SERVER_AUTHENTICATION"/,
  );
  assert.match(
    read("envs/production.tfvars"),
    /^redis_transit_encryption_mode\s*=\s*"SERVER_AUTHENTICATION"$/m,
  );
  const main = stripComments(read("main.tf"));
  assert.match(main, /redis_scheme\s*=\s*local\.redis_tls \? "rediss" : "redis"/);
  assert.match(main, /local\.redis\.server_ca_certs/);
  assert.match(main, /\$\{local\.redis_scheme\}:\/\//);
  assert.doesNotMatch(main, /"redis:\/\/\$\{/);
  for (const app of ["chatwoot", "twenty"]) {
    assert.match(block(main, `module "${app}"`), /redis_ca_pem\s*=\s*local\.redis_ca_pem/, app);
    const v = block(read(`${app}/variables.tf`), 'variable "redis_ca_pem"');
    assert.match(v, /default\s*=\s*""/, app);
    assert.match(
      v,
      /\(var\.redis_ca_pem == ""\) == startswith\(var\.redis_url, "redis:\/\/"\)/,
      app,
    );
  }
  // the CA travels as a plain value, never as a secret, and no AUTH string exists anywhere
  for (const [f, text] of all) assert.doesNotMatch(text, /auth_string|REDIS_PASSWORD/, f);
});

test("one private bucket per app, in the data region", () => {
  const base = stripComments(read("app-base/main.tf"));
  const bucket = block(base, 'resource "google_storage_bucket" "this"');
  assert.match(bucket, /name\s*=\s*"\$\{var\.project\}-\$\{var\.app\}-\$\{var\.bucket_suffix\}"/);
  assert.match(bucket, /public_access_prevention\s*=\s*"enforced"/);
  assert.match(bucket, /uniform_bucket_level_access\s*=\s*true/);
  assert.match(bucket, /location\s*=\s*var\.region/);
  assert.match(bucket, /force_destroy\s*=\s*false/);
  for (const [f, t] of all)
    if (f !== "app-base/main.tf") assert.doesNotMatch(t, /resource "google_storage_bucket"/, f);
});

test("Secret Manager holds names only: no version, no value, no generated password; replicas in the region", () => {
  for (const [f, t] of all) {
    assert.doesNotMatch(
      t,
      /google_secret_manager_secret_version|secret_data|random_password|password_wo/,
      f,
    );
    assert.doesNotMatch(t, /automatic\s*=\s*true/, f);
  }
  assert.doesNotMatch(read("versions.tf"), /hashicorp\/random/);
  const secrets = all.flatMap(([f, t]) =>
    [...t.matchAll(/resource "google_secret_manager_secret" "[^"]+" \{/g)].map((m) => [
      f,
      block(t, m[0]),
    ]),
  );
  assert.ok(secrets.length >= 2);
  for (const [f, s] of secrets) {
    assert.match(s, /user_managed/, f);
    assert.match(s, /location\s*=\s*var\.region/, f);
  }
  const names = {
    glitchtip: ["glitchtip-secret-key"],
    chatwoot: [
      "chatwoot-secret-key-base",
      "chatwoot-hmac-token",
      "chatwoot-ar-encryption-primary-key",
      "chatwoot-ar-encryption-deterministic-key",
      "chatwoot-ar-encryption-key-derivation-salt",
    ],
    twenty: ["twenty-app-secret", "twenty-encryption-key"],
  };
  for (const app of apps) {
    const m = block(stripComments(read(`${app}/main.tf`)), 'module "base"');
    assert.deepEqual(JSON.parse(m.match(/secret_ids\s*=\s*(\[[^\]]*\])/)[1]), names[app], app);
  }
  assert.match(stripComments(read("main.tf")), /secret_id\s*=\s*"ops-resend-smtp-key"/);
});

test("images: pinned by digest, mirrored into this project's registry, the same bytes as the AWS stack", () => {
  const { images } = JSON.parse(read("images.json"));
  assert.deepEqual(Object.keys(images).sort(), [
    "chatwoot",
    "cloud-sql-proxy",
    "glitchtip",
    "twenty",
  ]);
  for (const [k, v] of Object.entries(images)) {
    assert.match(v.digest, /^sha256:[0-9a-f]{64}$/, k);
    assert.match(v.tag, /^[\w.-]+$/, k);
    assert.match(v.repository, /^figentra-[a-z-]+$/, k);
  }
  for (const app of apps) assert.equal(images[app].repository, `figentra-${app}`, app);
  const aws = readFileSync(
    join(repo, "infra/stacks/academorix/platform/src/constructs/images.ts"),
    "utf8",
  );
  for (const app of apps) {
    const pin = aws.match(new RegExp(`${app}:\\s*"([^"]+)"`))?.[1];
    const [repoTag, digest] = pin.split("@");
    assert.equal(
      `${images[app].source.replace(/^docker\.io\//, "")}:${images[app].tag}`,
      repoTag,
      app,
    );
    assert.equal(images[app].digest, digest, app);
  }
  const main = stripComments(read("main.tf"));
  assert.match(main, /jsondecode\(file\("\$\{path\.module\}\/images\.json"\)\)\.images/);
  assert.match(
    main,
    /"\$\{var\.region\}-docker\.pkg\.dev\/\$\{var\.project\}\/\$\{v\.repository\}\/\$\{v\.name\}:\$\{v\.tag\}@\$\{v\.digest\}"/,
  );
  for (const [f, t] of all) assert.doesNotMatch(t, /docker\.io|gcr\.io|ghcr\.io/, f);
});

test("nothing serves by accident: serve defaults to none and the committed tfvars name no app", () => {
  const serve = block(vars, 'variable "serve"');
  assert.match(serve, /default\s*=\s*\{\}/);
  assert.match(read("envs/production.tfvars"), /^serve\s*=\s*\{\}$/m);
  for (const name of [
    "db_tier",
    "db_high_availability",
    "redis_tier",
    "redis_transit_encryption_mode",
    "public_ingestion",
  ])
    assert.doesNotMatch(block(vars, `variable "${name}"`), /default\s*=/, name);
  const prod = read("envs/production.tfvars");
  assert.match(prod, /^db_high_availability\s*=\s*true$/m);
  assert.match(prod, /^redis_tier\s*=\s*"STANDARD_HA"$/m);
});

test("the shared Cloud Run module: allUsers only through public_invoker; the proxy signs in with IAM over the private address", () => {
  const mod = stripComments(
    readFileSync(join(repo, "infra/modules/gcp/cloud-run-service/main.tf"), "utf8"),
  );
  const mvars = readFileSync(
    join(repo, "infra/modules/gcp/cloud-run-service/variables.tf"),
    "utf8",
  );
  assert.equal((mod.match(/allUsers/g) ?? []).length, 1);
  assert.match(mod, /var\.public_invoker \? \["allUsers"\] : \[\]/);
  assert.match(block(mvars, 'variable "public_invoker"'), /default\s*=\s*false/);
  assert.match(
    block(mvars, 'variable "invoker_members"'),
    /!contains\(\["allUsers", "allAuthenticatedUsers"\], m\)/,
  );
  assert.match(mod, /invoker_iam_disabled\s*=\s*false/);
  assert.match(mod, /"--private-ip"/);
  assert.match(mod, /"--auto-iam-authn"/);
  assert.match(
    mod,
    /moved \{\s*from\s*=\s*google_cloud_run_v2_service_iam_binding\.invoker\s*to\s*=\s*google_cloud_run_v2_service_iam_binding\.invoker\[0\]/,
  );
  // the scanner (gcp-app) still never sets the public switch
  assert.doesNotMatch(
    readFileSync(join(repo, "infra/modules/gcp/upload-scan/main.tf"), "utf8"),
    /public_invoker/,
  );
});

// Evaluates a few root expressions without a cloud: a scratch copy of variables.tf, the committed tfvars and
// the exact `redis_needed` line from main.tf, then `terraform console -input=false` with -var. Skipped where
// terraform is not installed. `terraform console` reports a failed validation as an error but still exits
// 0, so the answer is read from its output. (The resources themselves need a plan, which agents never run:
// that redis.tf's count follows redis_needed is checked from the file.)
const terraform = spawnSync("terraform", ["version"], { encoding: "utf8" }).status === 0;
const main = stripComments(read("main.tf"));
const redisNeededLine = main.match(/^\s*redis_needed\s*=.*$/m)?.[0] ?? "";
const consoleWith = (env, expr, cli = {}) => {
  const dir = mkdtempSync(join(tmpdir(), "figentra-ops-levers-"));
  try {
    writeFileSync(join(dir, "variables.tf"), vars);
    writeFileSync(join(dir, "levers.tf"), `locals {\n${redisNeededLine}\n}\n`);
    writeFileSync(join(dir, "env.tfvars"), read(`envs/${env}.tfvars`));
    const args = ["console", "-input=false", "-var-file=env.tfvars"];
    args.push("-var=db_ownership_done=true");
    for (const [k, v] of Object.entries(cli)) args.push(`-var=${k}=${v}`);
    const r = spawnSync("terraform", [`-chdir=${dir}`, ...args], {
      encoding: "utf8",
      input: `${expr}\n`,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, TF_IN_AUTOMATION: "1" },
    });
    // oxlint-disable-next-line no-control-regex -- strips terraform's ANSI colours
    const out = `${r.stdout}${r.stderr}`.replace(/\u001b\[[0-9;]*m/g, "");
    return { status: r.status, out, flat: out.replace(/[\s│]+/g, " ") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test("cost lever 2 (CTO 27 Nov): Redis only while Chatwoot or Twenty serves, never for GlitchTip alone", () => {
  assert.equal(
    redisNeededLine.trim(),
    'redis_needed = lookup(var.serve, "chatwoot", false) || lookup(var.serve, "twenty", false)',
  );
  const redis = stripComments(read("redis.tf"));
  const res = block(redis, 'resource "google_redis_instance" "ops"');
  assert.match(res, /^\s*count\s*=\s*local\.redis_needed \? 1 : 0$/m);
  assert.match(
    redis,
    /moved \{\s*from\s*=\s*google_redis_instance\.ops\s*to\s*=\s*google_redis_instance\.ops\[0\]\s*\}/,
  );
  // every other reference goes through local.redis (one(...)), so an absent instance is null, not an error
  assert.match(main, /redis\s*=\s*one\(google_redis_instance\.ops\[\*\]\)/);
  for (const [f, text] of all)
    assert.doesNotMatch(
      text.replace(/moved \{[^}]*\}/g, ""),
      /google_redis_instance\.ops\.(?!\*)/,
      f,
    );
  assert.match(
    stripComments(read("outputs.tf")),
    /value\s*=\s*one\(google_redis_instance\.ops\[\*\]\.host\)/,
  );
  assert.match(main, /local\.redis == null \? null :/);
  assert.match(main, /local\.redis_tls && local\.redis != null \?/);
  // an app that uses Redis refuses to serve without it; with no URL the CA must be empty too
  for (const app of ["chatwoot", "twenty"]) {
    const v = block(read(`${app}/variables.tf`), 'variable "redis_url"');
    assert.match(v, /condition\s*=\s*!var\.serve \|\| var\.redis_url != null/, app);
    assert.doesNotMatch(v, /default\s*=/, app);
    assert.match(
      block(read(`${app}/variables.tf`), 'variable "redis_ca_pem"'),
      /var\.redis_url == null \? var\.redis_ca_pem == "" :/,
      app,
    );
  }
});

test(
  "cost lever 2, evaluated: serve = {} and GlitchTip alone make no Redis; Chatwoot or Twenty make it",
  { skip: !terraform && "terraform not installed" },
  () => {
    const cases = [
      ["{}", "false"],
      ["{glitchtip=true}", "false"],
      ["{chatwoot=false,twenty=false}", "false"],
      ["{glitchtip=true,chatwoot=false}", "false"],
      ["{chatwoot=true}", "true"],
      ["{twenty=true}", "true"],
      ["{glitchtip=true,chatwoot=true,twenty=true}", "true"],
    ];
    for (const env of ["production"])
      for (const [serve, want] of cases) {
        const r = consoleWith(env, "local.redis_needed", { serve });
        assert.equal(r.status, 0, r.out);
        assert.doesNotMatch(r.out, /Error:/, `${env} ${serve}: ${r.out}`);
        assert.match(r.out, new RegExp(`^${want}$`, "m"), `${env} ${serve}: ${r.out}`);
      }
  },
);

test("cost lever 1: the Auth Proxy sidecar's size is in the tfvars, 1 vCPU in production", () => {
  for (const name of ["cloud_sql_proxy_cpu", "cloud_sql_proxy_memory"])
    assert.doesNotMatch(block(vars, `variable "${name}"`), /default\s*=/, name);
  const prod = stripComments(read("envs/production.tfvars"));
  assert.match(prod, /^cloud_sql_proxy_cpu\s*=\s*"1"$/m);
  assert.match(prod, /^cloud_sql_proxy_memory\s*=\s*"256Mi"$/m);
  assert.match(main, /proxy_cpu\s*=\s*var\.cloud_sql_proxy_cpu/);
  assert.match(main, /proxy_memory\s*=\s*var\.cloud_sql_proxy_memory/);
  // every sidecar of every app takes the root's size: services, worker pools and Chatwoot's job
  for (const app of apps) {
    const m = stripComments(read(`${app}/main.tf`));
    assert.match(m, /cpu\s*=\s*var\.cloud_sql\.proxy_cpu/, app);
    assert.match(m, /memory\s*=\s*var\.cloud_sql\.proxy_memory/, app);
    const v = block(read(`${app}/variables.tf`), 'variable "cloud_sql"');
    assert.match(v, /proxy_cpu\s*=\s*string/, app);
    assert.match(v, /proxy_memory\s*=\s*string/, app);
  }
  const job = block(
    stripComments(read("chatwoot/main.tf")),
    'resource "google_cloud_run_v2_job" "retention"',
  );
  const proxy = job.slice(job.indexOf('name  = "cloud-sql-proxy"'));
  assert.match(proxy, /cpu\s*=\s*var\.cloud_sql\.proxy_cpu/);
  assert.doesNotMatch(proxy, /cpu\s*=\s*"1"/);
});

test(
  "cost lever 1, evaluated: Cloud Run's CPU and memory pairing for the sidecar is enforced",
  { skip: !terraform && "terraform not installed" },
  () => {
    const expr = "var.cloud_sql_proxy_cpu";
    for (const [cpu, mem] of [
      ["0.25", "256Mi"],
      ["0.25", "512Mi"],
      ["0.5", "1024Mi"],
      ["1", "256Mi"],
    ]) {
      const r = consoleWith("production", expr, {
        cloud_sql_proxy_cpu: cpu,
        cloud_sql_proxy_memory: mem,
      });
      assert.doesNotMatch(r.out, /Error:/, `${cpu}/${mem}: ${r.out}`);
    }
    for (const [cpu, mem, why] of [
      ["0.25", "1024Mi", /above Cloud Run's limit/],
      ["0.5", "2048Mi", /above Cloud Run's limit/],
      ["0.05", "256Mi", /Cloud Run's CPU limits/],
      ["1.5", "256Mi", /Cloud Run's CPU limits/],
      ["0.25", "0.25Gi", /whole number of Mi/],
    ]) {
      const r = consoleWith("production", expr, {
        cloud_sql_proxy_cpu: cpu,
        cloud_sql_proxy_memory: mem,
      });
      assert.match(r.out, /Error: Invalid value for variable/, `${cpu}/${mem}: ${r.out}`);
      assert.match(r.flat, why, `${cpu}/${mem}`);
    }
    // the committed values pass
    for (const env of ["production"]) {
      const r = consoleWith(env, expr);
      assert.doesNotMatch(r.out, /Error:/, `${env}: ${r.out}`);
    }
  },
);

test("turning an app off touches only its running services, never its data; production keeps deletion protection", () => {
  // the data layer (database, IAM user, bucket, secrets) is the app-base module, created whatever serves
  const base = stripComments(read("app-base/main.tf"));
  assert.doesNotMatch(base, /serve/);
  assert.doesNotMatch(base, /^\s*(count|for_each)\s*=.*serve/m);
  for (const app of apps) {
    const m = stripComments(read(`${app}/main.tf`));
    const b = block(m, 'module "base"');
    assert.doesNotMatch(b, /^\s*(count|for_each)\s*=|var\.serve/m, app);
    // everything else that runs exists only with serve
    for (const r of m.matchAll(/^(module|resource) "([^"]+)"(?: "([^"]+)")? \{/gm)) {
      if (r[2] === "base") continue;
      assert.match(block(m, r[0]), /count\s*=\s*var\.serve \? 1 : 0/, `${app}: ${r[0]}`);
    }
    // production only (owner decision 27 Nov): the running services keep deletion protection
    assert.match(m, /deletion_protection\s*=\s*(local\.deletion_protection|true)/, app);
    assert.doesNotMatch(m, /deletion_protection\s*=\s*var\.environment/, app);
  }
  for (const app of ["chatwoot", "twenty"])
    assert.match(stripComments(read(`${app}/main.tf`)), /^\s*deletion_protection = true$/m, app);
  // Cloud SQL, the buckets and the secrets keep their deletion protection whatever serves
  assert.match(stripComments(read("database.tf")), /deletion_protection\s*=\s*true/);
  assert.match(block(base, 'resource "google_storage_bucket" "this"'), /force_destroy\s*=\s*false/);
});

// --- the load-balancer path (CTO, 27 Nov): lb.tf ---------------------------------------------------------

// Cloudflare's published ranges, https://www.cloudflare.com/ips-v4 and https://www.cloudflare.com/ips-v6, read
// 27 Nov 2026. The tfvars copy them by hand (never fetched at plan time); a change there changes this list too.
const CLOUDFLARE = [
  "173.245.48.0/20",
  "103.21.244.0/22",
  "103.22.200.0/22",
  "103.31.4.0/22",
  "141.101.64.0/18",
  "108.162.192.0/18",
  "190.93.240.0/20",
  "188.114.96.0/20",
  "197.234.240.0/22",
  "198.41.128.0/17",
  "162.158.0.0/15",
  "104.16.0.0/13",
  "104.24.0.0/14",
  "172.64.0.0/13",
  "131.0.72.0/22",
  "2400:cb00::/32",
  "2606:4700::/32",
  "2803:f800::/32",
  "2405:b500::/32",
  "2405:8100::/32",
  "2a06:98c0::/29",
  "2c0f:f248::/32",
];
const lb = stripComments(read("lb.tf"));

test("LB only: every ops service takes the root's run_ingress, INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER; *.run.app closed", () => {
  for (const [f, text] of all) assert.doesNotMatch(text, /"INGRESS_TRAFFIC_ALL"\s*$/m, f);
  const ingress = block(vars, 'variable "run_ingress"');
  assert.match(ingress, /default\s*=\s*"INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER"/);
  const rootMain = stripComments(read("main.tf"));
  for (const app of apps) {
    assert.match(block(rootMain, `module "${app}"`), /ingress\s*=\s*var\.run_ingress/, app);
    assert.match(stripComments(read(`${app}/main.tf`)), /^\s*ingress\s*=\s*var\.ingress$/m, app);
    assert.match(read(`${app}/variables.tf`), /variable "ingress"/, app);
  }
  // the committed tfvars never open it
  assert.doesNotMatch(
    stripComments(read("envs/production.tfvars")),
    /run_ingress|load_balancer_enabled/,
  );
});

test("validation refuses any serving or public app without LB-only ingress, the load balancer or the Cloudflare list", () => {
  const anyOn =
    /length\(\[for app, on in var\.serve : app if on\]\) == 0 && !var\.public_ingestion && var\.chatwoot_public_access != true && var\.twenty_public_access != true/;
  const ingress = block(vars, 'variable "run_ingress"');
  assert.match(ingress, /var\.run_ingress == "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER" \|\| \(/);
  assert.match(ingress, anyOn);
  const on = block(vars, 'variable "load_balancer_enabled"');
  assert.match(on, /default\s*=\s*true/);
  assert.match(on, /var\.load_balancer_enabled \|\| \(/);
  assert.match(on, anyOn);
  const cf = block(vars, 'variable "cloudflare_ip_ranges"');
  assert.doesNotMatch(cf, /default\s*=/);
  assert.match(cf, /length\(var\.cloudflare_ip_ranges\) > 0 \|\| \(/);
  assert.match(cf, anyOn);
  assert.match(cf, /can\(cidrhost\(r, 0\)\) && r != "0\.0\.0\.0\/0" && r != "::\/0"/);
  assert.match(cf, /https:\/\/www\.cloudflare\.com\/ips\//);
  // and the plan's own resources are checked per serving app (lb_guard)
  const guard = block(lb, 'resource "terraform_data" "lb_guard"');
  assert.match(guard, /for_each\s*=\s*local\.serving/);
  for (const need of [
    /var\.run_ingress == "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER"/,
    /contains\(keys\(google_compute_region_network_endpoint_group\.app\), each\.key\)/,
    /contains\(keys\(google_compute_backend_service\.app\), each\.key\)/,
    /length\(google_compute_security_policy\.cloudflare_only\) == 1/,
    /length\(google_compute_target_https_proxy\.ops\) == 1/,
    /contains\(keys\(google_certificate_manager_certificate\.host\), each\.key\)/,
  ])
    assert.match(guard, need);
});

test("Cloud Armor admits Cloudflare's published ranges only (from the tfvars, 10 per rule) and denies the rest", () => {
  const tfvars = stripComments(read("envs/production.tfvars"));
  const list = JSON.parse(
    tfvars.match(/^cloudflare_ip_ranges\s*=\s*(\[[\s\S]*?\])/m)[1].replace(/,\s*\]/, "]"),
  );
  assert.deepEqual(list, CLOUDFLARE);
  assert.match(read("envs/production.tfvars"), /https:\/\/www\.cloudflare\.com\/ips-v4/);
  assert.match(read("envs/production.tfvars"), /https:\/\/www\.cloudflare\.com\/ips-v6/);
  // never fetched at plan time: no http data source anywhere in the root
  for (const [f, text] of all) assert.doesNotMatch(text, /data "http"|hashicorp\/http/, f);
  const armor = block(lb, 'resource "google_compute_security_policy" "cloudflare_only"');
  assert.match(lb, /cf_chunks\s*=\s*chunklist\(var\.cloudflare_ip_ranges, 10\)/);
  assert.match(armor, /for_each\s*=\s*local\.cf_chunks/);
  assert.match(armor, /action\s*=\s*"allow"/);
  assert.match(armor, /src_ip_ranges\s*=\s*rule\.value/);
  assert.match(armor, /action\s*=\s*"deny\(403\)"\s*priority\s*=\s*2147483647/);
  assert.match(armor, /src_ip_ranges\s*=\s*\["\*"\]/);
  assert.equal((lb.match(/action\s*=\s*"allow"/g) ?? []).length, 1, "one allow rule template");
});

test("external HTTPS load balancer: serverless NEG and Cloud Armor per serving app, a managed certificate per host", () => {
  const neg = block(lb, 'resource "google_compute_region_network_endpoint_group" "app"');
  assert.match(neg, /for_each\s*=\s*local\.lb_apps/);
  assert.match(neg, /network_endpoint_type\s*=\s*"SERVERLESS"/);
  assert.match(neg, /cloud_run \{\s*service\s*=\s*local\.lb_services\[each\.key\]/);
  const be = block(lb, 'resource "google_compute_backend_service" "app"');
  assert.match(be, /load_balancing_scheme\s*=\s*"EXTERNAL_MANAGED"/);
  assert.match(
    be,
    /security_policy\s*=\s*google_compute_security_policy\.cloudflare_only\[0\]\.id/,
  );
  assert.match(
    be,
    /group\s*=\s*google_compute_region_network_endpoint_group\.app\[each\.key\]\.id/,
  );
  // the NEG names match the services the modules make
  for (const app of apps) {
    assert.match(lb, new RegExp(`${app}\\s*=\\s*"figentra-${app}"`), app);
    assert.match(
      stripComments(read(`${app}/main.tf`)),
      new RegExp(`name\\s*=\\s*"figentra-${app}"`),
      app,
    );
  }
  const cert = block(lb, 'resource "google_certificate_manager_certificate" "host"');
  assert.match(cert, /managed \{\s*domains\s*=\s*\[each\.value\]/);
  assert.match(
    cert,
    /dns_authorizations\s*=\s*\[google_certificate_manager_dns_authorization\.host\[each\.key\]\.id\]/,
  );
  const proxy = block(lb, 'resource "google_compute_target_https_proxy" "ops"');
  assert.match(
    proxy,
    /certificate_map\s*=\s*"\/\/certificatemanager\.googleapis\.com\/\$\{google_certificate_manager_certificate_map\.ops\[0\]\.id\}"/,
  );
  assert.match(proxy, /ssl_policy\s*=\s*google_compute_ssl_policy\.ops\[0\]\.id/);
  assert.match(
    block(lb, 'resource "google_compute_ssl_policy" "ops"'),
    /min_tls_version\s*=\s*"TLS_1_2"/,
  );
  const fr = block(lb, 'resource "google_compute_global_forwarding_rule" "https"');
  assert.match(fr, /port_range\s*=\s*"443"/);
  assert.match(fr, /load_balancing_scheme\s*=\s*"EXTERNAL_MANAGED"/);
  const um = block(lb, 'resource "google_compute_url_map" "ops"');
  assert.match(um, /default_url_redirect \{\s*host_redirect\s*=\s*"figentra\.com"/);
  assert.doesNotMatch(um, /^ {2}default_service\s*=/m, "an unknown Host never reaches an app");
  // hosts on figentra.com
  const prod = read("envs/production.tfvars");
  assert.match(prod, /^glitchtip_public_url\s*=\s*"https:\/\/errors\.figentra\.com"$/m);
  assert.match(prod, /^chatwoot_public_url\s*=\s*"https:\/\/desk\.figentra\.com"$/m);
  assert.match(prod, /^twenty_public_url\s*=\s*"https:\/\/crm\.figentra\.com"$/m);
  const out = stripComments(read("outputs.tf"));
  assert.match(out, /output "load_balancer_ip"/);
  assert.match(out, /output "certificate_dns_records"/);
});

test("terraform test covers the LB path with a mocked provider: the refusals and the happy path", () => {
  const t = read("tests/lb.tftest.hcl");
  assert.match(t, /mock_provider "google" \{\}/);
  assert.doesNotMatch(t, /command\s*=\s*apply/, "plan only");
  for (const v of ["run_ingress", "load_balancer_enabled", "cloudflare_ip_ranges"])
    assert.match(t, new RegExp(`expect_failures = \\[var\\.${v}\\]`), v);
  assert.match(t, /run "a_serving_app_is_reached_only_through_the_load_balancer_and_cloud_armor"/);
});
