#!/usr/bin/env node
/* ACA-2121 / ACA-2119 / ACA-2122: the shared rules of the ops Terraform root (infra/gcp-ops), read from the
   files (CTO rulings 1-2 and the project-boundary ruling, 27 Nov): each environment in the ops tools' own
   project in Doha (academorix-ops-staging, academorix-ops), one module per app, one shared private Cloud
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

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const root = join(repo, "infra/gcp-ops");
const read = (p) => readFileSync(join(root, p), "utf8");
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
const all = tfFiles().map((f) => [f, stripComments(read(f))]);
const vars = read("variables.tf");

test("each environment has the ops tools' own project in me-central1: academorix-ops-staging / academorix-ops", () => {
  // CTO ruling 27 Nov: Cloud Run takes no resource-name IAM condition, so the project is the boundary
  assert.match(vars, /staging = "academorix-ops-staging", production = "academorix-ops"/);
  assert.match(vars, /condition\s*=\s*var\.region == "me-central1"/);
  const prod = read("envs/production.tfvars");
  assert.match(prod, /^project\s*=\s*"academorix-ops"$/m);
  assert.match(prod, /^region\s*=\s*"me-central1"$/m);
  const st = read("envs/staging.tfvars");
  assert.match(st, /^project\s*=\s*"academorix-ops-staging"$/m);
  assert.match(st, /^region\s*=\s*"me-central1"$/m);
  assert.equal(
    read("envs/production.gcs.tfbackend"),
    'bucket = "academorix-ops-tfstate"\nprefix = "gcp-ops"\n',
  );
  assert.equal(
    read("envs/staging.gcs.tfbackend"),
    'bucket = "academorix-ops-staging-tfstate"\nprefix = "gcp-ops"\n',
  );
  // neither app project (academorix-prod: children's data; academorix-staging: Encore and the scanner)
  for (const [f, t] of all) assert.doesNotMatch(t, /"academorix-(prod|staging)[-"]/, f);
  for (const f of readdirSync(join(root, "envs")))
    assert.doesNotMatch(stripComments(read(`envs/${f}`)), /academorix-(prod|staging)\b/, f);
});

test("one module per app, each on ../app-base, called from the root", () => {
  const main = stripComments(read("main.tf"));
  for (const app of apps) {
    assert.match(main, new RegExp(`module "${app}" \\{\\s*source\\s*=\\s*"\\./${app}"`), app);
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

test("cloudsqlsuperuser on staging only; production serves no app before the ownership step (CTO ruling 4)", () => {
  const user = block(stripComments(read("app-base/main.tf")), 'resource "google_sql_user" "this"');
  assert.match(
    user,
    /database_roles\s*=\s*var\.environment == "production" \? \[\] : \["cloudsqlsuperuser"\]/,
  );
  // no other database user or role grant anywhere in the root
  for (const [f, text] of all)
    if (f !== join("app-base", "main.tf"))
      assert.doesNotMatch(text, /database_roles|resource "google_sql_user"/, f);
  const done = block(vars, 'variable "db_ownership_done"');
  assert.match(done, /type\s*=\s*bool/);
  assert.match(done, /default\s*=\s*false/);
  assert.match(
    done,
    /var\.db_ownership_done \|\| var\.environment != "production" \|\| length\(\[for app, on in var\.serve : app if on\]\) == 0/,
  );
  // committed as not done: the owner flips it in a pull request after the SQL step and its check
  assert.match(read("envs/production.tfvars"), /^db_ownership_done\s*=\s*false$/m);
  assert.doesNotMatch(stripComments(read("envs/staging.tfvars")), /db_ownership_done/);
  // the runbook writes the SQL out for every app: ownership, no superuser, extensions, and the check
  const runbook = readFileSync(join(repo, "docs/runbooks/gcp-infra.md"), "utf8");
  const s = runbook.slice(runbook.indexOf("### 13.6"));
  for (const app of apps) {
    const u = `"academorix-${app}@academorix-ops.iam"`;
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
  // deletion protection in production only: staging lets Terraform delete it with the last app (lever 2 + 3)
  assert.match(redis, /deletion_protection\s*=\s*var\.environment == "production"/);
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

test("Redis (CTO ruling 3): AUTH off, TLS on in production with the instance's own CA, staging may stay plain", () => {
  const redis = stripComments(read("redis.tf"));
  assert.match(redis, /auth_enabled\s*=\s*false/);
  assert.match(redis, /transit_encryption_mode\s*=\s*var\.redis_transit_encryption_mode/);
  const mode = block(vars, 'variable "redis_transit_encryption_mode"');
  assert.doesNotMatch(mode, /default\s*=/);
  assert.match(
    mode,
    /contains\(\["DISABLED", "SERVER_AUTHENTICATION"\], var\.redis_transit_encryption_mode\)/,
  );
  assert.match(
    mode,
    /var\.environment != "production" \|\| var\.redis_transit_encryption_mode == "SERVER_AUTHENTICATION"/,
  );
  assert.match(
    read("envs/production.tfvars"),
    /^redis_transit_encryption_mode\s*=\s*"SERVER_AUTHENTICATION"$/m,
  );
  assert.match(read("envs/staging.tfvars"), /^redis_transit_encryption_mode\s*=\s*"DISABLED"$/m);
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
    assert.match(v.repository, /^academorix-[a-z-]+$/, k);
  }
  for (const app of apps) assert.equal(images[app].repository, `academorix-${app}`, app);
  const aws = readFileSync(join(repo, "infra/platform/src/constructs/images.ts"), "utf8");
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
  for (const f of ["production", "staging"])
    assert.match(read(`envs/${f}.tfvars`), /^serve\s*=\s*\{\}$/m, f);
  for (const name of [
    "db_tier",
    "db_high_availability",
    "redis_tier",
    "redis_transit_encryption_mode",
    "public_ingestion",
  ])
    assert.doesNotMatch(block(vars, `variable "${name}"`), /default\s*=/, name);
  const prod = read("envs/production.tfvars");
  const staging = read("envs/staging.tfvars");
  assert.match(prod, /^db_high_availability\s*=\s*true$/m);
  assert.match(prod, /^redis_tier\s*=\s*"STANDARD_HA"$/m);
  assert.match(staging, /^db_high_availability\s*=\s*false$/m);
  assert.match(staging, /^redis_tier\s*=\s*"BASIC"$/m);
});

test("the shared Cloud Run module: allUsers only through public_invoker; the proxy signs in with IAM over the private address", () => {
  const mod = stripComments(
    readFileSync(join(repo, "infra/gcp-modules/cloud-run-service/main.tf"), "utf8"),
  );
  const mvars = readFileSync(
    join(repo, "infra/gcp-modules/cloud-run-service/variables.tf"),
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
    readFileSync(join(repo, "infra/gcp-app/scan/main.tf"), "utf8"),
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
  const dir = mkdtempSync(join(tmpdir(), "gcp-ops-levers-"));
  try {
    writeFileSync(join(dir, "variables.tf"), vars);
    writeFileSync(join(dir, "levers.tf"), `locals {\n${redisNeededLine}\n}\n`);
    writeFileSync(join(dir, "env.tfvars"), read(`envs/${env}.tfvars`));
    const args = ["console", "-input=false", "-var-file=env.tfvars"];
    if (env === "production") args.push("-var=db_ownership_done=true");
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
    for (const env of ["staging", "production"])
      for (const [serve, want] of cases) {
        const r = consoleWith(env, "local.redis_needed", { serve });
        assert.equal(r.status, 0, r.out);
        assert.doesNotMatch(r.out, /Error:/, `${env} ${serve}: ${r.out}`);
        assert.match(r.out, new RegExp(`^${want}$`, "m"), `${env} ${serve}: ${r.out}`);
      }
  },
);

test("cost lever 1 (CTO 27 Nov): the Auth Proxy sidecar's size is per environment, a quarter vCPU on staging", () => {
  for (const name of ["cloud_sql_proxy_cpu", "cloud_sql_proxy_memory"])
    assert.doesNotMatch(block(vars, `variable "${name}"`), /default\s*=/, name);
  const staging = stripComments(read("envs/staging.tfvars"));
  const prod = stripComments(read("envs/production.tfvars"));
  assert.match(staging, /^cloud_sql_proxy_cpu\s*=\s*"0\.25"$/m);
  assert.match(prod, /^cloud_sql_proxy_cpu\s*=\s*"1"$/m);
  for (const t of [staging, prod]) assert.match(t, /^cloud_sql_proxy_memory\s*=\s*"256Mi"$/m);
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
      const r = consoleWith("staging", expr, {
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
      const r = consoleWith("staging", expr, {
        cloud_sql_proxy_cpu: cpu,
        cloud_sql_proxy_memory: mem,
      });
      assert.match(r.out, /Error: Invalid value for variable/, `${cpu}/${mem}: ${r.out}`);
      assert.match(r.flat, why, `${cpu}/${mem}`);
    }
    // the committed values pass
    for (const env of ["staging", "production"]) {
      const r = consoleWith(env, expr);
      assert.doesNotMatch(r.out, /Error:/, `${env}: ${r.out}`);
    }
  },
);

test("cost lever 3 (CTO 27 Nov): turning an app off deletes only its running services, never its data", () => {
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
    // staging must be able to delete the running services when serve goes off; production keeps protection
    assert.match(
      m,
      /deletion_protection\s*=\s*(local\.deletion_protection|var\.environment == "production")/,
      app,
    );
    assert.doesNotMatch(m, /deletion_protection\s*=\s*true/, app);
  }
  // staging's default is nothing serving, and the runbook carries the on / check / off steps
  assert.match(read("envs/staging.tfvars"), /^serve\s*=\s*\{\}$/m);
  const runbook = readFileSync(join(repo, "docs/runbooks/gcp-infra.md"), "utf8");
  const s = runbook.slice(runbook.indexOf("### 13.7"));
  assert.match(s, /GCP_OPS_APPLY/);
  assert.match(s, /turn it off/i);
  // Cloud SQL, the buckets and the secrets keep their deletion protection whatever serves
  assert.match(stripComments(read("database.tf")), /deletion_protection\s*=\s*true/);
  assert.match(block(base, 'resource "google_storage_bucket" "this"'), /force_destroy\s*=\s*false/);
});
