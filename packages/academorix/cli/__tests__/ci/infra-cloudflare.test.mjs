#!/usr/bin/env node
/* ACA-2952 wave f1: the rules of the Cloudflare Terraform root (infra/cloudflare), read from the files.
   Cloudflare-first (Linear document, 30 Nov 2026): every Cloudflare change is code, applied by the CTO with
   a token scoped to one job (never a token in a file), nothing personal stored on Cloudflare, keys by name
   only. Wave f1 is one Turnstile widget per environment; its host list must cover every form that shows the
   widget: the console, the landing and the Help Centre, inside Cloudflare's 10 hostnames. */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const root = join(repo, "infra/cloudflare");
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
    // A folder with its own versions.tf is another Terraform root (f5: access/), with its own token and test.
    if (statSync(p).isDirectory())
      return existsSync(join(p, "versions.tf")) ? [] : tfFiles(p, join(rel, f));
    return f.endsWith(".tf") ? [join(rel, f)] : [];
  });
const allTf = () =>
  tfFiles()
    .map((f) => stripComments(read(f)))
    .join("\n");

/**
 * The PUBLIC site keys of the two Turnstile widgets the CTO made in the dashboard (1 Dec 2026), imported into
 * Terraform per README.md. A site key ships in every page that shows the widget; the secret keys never
 * appear in this repository.
 */
const SITE_KEYS = {
  staging: "0x4AAAAAAGadA3p20OQ_2Oga",
  production: "0x4AAAAAAGadBc0t0oLsuume",
};

/** The hostnames of a tfvars list `name = [ "a", "b" ]`. */
function tfvarsList(file, name) {
  const m = stripComments(read(file)).match(new RegExp(`${name}\\s*=\\s*\\[([^\\]]*)\\]`));
  assert.ok(m, `${file} sets ${name}`);
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
}

/** Window B's home of each app a check names by its development name (apps/<name> on development). */
const APP_DIR = {
  console: "apps/academorix/console",
  web: "apps/academorix/landing",
  docs: "apps/academorix/docs",
  operator: "apps/academorix/ops",
  oversight: "apps/oversight/oversight",
  sites: "apps/sites/sites",
};
const appDir = (app) => APP_DIR[app] ?? `apps/${app}`;

/** The custom-domain / zone route hosts of one wrangler env ("" = the top level). */
function wranglerHosts(app, env) {
  const text = readFileSync(join(repo, `${appDir(app)}/wrangler.jsonc`), "utf8");
  const json = JSON.parse(
    text
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/([^:"'])\/\/.*$/gm, "$1")
      .replace(/,(\s*[}\]])/g, "$1"),
  );
  const block = env ? json.env?.[env] : json;
  return (block?.routes ?? [])
    .map((r) => (typeof r === "string" ? r : r.pattern))
    .map((p) => p.replace(/\/.*$/, ""))
    .filter((h) => !h.includes("*"));
}

/** The server's own host list for the public AI (public-turnstile-rule.ts). */
function publicAiHosts() {
  const src = readFileSync(
    join(
      repo,
      "services/academorix/assistant/src/modules/ai_consent/functions/public-turnstile-rule.ts",
    ),
    "utf8",
  );
  const m = src.match(/PUBLIC_AI_HOSTS: readonly string\[\] = \[([\s\S]*?)\];/);
  assert.ok(m, "public-turnstile-rule.ts lists PUBLIC_AI_HOSTS");
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
}

test("the Cloudflare provider is pinned and takes its token from the environment only", () => {
  const tf = allTf();
  assert.match(read("versions.tf"), /source\s*=\s*"cloudflare\/cloudflare"/);
  assert.match(read("versions.tf"), /version\s*=\s*"~> 5\.\d+"/);
  assert.match(stripComments(read("providers.tf")), /provider "cloudflare" \{\}/);
  assert.doesNotMatch(tf, /api_token|api_key|api_user_service_key/);
  assert.doesNotMatch(tf, /variable "[^"]*token[^"]*"/i);
});

test("state is the environment's private bucket, under its own prefix", () => {
  assert.match(read("versions.tf"), /backend "gcs" \{\}/);
  for (const [env, bucket] of [
    ["staging", "academorix-staging-tfstate"],
    ["production", "academorix-prod-tfstate"],
  ]) {
    const b = read(`envs/${env}.gcs.tfbackend`);
    assert.match(b, new RegExp(`bucket = "${bucket}"`));
    assert.match(b, /prefix = "cloudflare"/);
  }
});

test("wave f1 is one managed Turnstile widget, and its secret key is never an output", () => {
  const tf = allTf();
  assert.equal(tf.match(/resource "cloudflare_turnstile_widget"/g)?.length, 1);
  assert.match(read("turnstile.tf"), /mode\s*=\s*"managed"/);
  assert.doesNotMatch(stripComments(read("outputs.tf")), /\.secret\b/);
  assert.doesNotMatch(tf, /sensitive\s*=\s*false/);
  // Only wave f1's resource type so far: a later wave adds its own file and its own token row.
  const types = new Set([...tf.matchAll(/resource "([a-z0-9_]+)"/g)].map((m) => m[1]));
  assert.deepEqual([...types], ["cloudflare_turnstile_widget"]);
});

test("each environment's widget covers the console, the landing and the Help Centre, in at most 10 hosts", () => {
  const cases = {
    staging: [
      ...wranglerHosts("console", "staging"),
      ...wranglerHosts("web", "staging"),
      ...wranglerHosts("docs", "staging"),
      ...wranglerHosts("console", "staging-aws"),
      ...wranglerHosts("web", "staging-aws"),
      ...wranglerHosts("docs", "staging-aws"),
    ],
    production: [
      ...wranglerHosts("console", ""),
      ...wranglerHosts("web", ""),
      ...wranglerHosts("docs", ""),
    ],
  };
  for (const [env, routed] of Object.entries(cases)) {
    const domains = tfvarsList(`envs/${env}.tfvars`, "turnstile_domains");
    assert.ok(domains.length >= 1 && domains.length <= 10, `${env}: 1 to 10 hosts`);
    assert.equal(new Set(domains).size, domains.length, `${env}: no host twice`);
    for (const host of new Set(routed)) assert.ok(domains.includes(host), `${env} covers ${host}`);
    assert.match(read(`envs/${env}.tfvars`), new RegExp(`environment = "${env}"`));
  }
});

test("every public AI host the server accepts is on the widget of its environment", () => {
  const all = new Set([
    ...tfvarsList("envs/staging.tfvars", "turnstile_domains"),
    ...tfvarsList("envs/production.tfvars", "turnstile_domains"),
  ]);
  for (const host of publicAiHosts()) assert.ok(all.has(host), `a widget covers ${host}`);
});

test("keys are named, never valued, and the README names the f1 token's one permission", () => {
  const readme = read("README.md");
  for (const name of ["TurnstileSecretKey", "TurnstileSiteKey", "VITE_TURNSTILE_SITE_KEY"])
    assert.ok(readme.includes(name), `README names ${name}`);
  assert.match(readme, /Account > Turnstile > Edit/);
  // A Turnstile key starts 0x4AAAA…. Only the two PUBLIC site keys (the import notes) may be written here;
  // any other such value (a secret key above all) is refused.
  const publicSiteKeys = new Set(Object.values(SITE_KEYS));
  for (const f of [...tfFiles(), "README.md", "envs/staging.tfvars", "envs/production.tfvars"])
    for (const [key] of read(f).matchAll(/0x4A{4,}[0-9A-Za-z_-]{6,}/g))
      assert.ok(
        publicSiteKeys.has(key),
        `${f} holds ${key.slice(0, 8)}…, which is not a public site key`,
      );
  for (const f of [...tfFiles(), "envs/staging.tfvars", "envs/production.tfvars"])
    assert.doesNotMatch(read(f), /0x4A{4,}/, `${f} holds no key at all`);
});

test("the README imports both widgets made in the dashboard: exact commands, public site keys only", () => {
  const readme = read("README.md");
  const DOMAINS = { staging: 10, production: 8 };
  for (const [env, key] of Object.entries(SITE_KEYS)) {
    assert.equal(
      tfvarsList(`envs/${env}.tfvars`, "turnstile_domains").length,
      DOMAINS[env],
      `the ${env} widget has ${DOMAINS[env]} domains`,
    );
    assert.ok(
      readme.includes(
        `terraform init -reconfigure -backend-config=envs/${env}.gcs.tfbackend\n` +
          `terraform plan -var-file=envs/${env}.tfvars \\\n` +
          `  -var turnstile_import_site_key=${key} -out=${env}.tfplan\n`,
      ),
      `README imports the ${env} widget into the ${env} state through the import block`,
    );
    assert.match(readme, new RegExp(`\\| ${env} \\| \`${key}\` \\| ${DOMAINS[env]} `));
  }
  assert.match(readme, /secret keys stay in the\ndashboard with the owner/);
  // ACA-2981 item 6: the import is an import block, keyed by a plan-time variable (no key in a .tf file).
  const imports = stripComments(read("imports.tf"));
  assert.match(imports, /import \{/);
  assert.match(imports, /to\s*=\s*cloudflare_turnstile_widget\.academorix\n/);
  assert.match(imports, /id\s*=\s*"\$\{var\.cloudflare_account_id\}\/\$\{each\.value\}"/);
  assert.match(imports, /var\.turnstile_import_site_key == "" \? toset\(\[\]\)/);
});
