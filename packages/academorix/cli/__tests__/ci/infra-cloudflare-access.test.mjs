#!/usr/bin/env node
/* ACA-2952 wave f5: Cloudflare Access on every internal tool, as code (infra/cloudflare/access, its own Terraform
   root). Pins, read from the files: every application ships OFF (HIGH: access; nothing is made until the CTO
   switches one), the Ops production application stays off until the production approval, one token per job
   (provider token from the environment only), Academorix applications can only be applied to the Academorix
   account, every internal host the repository serves is covered by an application (Ops on every environment,
   the console's Dev tools routes, the internal sites, anything on academorix.online) while the machine hosts the
   apps and monitors call stay reachable, an adopted application keeps the AUD tag the code trusts, deletion is
   refused, no email address is in a file, the Figentra ops applications are exactly the runbook's bodies, and
   the offline plan makes no network call. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  SCOPES,
  checkScope,
  coveringApp,
  hostCovers,
  loadInventory,
  loadScope,
  notBehindAccess,
  pathCovers,
  run,
} from "../../../../../infra/cloudflare/access/access.mjs";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const read = (p) => readFileSync(join(repo, p), "utf8");
const rootDir = "infra/cloudflare/access";
const stripComments = (t) =>
  t
    .split("\n")
    .filter((l) => !/^\s*#/.test(l))
    .map((l) => l.replace(/\s#\s.*$/, ""))
    .join("\n");
const tf = () =>
  readdirSync(join(repo, rootDir))
    .filter((f) => f.endsWith(".tf"))
    .map((f) => stripComments(read(join(rootDir, f))))
    .join("\n");
const scopes = Object.fromEntries(SCOPES.map((s) => [s, loadScope(s)]));

/** A wrangler.jsonc as JSON (comments and trailing commas removed). */
function wrangler(path) {
  return JSON.parse(
    read(path)
      .replace(/^\s*\/\/.*$/gm, "")
      .replace(/([^:"'])\/\/.*$/gm, "$1")
      .replace(/,(\s*[}\]])/g, "$1"),
  );
}
/** Every route host of every env of a wrangler file: [{ env, host }] ("*" kept). */
function routeHosts(path) {
  const w = wrangler(path);
  const blocks = [["", w], ...Object.entries(w.env ?? {})];
  return blocks.flatMap(([env, b]) =>
    (b.routes ?? []).map((r) => ({
      env,
      host: (typeof r === "string" ? r : r.pattern).replace(/\/.*$/, ""),
    })),
  );
}
const allWranglers = () =>
  [
    "apps/academorix/console/wrangler.jsonc",
    "apps/academorix/docs/wrangler.jsonc",
    "apps/academorix/landing/wrangler.jsonc",
    "apps/academorix/ops/wrangler.jsonc",
    "apps/sites/sites/wrangler.jsonc",
    "workers/platform/edge/wrangler.jsonc",
    "packages/integrations/shopify/academorix-app/wrangler.jsonc",
  ].flatMap(routeHosts);
/** A live copy of a scope: every application switched on (adopt ids given), to check what Access would pick. */
const allOn = (cfg) => ({
  ...cfg,
  adopt_ids: {},
  access_applications: Object.fromEntries(
    Object.entries(cfg.access_applications).map(([k, a]) => [k, { ...a, mode: "on" }]),
  ),
});

test("the root pins the provider, takes its token from the environment only and keeps its own state", () => {
  const versions = read(`${rootDir}/versions.tf`);
  assert.match(versions, /source\s*=\s*"cloudflare\/cloudflare"/);
  assert.match(versions, /version\s*=\s*"~> 5\.\d+"/);
  assert.match(versions, /backend "gcs" \{\}/);
  assert.match(stripComments(read(`${rootDir}/providers.tf`)), /provider "cloudflare" \{\}/);
  assert.doesNotMatch(tf(), /api_token|api_key|api_user_service_key/);
  assert.doesNotMatch(tf(), /variable "[^"]*token[^"]*"/i);
  for (const [scope, bucket] of [
    ["academorix-staging", "academorix-staging-tfstate"],
    ["academorix-production", "academorix-prod-tfstate"],
    ["figentra", "figentra-ops-tfstate"],
  ]) {
    const b = read(`${rootDir}/envs/${scope}.gcs.tfbackend`);
    assert.match(b, new RegExp(`bucket = "${bucket}"`));
    // Not the Turnstile root's prefix ("cloudflare"): two roots never share a state.
    assert.match(b, /prefix = "cloudflare-access"/);
  }
});

test("only Access applications and policies, deletion refused, adopt imports instead of making a second one", () => {
  const types = new Set([...tf().matchAll(/resource "([a-z0-9_]+)"/g)].map((m) => m[1]));
  assert.deepEqual([...types].sort(), [
    "cloudflare_zero_trust_access_application",
    "cloudflare_zero_trust_access_policy",
  ]);
  const apps = stripComments(read(`${rootDir}/applications.tf`));
  const guarded = apps.slice(
    apps.indexOf('resource "cloudflare_zero_trust_access_application" "app"'),
    apps.indexOf('resource "cloudflare_zero_trust_access_application" "temporary"'),
  );
  assert.match(guarded, /prevent_destroy = true/);
  assert.match(guarded, /self\.aud == var\.expected_audiences\[each\.key\]/);
  assert.equal(apps.match(/import \{/g)?.length, 2);
  assert.match(apps, /if a\.mode == "adopt"/);
  assert.equal(stripComments(read(`${rootDir}/policies.tf`)).match(/import \{/g)?.length, 4);
  // The admin policy requires a second factor and lasts one hour.
  assert.match(read(`${rootDir}/policies.tf`), /auth_method = \{ auth_method = "mfa" \}/);
  assert.match(
    read(`${rootDir}/variables.tf`),
    /variable "named_admin_emails"[\s\S]*?sensitive\s*=\s*true/,
  );
});

test("HIGH: every application of every scope ships off, so an apply makes nothing", () => {
  for (const [scope, cfg] of Object.entries(scopes)) {
    assert.equal(cfg.scope, scope);
    for (const [key, a] of Object.entries(cfg.access_applications))
      assert.equal(a.mode, "off", `${scope}/${key} ships off`);
    assert.deepEqual(checkScope(cfg), [], `${scope}: no rule broken`);
  }
  // Production Ops goes to adopt only through the production approval: this pin changes with it.
  assert.equal(scopes["academorix-production"].access_applications.ops.mode, "off");
});

test("the Academorix scopes can only be applied to the Academorix account of the Workers", () => {
  const account = wrangler("apps/academorix/console/wrangler.jsonc").env.staging.account_id;
  assert.match(account, /^[0-9a-f]{32}$/);
  assert.equal(scopes["academorix-staging"].account_id_guard, account);
  assert.equal(scopes["academorix-production"].account_id_guard, account);
  assert.equal(scopes.figentra.account_id_guard, undefined);
  assert.match(
    read(`${rootDir}/variables.tf`),
    /var\.cloudflare_account_id == var\.account_id_guard/,
  );
});

test("every Ops host, on every environment, is covered by an Ops application of its scope", () => {
  const ops = routeHosts("apps/academorix/ops/wrangler.jsonc");
  assert.ok(ops.length >= 3);
  for (const { env, host } of ops) {
    const scope = env === "" ? "academorix-production" : "academorix-staging";
    const hit = coveringApp(allOn(scopes[scope]), host, "/");
    assert.ok(hit, `${host} (${env || "production"}) is covered`);
    assert.match(hit.app.name, /^Academorix Ops \(/, `${host}: an Ops application`);
    assert.equal(hit.app.policy, "staff");
  }
  // The Ops Worker reads a separate AUD for academorix.online, so ops.academorix.online has its own application.
  assert.match(read("apps/academorix/ops/src/worker/access.ts"), /CF_ACCESS_AUD_OPS_ONLINE/);
  assert.equal(
    coveringApp(allOn(scopes["academorix-staging"]), "ops.academorix.online").key,
    "ops-staging-aws",
  );
});

test("the staging console's Dev tools routes keep the AUD tag the API and the Worker trust", () => {
  const cfg = allOn(scopes["academorix-staging"]);
  const host = "staging.console.academorix.com";
  for (const p of ["/api/dev/expire-trial", "/api/auth/dev/sign-in"])
    assert.equal(coveringApp(cfg, host, p)?.key, "console-dev-routes", p);
  assert.equal(
    coveringApp(cfg, host, "/"),
    null,
    "the rest of the staging console is not this application",
  );
  const env = read("services/platform/service-kit/env-config.ts");
  const staging = env.match(/staging: \["([0-9a-f]{64})"\]/);
  assert.ok(staging, "env-config names the staging AUD");
  assert.equal(scopes["academorix-staging"].expected_audiences["console-dev-routes"], staging[1]);
});

test("anything on academorix.online is behind Access, except the machine hosts the apps and monitors call", () => {
  const cfg = allOn(scopes["academorix-staging"]);
  assert.deepEqual(
    checkScope(cfg).filter((p) => !/adopt/.test(p)),
    [],
  );
  const online = allWranglers().filter(({ host }) => host.endsWith("academorix.online"));
  assert.ok(online.length >= 8);
  const machine = new Set([
    new URL(wrangler("apps/academorix/console/wrangler.jsonc").env["staging-aws"].vars.API_ORIGIN)
      .host,
    ...routeHosts("packages/integrations/shopify/academorix-app/wrangler.jsonc")
      .map((r) => r.host)
      .filter((h) => h.endsWith(".academorix.online")),
    ...[
      ...read("infra/platform/config/betterstack.json").matchAll(
        /https:\/\/([a-z0-9.-]+\.academorix\.online)/g,
      ),
    ].map((m) => m[1]),
    ...[
      ...read(
        "packages/academorix/cli/src/core/deploy/functions/sites-routes.function.mjs",
      ).matchAll(/probeHost: "([a-z0-9.-]+\.academorix\.online)"/g),
    ].map((m) => m[1]),
  ]);
  assert.ok(machine.has("api.academorix.online"));
  for (const { host: pattern } of online) {
    if (pattern === "academorix.online") continue; // the bare domain: a 301 to academorix.com, nothing served
    const host = pattern.replace(/^\*\./, "example-academy.");
    const hit = coveringApp(cfg, host, "/");
    assert.ok(hit, `${host} is covered`);
    if (machine.has(host)) assert.equal(hit.app.policy, "bypass", `${host}: bypass`);
    else assert.notEqual(hit.app.policy, "bypass", `${host}: behind Access`);
  }
  for (const h of machine) assert.equal(coveringApp(cfg, h, "/").app.policy, "bypass", h);
  // A bypass never covers a person-facing host of the zone.
  const bypassed = cfg.access_applications["online-zone-machine"].destinations;
  assert.deepEqual([...bypassed].sort(), [...machine].sort());
  // The two-level academy family is listed on its own (a wildcard is read as one label).
  assert.equal(coveringApp(cfg, "falcons.sites.academorix.online").key, "online-zone");
});

test("the internal sites keep their own application, more specific than the zone's", () => {
  const cfg = allOn(scopes["academorix-staging"]);
  const signup = read("packages/academorix/domain/src/core/platform/signup.ts");
  for (const label of ["360", "pitch", "design", "brand", "hub"]) {
    assert.match(signup, new RegExp(`"${label}",`), `${label} is a reserved slug`);
    assert.equal(coveringApp(cfg, `${label}.academorix.online`).key, "internal-sites", label);
  }
});

test("needs: a zone application cannot go on before the bypass and the Ops application it overlaps", () => {
  const cfg = structuredClone(scopes["academorix-staging"]);
  cfg.access_applications["online-zone"].mode = "on";
  const problems = checkScope(cfg).join("\n");
  assert.match(problems, /online-zone: is on but needs "online-zone-machine", which is off/);
  assert.match(problems, /online-zone: is on but needs "ops-staging-aws", which is off/);
  const fig = structuredClone(scopes.figentra);
  fig.access_applications.errors.mode = "on";
  assert.match(checkScope(fig).join("\n"), /needs "errors-ingest"/);
  assert.match(read(`${rootDir}/variables.tf`), /needs every application in its needs list/);
});

test("the Figentra scope follows the account's identity providers: One-time PIN and Cloudflare login, no Zoho", () => {
  const cfg = scopes.figentra;
  assert.deepEqual(cfg.staff_email_domains, ["figentra.com"]);
  for (const [key, a] of Object.entries(cfg.access_applications)) {
    assert.ok(!a.zoho_only, `figentra/${key} is not zoho_only (the account has no Zoho provider)`);
    // The admin applications need MFA, which neither provider reports: they stay off in code.
    if (a.policy === "admins") assert.equal(a.mode, "off", `figentra/${key} stays off`);
  }
  // A Zoho provider id is a TF_VAR and empty by default; nothing zoho_only may be on while it is empty.
  assert.match(read(`${rootDir}/variables.tf`), /variable "zoho_idp_id"[\s\S]*?default\s*=\s*""/);
  const on = structuredClone(cfg);
  on.access_applications["desk-admin"].mode = "on";
  assert.match(
    checkScope(on).join("\n"),
    /desk-admin: an admins application that is not off needs the Zoho provider/,
  );
});

test("the Figentra ops applications and policies are exactly the runbook's bodies", () => {
  const runbook = read(
    "apps/academorix/docs/src/internal/runbooks/figentra-ops-cloudflare-access.md",
  );
  const bodies = [...runbook.matchAll(/```json\n([\s\S]*?)\n```/g)].map((m) => JSON.parse(m[1]));
  const cfg = scopes.figentra;
  const apps = Object.values(cfg.access_applications);
  const appBodies = bodies.filter((b) => b.type === "self_hosted");
  assert.equal(apps.length, appBodies.length);
  const kind = { STAFF_POLICY_ID: "staff", ADMIN_POLICY_ID: "admins", BYPASS_POLICY_ID: "bypass" };
  for (const b of appBodies) {
    const a = apps.find((x) => x.name === b.name);
    assert.ok(a, `figentra declares "${b.name}"`);
    assert.deepEqual(
      a.destinations,
      b.destinations.map((d) => d.uri),
      b.name,
    );
    assert.equal(a.destinations[0], b.domain, b.name);
    assert.equal(a.session_duration, b.session_duration, b.name);
    assert.equal(a.launcher ?? true, b.app_launcher_visible, b.name);
    assert.equal(a.zoho_only ?? false, Boolean(b.allowed_idps), b.name);
    assert.equal(a.policy, kind[b.policies[0].id], b.name);
  }
  const staff = bodies.find((b) => b.decision === "allow" && b.include.some((i) => i.email_domain));
  assert.equal(cfg.staff_policy_name, staff.name);
  assert.deepEqual(
    cfg.staff_email_domains,
    staff.include.map((i) => i.email_domain.domain),
  );
  assert.equal(cfg.staff_session_duration, staff.session_duration);
  const admin = bodies.find((b) => b.decision === "allow" && b.require);
  assert.equal(cfg.admin_policy_name, admin.name);
  assert.equal(admin.session_duration, "1h");
  assert.equal(cfg.bypass_policy_name, bodies.find((b) => b.decision === "bypass").name);
  // The setup window's application is the one that may be deleted.
  const temporary = apps.filter((a) => a.temporary).map((a) => a.name);
  assert.deepEqual(temporary, ["Figentra CRM (setup)"]);
});

test("no email address and no key in any file of the root", () => {
  const email = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/;
  for (const f of readdirSync(join(repo, rootDir)).filter((n) => /\.(tf|json|mjs)$/.test(n)))
    assert.doesNotMatch(stripComments(read(join(rootDir, f))), email, f);
  for (const s of SCOPES) {
    const text = read(`${rootDir}/envs/${s}.tfvars.json`);
    assert.doesNotMatch(text, email, s);
    assert.doesNotMatch(
      text,
      /named_admin_emails|adopt_ids|zoho_idp_id|break_glass_emails|otp_idp_id/,
      `${s}: TF_VAR only`,
    );
  }
});

test("the inventory names an application for every internal host, and the README lists every host not behind Access", () => {
  const rows = loadInventory();
  const readme = read("infra/cloudflare/README.md");
  for (const r of rows) {
    if (r.app)
      assert.ok(scopes[r.scope]?.access_applications[r.app], `${r.host}: ${r.scope}/${r.app}`);
    if (r.today === "none") assert.ok(r.app, `${r.host}: a gap has an application in code`);
  }
  const gaps = notBehindAccess(rows);
  assert.ok(gaps.some((r) => r.host === "ops.academorix.online"));
  for (const r of gaps) assert.ok(readme.includes(r.host), `README lists ${r.host}`);
  assert.match(readme, /Account > Access: Apps and Policies > Edit/);
  assert.match(readme, /\| f5 \|/);
});

test("ACA-2981 break-glass: one emergency application on the Ops break-glass path, off, one-time PIN, short, audited", () => {
  const cfg = scopes["academorix-production"];
  const bg = cfg.access_applications["ops-break-glass"];
  assert.ok(bg, "academorix-production declares ops-break-glass");
  // HIGH: inert until the CTO switches it, through the production approval.
  assert.equal(bg.mode, "off");
  assert.equal(bg.policy, "breakglass");
  assert.equal(bg.otp_only, true);
  assert.equal(bg.launcher, false);
  assert.ok(["15m", "30m", "1h"].includes(bg.session_duration));
  // Exactly the path the Ops Worker checks with its own AUD, on every Ops host that carries that AUD.
  const path = read("apps/academorix/ops/src/worker/break-glass.ts").match(
    /BREAK_GLASS_PATH = "([^"]+)"/,
  )[1];
  const w = wrangler("apps/academorix/ops/wrangler.jsonc");
  const hosts = [["", w], ...Object.entries(w.env ?? {})]
    .filter(([, b]) => b.vars && "BREAK_GLASS_ACCESS_AUD" in b.vars)
    .flatMap(([, b]) => (b.routes ?? []).map((r) => (typeof r === "string" ? r : r.pattern)));
  assert.deepEqual([...bg.destinations].sort(), hosts.map((h) => `${h}${path}`).sort());
  // The most specific match on that path, and only there: the rest of Ops keeps its own application.
  const prod = allOn(cfg);
  assert.equal(coveringApp(prod, "ops.academorix.com", path)?.key, "ops-break-glass");
  assert.equal(coveringApp(prod, "ops.academorix.com", `${path}/x`)?.key, "ops-break-glass");
  assert.equal(coveringApp(prod, "ops.academorix.com", "/")?.key, "ops");
  assert.equal(coveringApp(prod, "ops.academorix.com", "/maintenance")?.key, "ops");
  assert.deepEqual(
    checkScope(prod).filter((p) => !/adopt/.test(p)),
    [],
  );

  // The policy: named addresses from the environment only, the One-time PIN required, a reason asked and kept
  // in the Access log, MFA only when switched on.
  const policies = stripComments(read(`${rootDir}/policies.tf`));
  const block = policies.slice(
    policies.indexOf('resource "cloudflare_zero_trust_access_policy" "breakglass"'),
  );
  assert.match(
    block,
    /include\s*=\s*\[for e in var\.break_glass_emails : \{ email = \{ email = e \} \}\]/,
  );
  assert.match(block, /require\s*=\s*\[\{ login_method = \{ id = var\.otp_idp_id \} \}\]/);
  assert.match(block, /purpose_justification_required = true/);
  assert.match(block, /mfa_config = var\.break_glass_mfa == "on" \?/);
  assert.match(block, /session_duration\s*=\s*var\.break_glass_session_duration/);
  const vars = read(`${rootDir}/variables.tf`);
  assert.match(vars, /variable "break_glass_emails"[\s\S]*?sensitive\s*=\s*true/);
  assert.match(vars, /variable "break_glass_mfa"[\s\S]*?default\s*=\s*"off"/);
  assert.equal(cfg.break_glass_mfa, "off");
  assert.match(
    stripComments(read(`${rootDir}/applications.tf`)),
    /each\.value\.otp_only \? \[var\.otp_idp_id\]/,
  );

  // The checker refuses a break-glass application that is a whole host, a wildcard, in the launcher, long or
  // open to every login method.
  for (const [change, problem] of [
    [{ destinations: ["ops.academorix.com"] }, /only a path of a named host/],
    [{ destinations: ["*.academorix.com/x"] }, /only a path of a named host/],
    [{ launcher: true }, /never in the launcher/],
    [{ session_duration: "8h" }, /break-glass session/],
    [{ otp_only: false }, /One-time PIN only/],
  ]) {
    const c = structuredClone(cfg);
    Object.assign(c.access_applications["ops-break-glass"], change);
    assert.match(checkScope(c).join("\n"), problem, JSON.stringify(change));
  }
  const leak = structuredClone(cfg);
  leak.break_glass_emails = ["<placeholder>"];
  assert.match(checkScope(leak).join("\n"), /break_glass_emails is never in a var-file/);
});

test("wildcards and paths match the way Access reads them", () => {
  assert.ok(hostCovers("*.academorix.online", "app.academorix.online"));
  assert.ok(!hostCovers("*.academorix.online", "academorix.online"));
  assert.ok(!hostCovers("*.academorix.online", "x.sites.academorix.online"));
  assert.ok(!hostCovers("*.academorix.online", "app.academorix.online.evil.test"));
  assert.ok(pathCovers("/super_admin", "/super_admin/settings"));
  assert.ok(!pathCovers("/super_admin", "/super_adminx"));
  assert.ok(pathCovers("/api/*/store/", "/api/12/store/"));
  assert.ok(!pathCovers("/api/dev/*", "/api/dev"));
});

test("the offline plan reads only files: no network, exit 0, nothing made while every application is off", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = () => {
    throw new Error("no network in the plan");
  };
  try {
    const { code, text } = run([]);
    assert.equal(code, 0, text);
    for (const s of SCOPES) assert.match(text, new RegExp(`scope ${s}\\n  policies made: none`));
    assert.match(text, /Hosts not behind Access today/);
    assert.match(text, /ops\.academorix\.online/);
  } finally {
    globalThis.fetch = real;
  }
});
