#!/usr/bin/env node
/* ACA-2119, ACA-2121, ACA-2122, ACA-2957: the Cloudflare Access definitions for the ops hosts (CTO, 27 Nov), read from
   apps/academorix/docs/src/internal/runbooks/figentra-ops-cloudflare-access.md: every host behind an Allow application for @figentra.com
   (the account's identity providers are the One-time PIN and the built-in Cloudflare login, no Zoho, CTO 2 Dec), GlitchTip's ingest paths bypassed (the list of gcp-glitchtip.md section 2), Chatwoot's
   widget paths bypassed later, exactly the paths cited from the Chatwoot v4.19.1 source, and nothing of the
   agent dashboard. Idris applies these bodies through the Cloudflare API; nothing here calls Cloudflare. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const read = (p) => readFileSync(join(repo, p), "utf8");
const runbook = read(
  "apps/academorix/docs/src/internal/runbooks/figentra-ops-cloudflare-access.md",
);
const bodies = [...runbook.matchAll(/```json\n([\s\S]*?)\n```/g)].map((m) => JSON.parse(m[1]));
const app = (name) => {
  const found = bodies.filter((b) => b.name === name);
  assert.equal(found.length, 1, name);
  return found[0];
};
const section = (text, heading) => {
  const from = text.indexOf(heading);
  assert.ok(from >= 0, heading);
  const next = text.indexOf("\n## ", from + heading.length);
  return text.slice(from, next < 0 ? undefined : next);
};
const uris = (b) => b.destinations.map((d) => d.uri);

// Chatwoot v4.19.1 (images.json pin), the website widget's public paths, each cited file:line in the runbook:
// sdk loader, iframe page, widget API, Action Cable, Vite bundles, Active Storage, two images, sound, logo.
const WIDGET_PATHS = [
  "/packs/js/sdk.js",
  "/widget",
  "/api/v1/widget/*",
  "/cable",
  "/vite/assets/*",
  "/rails/active_storage/*",
  "/assets/images/chatwoot_bot.png",
  "/assets/images/typing.gif",
  "/audio/widget/ding.mp3",
  "/brand-assets/logo_thumbnail.svg",
];
// Agent and owner paths that must never fall under a Bypass.
const STAFF_ONLY = [
  "/",
  "/app",
  "/app/accounts/1/dashboard",
  "/auth/sign_in",
  "/super_admin",
  "/super_admin/settings",
  "/monitoring/sidekiq",
  "/installation/onboarding",
  "/api/v1/accounts/1/conversations",
  "/api/v1/profile",
  "/api/v2/accounts/1/reports",
  "/platform/api/v1/users",
  "/public/api/v1/inboxes/x/contacts",
  "/swagger",
];
// Access path matching: a path covers its subpaths; `*` matches one or more segments' characters.
const covers = (pattern, path) => {
  const re = new RegExp(
    `^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".+")}(/.*)?$`,
  );
  return re.test(path);
};

test("shared policies: Allow for @figentra.com, a Bypass for everyone, and the stricter admin Allow", () => {
  const staff = bodies.filter(
    (b) => b.decision === "allow" && b.name === "Figentra staff (Figentra email)",
  );
  assert.equal(staff.length, 1);
  assert.equal(bodies.filter((b) => b.decision === "allow").length, 2);
  assert.deepEqual(staff[0].include, [{ email_domain: { domain: "figentra.com" } }]);
  assert.equal(staff[0].session_duration, "24h");
  const bypass = bodies.filter((b) => b.decision === "bypass");
  assert.equal(bypass.length, 1);
  assert.deepEqual(bypass[0].include, [{ everyone: {} }]);
  assert.match(
    runbook,
    /POST https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/\{account_id\}\/access\/policies/,
  );
  assert.match(
    runbook,
    /POST https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/\{account_id\}\/access\/apps/,
  );
});

// CTO, 27 Nov: no second ingress and no `gcloud run services proxy`. Chatwoot's super-admin surface and
// Twenty's first-run setup go through the same load balancer, behind their own Access applications with a
// stricter policy than the host's: named admins only, MFA required, session 1h.
test("admin policy: named admins only (no domain, no everyone), MFA required, one hour", () => {
  const admin = bodies.find((b) => b.name === "Figentra ops admins (named, MFA, 1h)");
  assert.ok(admin, "the admin policy body exists");
  assert.equal(admin.decision, "allow");
  assert.ok(admin.include.length >= 2);
  for (const rule of admin.include) assert.deepEqual(Object.keys(rule), ["email"]);
  assert.deepEqual(admin.require, [{ auth_method: { auth_method: "mfa" } }]);
  assert.equal(admin.session_duration, "1h");
  assert.match(runbook, /ADMIN_POLICY_ID/);
});

// CTO, 2 Dec (ACA-2957): the Figentra account has the One-time PIN and the built-in Cloudflare login, no Zoho identity
// provider. No application body names an identity provider (every login method of the account is offered), and the two
// admin applications, whose policy requires MFA that neither provider reports, stay off in code until an MFA-capable
// provider exists.
test("admin applications: no Zoho identity provider, no allowed_idps, off until an MFA-capable provider exists", () => {
  for (const b of bodies) assert.equal(b.allowed_idps, undefined, b.name);
  assert.doesNotMatch(runbook, /ZOHO_IDP_ID/);
  assert.match(runbook, /\*\*no Zoho identity provider\*\*/);
  assert.match(runbook, /One-time PIN/);
  assert.match(runbook, /built-in Cloudflare login/);
  const mfa = runbook.slice(
    runbook.indexOf("**MFA: no provider of the Figentra account reports it"),
    runbook.indexOf("`BYPASS_POLICY_ID`:"),
  );
  assert.match(mfa, /no one-time PIN option and no per-policy MFA fallback/);
  assert.match(mfa, /stay \*\*off\*\*/);
  assert.doesNotMatch(runbook, /MFA, to confirm before first use/);
  assert.doesNotMatch(runbook, /to confirm with the CTO/);
  assert.doesNotMatch(runbook, /Unverified \(2 Dec 2026/);
});

test("super-admin and setup applications: path-scoped, the admin policy, one hour, the staff Allow untouched", () => {
  const adminOnly = (b) => {
    assert.equal(b.type, "self_hosted", b.name);
    assert.equal(b.session_duration, "1h", b.name);
    assert.equal(b.domain, b.destinations[0].uri, b.name);
    assert.equal(b.app_launcher_visible, false, b.name);
    assert.deepEqual(b.policies, [{ id: "ADMIN_POLICY_ID", precedence: 1 }], b.name);
    for (const d of b.destinations) assert.equal(d.type, "public", b.name);
  };
  const desk = app("Figentra Desk (super admin)");
  adminOnly(desk);
  const deskPaths = uris(desk).map((u) => {
    assert.ok(u.startsWith("desk.figentra.com/"), u);
    return u.slice("desk.figentra.com".length);
  });
  assert.deepEqual(deskPaths, ["/super_admin", "/installation", "/monitoring/sidekiq"]);
  for (const p of [
    "/super_admin",
    "/super_admin/settings",
    "/installation/onboarding",
    "/monitoring/sidekiq",
  ])
    assert.ok(
      deskPaths.some((w) => covers(w, p)),
      `${p} is in the super-admin application`,
    );
  // the agents' dashboard and the widget stay out of it
  for (const p of ["/", "/app", "/app/accounts/1/dashboard", "/auth/sign_in", "/widget", "/cable"])
    assert.ok(!deskPaths.some((w) => covers(w, p)), `${p} must not be admin-only`);

  const crm = app("Figentra CRM (setup)");
  adminOnly(crm);
  const crmPaths = uris(crm).map((u) => {
    assert.ok(u.startsWith("crm.figentra.com/"), u);
    return u.slice("crm.figentra.com".length);
  });
  assert.deepEqual(crmPaths, ["/welcome", "/create", "/invite-team", "/graphql"]);
  // the whole-host Allow applications are unchanged and stay on the staff policy
  for (const name of ["Figentra Desk (agents)", "Figentra CRM"])
    assert.deepEqual(app(name).policies, [{ id: "STAFF_POLICY_ID", precedence: 1 }], name);
});

test("no proxy path anywhere in the ops runbooks, and the Twenty routes are flagged to verify at build", () => {
  for (const f of [
    "apps/academorix/docs/src/internal/runbooks/figentra-ops-cloudflare-access.md",
    "apps/academorix/docs/src/internal/runbooks/gcp-chatwoot.md",
    "apps/academorix/docs/src/internal/runbooks/gcp-twenty.md",
    "apps/academorix/docs/src/internal/runbooks/gcp-infra.md",
  ]) {
    const text = read(f).replace(/\s+/g, " ");
    // the only mentions left say it is closed or gone, never an instruction to run it
    assert.doesNotMatch(
      text,
      /runs `gcloud run services proxy|opens it through `gcloud run services proxy/,
      f,
    );
    assert.doesNotMatch(text, /--port 8080/, f);
  }
  assert.match(
    section(runbook, "### Figentra CRM setup"),
    /\*\*Verify against the deployed Twenty version at build\.\*\*/,
  );
  assert.match(section(runbook, "## 5. DNS records"), /no second ingress/i);
});

// Production only (owner decision 27 Nov): no staging hosts and no staging applications.
test("no staging application, host or DNS record", () => {
  assert.ok(bodies.every((b) => !/staging/i.test(JSON.stringify(b))));
  assert.doesNotMatch(section(runbook, "## 5. DNS records"), /staging \|/);
});

for (const env of ["production"]) {
  // Figentra company-wide hosts on figentra.com (owner decision 27 Nov): Errors, Desk, CRM.
  const host = (h) => `${h}.figentra.com`;
  const allow = (b) =>
    assert.deepEqual(b.policies, [{ id: "STAFF_POLICY_ID", precedence: 1 }], b.name);
  const bypass = (b) =>
    assert.deepEqual(b.policies, [{ id: "BYPASS_POLICY_ID", precedence: 1 }], b.name);
  const common = (b) => {
    assert.equal(b.type, "self_hosted", b.name);
    assert.equal(b.session_duration, "24h", b.name);
    assert.equal(b.domain, b.destinations[0].uri, b.name);
    for (const d of b.destinations) assert.equal(d.type, "public", b.name);
  };

  test(`${env}: all three hosts behind an Allow application on the whole host`, () => {
    for (const [name, h] of [
      ["Figentra Errors (web UI)", "errors"],
      ["Figentra Desk (agents)", "desk"],
      ["Figentra CRM", "crm"],
    ]) {
      const b = app(name);
      common(b);
      allow(b);
      assert.deepEqual(uris(b), [host(h)], name);
    }
  });

  test(`${env}: GlitchTip's Bypass is exactly the ingest list of gcp-glitchtip.md section 2`, () => {
    const listed = [
      ...section(
        read("apps/academorix/docs/src/internal/runbooks/gcp-glitchtip.md"),
        "## 2. Access",
      ).matchAll(/^\s*\| `errors\.figentra\.com(\/[^`]*)` \|/gm),
    ].map((m) => m[1]);
    assert.equal(listed.length, 7);
    const b = app("Figentra Errors (SDK ingest)");
    common(b);
    bypass(b);
    assert.deepEqual(
      uris(b),
      listed.map((p) => host("errors") + p),
    );
    for (const p of ["/api/0/", "/admin/", "/accounts/login/", "/_allauth/", "/oauth/"])
      assert.ok(!uris(b).some((u) => covers(u.slice(host("errors").length), p)), p);
  });

  test(`${env}: Chatwoot's widget Bypass is exactly the cited widget paths, and nothing of the dashboard`, () => {
    const b = app("Figentra Desk (widget)");
    common(b);
    bypass(b);
    const paths = uris(b).map((u) => {
      assert.ok(u.startsWith(host("desk")), u);
      return u.slice(host("desk").length);
    });
    assert.deepEqual(paths, WIDGET_PATHS);
    for (const p of STAFF_ONLY)
      assert.ok(!paths.some((w) => covers(w, p)), `${p} must stay behind the Allow application`);
    for (const p of ["/widget", "/api/v1/widget/messages", "/cable", "/packs/js/sdk.js"])
      assert.ok(
        paths.some((w) => covers(w, p)),
        p,
      );
  });
}

test("the widget path table cites the Chatwoot v4.19.1 source for every bypassed path", () => {
  const widget = section(runbook, "## 4. Chatwoot's widget Bypass");
  assert.match(widget, /tag\s+`v4\.19\.1`/);
  const pin = JSON.parse(read("infra/figentra-ops/images.json")).images.chatwoot;
  assert.equal(pin.tag, "v4.19.1");
  assert.ok(widget.includes(pin.digest), "the runbook names the pinned digest");
  const rows = [...widget.matchAll(/^\| `([^`]+)` \| [^|]+ \| ([^\n]+) \|$/gm)];
  assert.deepEqual(
    rows.map((r) => r[1]),
    WIDGET_PATHS,
  );
  for (const [, path, source] of rows)
    assert.match(source, /`[\w./-]+\.(rb|js|ts|vue|erb|json|yml):\d+(-\d+)?`/, path);
  // later, not now: support.chat.provider is none, so no widget is live
  const settings = read(
    "services/platform/support/src/modules/support_chat/support_chat.settings.ts",
  );
  const entry = settings.slice(settings.indexOf('"support.chat.provider"'));
  assert.match(entry.slice(0, 200), /default:\s*"none"/);
  assert.match(widget, /\*\*Not now\.\*\*/);
});

test("DNS: every host proxied to the load balancer; the certificate CNAMEs DNS only; Cloudflare-only Armor", () => {
  const dns = section(runbook, "## 5. DNS records");
  assert.match(dns, /FIGENTRA account, zone `figentra\.com`/);
  for (const name of ["errors", "desk", "crm"])
    assert.match(
      dns,
      new RegExp(
        `^\\| \`${name}\` \\| \`A\` \\| \\*\\*Proxied\\*\\* \\| .*\`load_balancer_ip\``,
        "m",
      ),
      name,
    );
  assert.match(
    dns,
    /`_acme-challenge\.errors`, `_acme-challenge\.desk`, `_acme-challenge\.crm` \| `CNAME` \| DNS only \| output `certificate_dns_records`/,
  );
  assert.match(dns, /Full \(strict\)/);
  assert.match(dns, /https:\/\/www\.cloudflare\.com\/ips\//);
  assert.match(dns, /`INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER`/);
  const outputs = read("infra/figentra-ops/outputs.tf");
  for (const o of ["load_balancer_ip", "certificate_dns_records"])
    assert.match(outputs, new RegExp(`output "${o}"`), o);
  // the root builds the load balancer (no Cloud Run domain mapping: not offered in me-central1)
  const lb = read("infra/figentra-ops/lb.tf");
  for (const r of [
    "google_compute_url_map",
    "google_compute_region_network_endpoint_group",
    "google_compute_security_policy",
    "google_certificate_manager_certificate",
    "google_compute_global_forwarding_rule",
  ])
    assert.match(lb, new RegExp(`resource "${r}"`), r);
  assert.doesNotMatch(lb, /google_cloud_run_domain_mapping/);
});
