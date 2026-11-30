#!/usr/bin/env node
/* ACA-2121, ACA-2122: the Cloudflare Access definitions for the ops hosts (CTO, 27 Nov), read from
   docs/runbooks/figentra-ops-cloudflare-access.md: both hosts behind an Allow application for @figentra.com and
   @academorix.com, GlitchTip's ingest paths bypassed (the list of gcp-glitchtip.md section 2), Twenty's setup
   routes behind the named-admin application, and no application for the withdrawn support desk (ACA-2838:
   support runs on Zoho Desk). Idris applies these bodies through the Cloudflare API; nothing here calls
   Cloudflare. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (p) => readFileSync(join(repo, p), "utf8");
const runbook = read("docs/runbooks/figentra-ops-cloudflare-access.md");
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

// Access path matching: a path covers its subpaths; `*` matches one or more segments' characters.
const covers = (pattern, path) => {
  const re = new RegExp(
    `^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".+")}(/.*)?$`,
  );
  return re.test(path);
};

test("shared policies: Allow for @figentra.com and @academorix.com, a Bypass for everyone, and the stricter admin Allow", () => {
  const staff = bodies.filter(
    (b) => b.decision === "allow" && b.name === "Figentra staff (Figentra and Academorix email)",
  );
  assert.equal(staff.length, 1);
  assert.equal(bodies.filter((b) => b.decision === "allow").length, 2);
  assert.deepEqual(staff[0].include, [
    { email_domain: { domain: "figentra.com" } },
    { email_domain: { domain: "academorix.com" } },
  ]);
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

// CTO, 27 Nov: no second ingress and no `gcloud run services proxy`. Twenty's first-run setup goes through the
// same load balancer, behind its own Access application with a stricter policy than the host's: named admins
// only, MFA required, session 1h.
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

// CTO, 28 Nov: the admin application requires the Zoho identity provider with two-factor sign-in enforced.
// The one-time PIN is not offered on it and there is no per-policy MFA fallback.
test("admin application: Zoho identity provider only, no one-time PIN, no per-policy MFA fallback", () => {
  assert.deepEqual(app("Figentra CRM (setup)").allowed_idps, ["ZOHO_IDP_ID"]);
  // the admin application is the only one that names an identity provider
  assert.deepEqual(
    bodies.filter((b) => b.allowed_idps).map((b) => b.name),
    ["Figentra CRM (setup)"],
  );
  const mfa = runbook.slice(
    runbook.indexOf("**MFA: Zoho with two-factor sign-in enforced"),
    runbook.indexOf("`BYPASS_POLICY_ID`:"),
  );
  assert.match(mfa, /no one-time PIN option and no per-policy MFA fallback/);
  assert.doesNotMatch(runbook, /MFA, to confirm before first use/);
  assert.doesNotMatch(runbook, /to confirm with the CTO/);
});

test("the setup application: path-scoped, the admin policy, one hour, the staff Allow untouched", () => {
  const adminOnly = (b) => {
    assert.equal(b.type, "self_hosted", b.name);
    assert.equal(b.session_duration, "1h", b.name);
    assert.equal(b.domain, b.destinations[0].uri, b.name);
    assert.equal(b.app_launcher_visible, false, b.name);
    assert.deepEqual(b.policies, [{ id: "ADMIN_POLICY_ID", precedence: 1 }], b.name);
    for (const d of b.destinations) assert.equal(d.type, "public", b.name);
  };
  const crm = app("Figentra CRM (setup)");
  adminOnly(crm);
  const crmPaths = uris(crm).map((u) => {
    assert.ok(u.startsWith("crm.figentra.com/"), u);
    return u.slice("crm.figentra.com".length);
  });
  assert.deepEqual(crmPaths, ["/welcome", "/create", "/invite-team", "/graphql"]);
  // the whole-host Allow application is unchanged and stays on the staff policy
  assert.deepEqual(app("Figentra CRM").policies, [{ id: "STAFF_POLICY_ID", precedence: 1 }]);
});

test("no proxy path anywhere in the ops runbooks, and the Twenty routes are flagged to verify at build", () => {
  for (const f of [
    "docs/runbooks/figentra-ops-cloudflare-access.md",
    "docs/runbooks/gcp-twenty.md",
    "docs/runbooks/gcp-infra.md",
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
  // Figentra company-wide hosts on figentra.com (owner decision 27 Nov): Errors, CRM.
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

  test(`${env}: both hosts behind an Allow application on the whole host`, () => {
    for (const [name, h] of [
      ["Figentra Errors (web UI)", "errors"],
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
      ...section(read("docs/runbooks/gcp-glitchtip.md"), "## 2. Access").matchAll(
        /^\s*\| `errors\.figentra\.com(\/[^`]*)` \|/gm,
      ),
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
}

// ACA-2838 (owner, 29 Nov 2026): the self-hosted support desk was withdrawn before anything was made; support
// runs on Zoho Desk (support.figentra.com, Zoho's own hosting), which is not an ops host.
test("no application, host or DNS record for the withdrawn support desk", () => {
  assert.deepEqual(bodies.map((b) => b.name).sort(), [
    "Figentra CRM",
    "Figentra CRM (setup)",
    "Figentra Errors (SDK ingest)",
    "Figentra Errors (web UI)",
    "Figentra ops admins (named, MFA, 1h)",
    "Figentra staff (Figentra and Academorix email)",
    "Public paths (bypass)",
  ]);
  for (const b of bodies) {
    assert.doesNotMatch(JSON.stringify(b), /desk\.figentra\.com|Figentra Desk/, b.name);
    for (const d of b.destinations ?? [])
      assert.match(d.uri, /^(errors|crm)\.figentra\.com(\/|$)/, b.name);
  }
  assert.doesNotMatch(section(runbook, "## 5. DNS records"), /desk/);
  assert.match(section(runbook, "## 4. No support-desk applications"), /nothing to create here/);
});

test("DNS: every host proxied to the load balancer; the certificate CNAMEs DNS only; Cloudflare-only Armor", () => {
  const dns = section(runbook, "## 5. DNS records");
  assert.match(dns, /FIGENTRA account, zone `figentra\.com`/);
  for (const name of ["errors", "crm"])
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
    /`_acme-challenge\.errors`, `_acme-challenge\.crm` \| `CNAME` \| DNS only \| output `certificate_dns_records`/,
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
