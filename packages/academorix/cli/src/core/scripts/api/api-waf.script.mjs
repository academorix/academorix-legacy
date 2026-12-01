#!/usr/bin/env node
// Cloudflare WAF in front of the Encore API (row 7.7, runbook apps/academorix/help/src/internal/runbooks/api-waf.md).
// A HUMAN applies it; the rules live here so they are reviewed in PRs like any other config.
//
//   node packages/academorix/cli/bin/academorix.mjs api waf staging                 # print the rules (no network)
//   infisical run --env=prod --path=/ci -- node packages/academorix/cli/bin/academorix.mjs api waf prod --plan pro --apply
//
// Only rules whose `ref` starts with `academorix-api-waf-<env>-` are ours: --apply reads each zone
// phase entrypoint, swaps our rules and keeps every other rule (landing, other hosts) untouched.
// The token (CLOUDFLARE_API_TOKEN, Zone WAF edit) comes from the environment and is never printed.

// `staging-aws`: staging on its own domain (apps/academorix/help/src/internal/runbooks/review-loop.md).
const ZONES = {
  staging: "academorix.com",
  "staging-aws": "academorix.online",
  prod: "academorix.com",
};
const HOSTS = {
  staging: "staging.api.academorix.com",
  "staging-aws": "api.academorix.online",
  prod: "api.academorix.com",
};

// Cloudflare's published managed ruleset ids (Pro plan and above).
export const CLOUDFLARE_MANAGED = "efb7b8c949ac4650a09736fc376e9aee";
export const OWASP_CORE = "4814384a9e5d4991b9815dcfc25d2f1f";

// Every method an Encore endpoint on this app declares, plus the CORS preflight and HEAD.
const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];

// Provider webhooks (Stripe, Resend, Didit, SMS, WhatsApp, Footbar) are signature-verified in the
// handler and arrive in bursts from provider IPs: no managed-rule false positives, no IP rate limit.
const WEBHOOK = 'http.request.uri.path contains "/webhook"';

export const refPrefix = (env) => `academorix-api-waf-${env}-`;

/** The rules per zone phase for one environment's API host. */
export function desiredRules(env, plan = "free") {
  const host = HOSTS[env];
  if (!host) throw new Error(`environment must be one of ${Object.keys(HOSTS).join(", ")}`);
  if (plan !== "free" && plan !== "pro") throw new Error("plan must be free or pro");
  const ref = (name) => refPrefix(env) + name;
  const onHost = `http.host eq "${host}"`;

  const custom = [
    {
      ref: ref("methods"),
      description: `${host}: block methods the API never serves`,
      expression: `${onHost} and not http.request.method in {${METHODS.map((m) => `"${m}"`).join(" ")}}`,
      action: "block",
    },
  ];

  // Free plan: one rule, 10 s period, 10 s timeout, counted per IP per data centre.
  // 300 / 10 s per IP leaves room for a whole academy behind one NAT loading the console.
  const ratelimit = [
    {
      ref: ref("per-ip"),
      description: `${host}: per-IP request ceiling`,
      expression: `${onHost} and not ${WEBHOOK}`,
      action: "block",
      ratelimit: {
        characteristics: ["cf.colo.id", "ip.src"],
        period: 10,
        requests_per_period: 300,
        mitigation_timeout: 10,
      },
    },
  ];

  // Free plan: the Free Managed Ruleset is deployed by Cloudflare on every zone and is not
  // configurable here. Pro: run the Cloudflare Managed Ruleset + OWASP core, webhooks skipped.
  const managed =
    plan === "pro"
      ? [
          {
            ref: ref("skip-webhooks"),
            description: `${host}: signature-verified webhooks skip managed rules`,
            expression: `${onHost} and ${WEBHOOK}`,
            action: "skip",
            action_parameters: { rulesets: [CLOUDFLARE_MANAGED, OWASP_CORE] },
          },
          {
            ref: ref("cloudflare-managed"),
            description: `${host}: Cloudflare Managed Ruleset`,
            expression: onHost,
            action: "execute",
            action_parameters: { id: CLOUDFLARE_MANAGED },
          },
          {
            ref: ref("owasp"),
            description: `${host}: OWASP core ruleset`,
            expression: onHost,
            action: "execute",
            action_parameters: { id: OWASP_CORE },
          },
        ]
      : [];

  return {
    http_request_firewall_custom: custom,
    http_ratelimit: ratelimit,
    http_request_firewall_managed: managed,
  };
}

/** Existing phase rules with ours replaced; other rules keep their order and stay first. */
export function mergeRules(existing, ours, prefix) {
  const kept = existing
    .filter((r) => !(r.ref ?? "").startsWith(prefix))
    // Keep `id` so other rules keep their identity; drop the read-only fields.
    .map(({ version: _v, last_updated: _l, ...rest }) => rest);
  return [...kept, ...ours];
}

async function cf(token, path, init = {}) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
  });
  const body = await res.json().catch(() => ({}));
  if (res.status === 404) return null;
  if (!res.ok || body.success === false) {
    const why = (body.errors ?? []).map((e) => `${e.code} ${e.message}`).join("; ");
    throw new Error(`${init.method ?? "GET"} ${path}: HTTP ${res.status} ${why}`);
  }
  return body.result;
}

async function main(argv) {
  const env = argv[0];
  const apply = argv.includes("--apply");
  const planAt = argv.indexOf("--plan");
  const plan = planAt >= 0 ? argv[planAt + 1] : "free";
  const rules = desiredRules(env, plan);

  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!apply) {
    console.log(JSON.stringify(rules, null, 2));
    console.log(`\nDry run (${plan} plan). Add --apply with CLOUDFLARE_API_TOKEN set to write.`);
    return;
  }
  if (!token)
    throw new Error("CLOUDFLARE_API_TOKEN is not set (run under `infisical run --path=/ci`)");

  const zone = ZONES[env];
  const zones = await cf(token, `/zones?name=${zone}`);
  const zoneId = zones?.[0]?.id;
  if (!zoneId) throw new Error(`zone ${zone} not visible to this token`);

  for (const [phase, ours] of Object.entries(rules)) {
    const entry = await cf(token, `/zones/${zoneId}/rulesets/phases/${phase}/entrypoint`);
    const existing = entry?.rules ?? [];
    if (!entry && ours.length === 0) continue;
    const next = mergeRules(existing, ours, refPrefix(env));
    await cf(token, `/zones/${zoneId}/rulesets/phases/${phase}/entrypoint`, {
      method: "PUT",
      body: JSON.stringify({ rules: next }),
    });
    console.log(
      `${phase}: ${ours.length} rule(s) for ${HOSTS[env]}, ${next.length - ours.length} other(s) kept`,
    );
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
