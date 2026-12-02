#!/usr/bin/env node
/**
 * WAF on Enterprise, as code (ACA-2981, wave f6): the Cloudflare Managed Ruleset and the OWASP Core Ruleset on
 * every Academorix zone, and one skip rule per zone that lets our signed provider webhooks through.
 *
 * The rules are built from `waf.json` (the switch per zone, the OWASP paranoia level and score threshold, every
 * webhook endpoint by provider) and the API hosts of `../edge-guard/edge-guard.json`, and written into the zone's
 * rule phases next to every other rule there: only rules whose `ref` starts with `academorix-waf--<zone key>--`
 * are ours. Terraform is not used for these phases, for the reason edge-guard gives: a zone has ONE entry point
 * per phase, `academorix.com` carries staging AND production, the row 7.7 API WAF and the f2 edge guard, and a
 * Terraform `cloudflare_ruleset` would own (and delete) every rule it does not list. `--diff` is the import step:
 * it reads the zone's current rules and shows exactly what the first apply adds, so nothing is made twice.
 *
 *   node infra/cloudflare/waf/waf.mjs academorix.com             # print the rules (no network)
 *   CLOUDFLARE_API_TOKEN=… node infra/cloudflare/waf/waf.mjs academorix.com --diff      # read only
 *   CLOUDFLARE_API_TOKEN=… node infra/cloudflare/waf/waf.mjs academorix.com --apply
 *
 * A HUMAN (the CTO) runs `--diff` and `--apply`; box agents never do. The token comes from the environment only
 * and is never printed; its one job is Zone > Zone WAF > Edit plus Zone > Zone > Read on the three zones
 * (infra/cloudflare/README.md, "Token scopes"): the f2 token with `academorix.site` added.
 *
 * Nothing personal is stored: a rule holds hosts, paths and numbers. Security > Events keeps what the managed
 * rules match (the address and the request line, in transit, as Cloudflare's firewall already does).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  CLOUDFLARE_MANAGED,
  mergeRules,
  OWASP_CORE,
} from "../../../packages/academorix/cli/src/core/scripts/api/api-waf.script.mjs";
import { diffRules, loadConfig as loadEdgeGuard } from "../edge-guard/edge-guard.mjs";

export { CLOUDFLARE_MANAGED, OWASP_CORE };

/**
 * The OWASP Core Ruleset's "Inbound Anomaly Score Exceeded" rule (CRS 949110): the one rule that acts. Every
 * other OWASP rule only adds to the request's score; this one compares the score with `scoreThreshold`.
 */
export const OWASP_ANOMALY_RULE = "6179ae15870a4bb7b2d480d4843b323c";

/** The switch positions of a zone (`zones.<zone>.mode` in waf.json). */
export const MODES = ["off", "log", "block"];

/** OWASP score thresholds Cloudflare offers: high (25), medium (40), low (60) sensitivity. */
export const SCORE_THRESHOLDS = [25, 40, 60];

/** The phases this script writes; every other phase is never read or touched. */
export const PHASES = ["http_request_firewall_custom", "http_request_firewall_managed"];

/**
 * What a webhook request skips: the rest of the custom rules phase (the API WAF's method rule, the edge
 * guard's bot rules, the dashboard's), the rate limits, the managed rules and Super Bot Fight Mode, and the
 * legacy products (browser integrity check, hotlink protection, security level, User-Agent blocking, zone
 * lockdown). The providers sign every request; the handler checks the signature, so the edge adds nothing
 * but false positives (a JSON body full of HTML, a burst from one provider address).
 */
export const SKIP = {
  ruleset: "current",
  phases: ["http_ratelimit", "http_request_firewall_managed", "http_request_sbfm"],
  products: ["bic", "hot", "securityLevel", "uaBlock", "zoneLockdown"],
};

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Read the WAF file.
 *
 * @param path - the JSON file; defaults to `waf.json` next to this script.
 * @returns the parsed configuration (checked by {@link checkConfig} before any rule is built).
 */
export function loadConfig(path = join(here, "waf.json")) {
  return JSON.parse(readFileSync(path, "utf8"));
}

/**
 * The `ref` prefix of one zone's rules (`com`, `online`, `site`). The double dashes keep it apart from the
 * edge guard's (`academorix-edge-guard--`) and the API WAF's (`academorix-api-waf-`).
 *
 * @param key - the zone's `key` in waf.json.
 */
export const refPrefix = (key) => `academorix-waf--${key}--`;

/**
 * Refuse a configuration Cloudflare would refuse or that would open more than our webhooks.
 *
 * @param config - the parsed waf.json.
 * @param edgeGuard - the parsed edge-guard.json (its environments name the API hosts).
 * @throws Error naming the first problem.
 */
export function checkConfig(config, edgeGuard = loadEdgeGuard()) {
  const zones = Object.entries(config.zones ?? {});
  if (zones.length === 0) throw new Error("no zones");
  const keys = new Set();
  for (const [name, z] of zones) {
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name)) throw new Error(`zone ${name}`);
    if (!MODES.includes(z.mode))
      throw new Error(`zones.${name}.mode must be one of ${MODES.join(", ")}`);
    if (!/^[a-z0-9]+$/.test(z.key ?? "") || keys.has(z.key)) throw new Error(`${name}: key`);
    keys.add(z.key);
    if (!Array.isArray(z.environments)) throw new Error(`${name}: environments`);
    for (const env of z.environments) {
      const e = edgeGuard.environments?.[env];
      if (!e) throw new Error(`${name}: no edge-guard environment ${env}`);
      if (e.zone !== name) throw new Error(`${name}: ${env} is on the zone ${e.zone}`);
    }
  }
  const o = config.owasp ?? {};
  if (![1, 2, 3, 4].includes(o.paranoiaLevel))
    throw new Error("owasp.paranoiaLevel must be 1 to 4");
  if (!SCORE_THRESHOLDS.includes(o.scoreThreshold))
    throw new Error(`owasp.scoreThreshold must be one of ${SCORE_THRESHOLDS}`);
  const hooks = config.webhooks ?? [];
  if (hooks.length === 0) throw new Error("no webhooks");
  for (const w of hooks) {
    if (!/^[a-z0-9-]+$/.test(w.provider ?? "")) throw new Error(`webhook provider ${w.provider}`);
    if (!Array.isArray(w.methods) || w.methods.length === 0)
      throw new Error(`${w.provider}: methods`);
    for (const m of w.methods)
      if (!["GET", "POST"].includes(m)) throw new Error(`${w.provider}: method ${m}`);
    if (!["exact", "prefix"].includes(w.match)) throw new Error(`${w.provider}: match`);
    if (!/^\/[A-Za-z0-9/_-]+$/.test(w.path ?? ""))
      throw new Error(`${w.provider}: path ${w.path} must be a plain absolute path`);
    if (w.match === "exact" && w.path.endsWith("/"))
      throw new Error(`${w.provider}: an exact path has no trailing slash`);
    // A prefix opens everything under it: it must be the provider's own folder, at least three segments
    // deep, never a whole service (`/webhooks/` would open the staff webhook endpoints API).
    if (w.match === "prefix" && (!w.path.endsWith("/") || w.path.split("/").length < 5))
      throw new Error(`${w.provider}: a prefix ends with / and is at least three segments deep`);
    if (!/^services\/[a-z0-9/_.-]+\.ts$/.test(w.endpoint ?? ""))
      throw new Error(`${w.provider}: endpoint must name the service file that serves ${w.path}`);
  }
}

const set = (items) => `{${items.map((x) => JSON.stringify(x)).join(" ")}}`;

/**
 * The webhook requests of a zone: on one of the zone's API hosts, one of the providers' methods and paths.
 * Null when the zone carries no API (`academorix.site`: academy websites only).
 *
 * @param config - the parsed waf.json.
 * @param zoneName - the zone.
 * @param edgeGuard - the parsed edge-guard.json.
 */
export function webhookExpression(config, zoneName, edgeGuard = loadEdgeGuard()) {
  const hosts = config.zones[zoneName].environments.flatMap(
    (env) => edgeGuard.environments[env].api,
  );
  if (hosts.length === 0) return null;
  const one = (w) => {
    const path =
      w.match === "exact"
        ? `http.request.uri.path in ${set([w.path, `${w.path}/`])}`
        : `starts_with(http.request.uri.path, ${JSON.stringify(w.path)})`;
    return `(http.request.method in ${set(w.methods)} and ${path})`;
  };
  return `http.host in ${set([...new Set(hosts)])} and (${config.webhooks.map(one).join(" or ")})`;
}

/**
 * The rules of one zone, per phase.
 *
 * Custom rules phase: the webhook skip (first in the phase, see {@link mergeFirst}). Managed rules phase: the
 * Cloudflare Managed Ruleset and the OWASP Core Ruleset over the whole zone. `off` writes every rule disabled;
 * `log` runs both rulesets with every match recorded in Security > Events and nothing refused (the OWASP
 * anomaly rule logs); `block` runs them with Cloudflare's default actions and the anomaly rule blocking at the
 * threshold. The skip rule is enabled in `log` and `block`, so the 24 hours of `log` already prove it.
 *
 * @param zoneName - `academorix.com`, `academorix.online` or `academorix.site`.
 * @param config - the parsed waf.json (checked here).
 * @param edgeGuard - the parsed edge-guard.json.
 * @returns `{ http_request_firewall_custom: Rule[], http_request_firewall_managed: Rule[] }`.
 */
export function desiredRules(zoneName, config = loadConfig(), edgeGuard = loadEdgeGuard()) {
  checkConfig(config, edgeGuard);
  const zone = config.zones[zoneName];
  if (!zone) throw new Error(`zone must be one of ${Object.keys(config.zones).join(", ")}`);
  const ref = (name) => refPrefix(zone.key) + name;
  const enabled = zone.mode !== "off";
  const log = zone.mode === "log";

  const hooks = webhookExpression(config, zoneName, edgeGuard);
  const custom = hooks
    ? [
        {
          ref: ref("skip-webhooks"),
          description: `waf ${zoneName}: signed provider webhooks (${[...new Set(config.webhooks.map((w) => w.provider))].join(", ")}) skip the edge`,
          expression: hooks,
          action: "skip",
          action_parameters: SKIP,
          logging: { enabled: true },
          enabled,
        },
      ]
    : [];

  const paranoia = config.owasp.paranoiaLevel;
  const managed = [
    {
      ref: ref("cloudflare-managed"),
      description: `waf ${zoneName}: Cloudflare Managed Ruleset (${zone.mode})`,
      expression: "true",
      action: "execute",
      action_parameters: {
        id: CLOUDFLARE_MANAGED,
        ...(log ? { overrides: { action: "log" } } : {}),
      },
      enabled,
    },
    {
      ref: ref("owasp"),
      description: `waf ${zoneName}: OWASP Core Ruleset, paranoia ${paranoia}, threshold ${config.owasp.scoreThreshold} (${zone.mode})`,
      expression: "true",
      action: "execute",
      action_parameters: {
        id: OWASP_CORE,
        overrides: {
          categories: [2, 3, 4]
            .filter((level) => level > paranoia)
            .map((level) => ({ category: `paranoia-level-${level}`, enabled: false })),
          rules: [
            {
              id: OWASP_ANOMALY_RULE,
              action: log ? "log" : "block",
              score_threshold: config.owasp.scoreThreshold,
            },
          ],
        },
      },
      enabled,
    },
  ];

  return { http_request_firewall_custom: custom, http_request_firewall_managed: managed };
}

/**
 * Existing phase rules with ours replaced, ours FIRST: a skip rule only skips what comes after it. Every other
 * rule keeps its identity and its order. (The edge guard and the API WAF append theirs after the rules already
 * there, so a later apply of either keeps this skip first.)
 *
 * @param existing - the phase entry point's current rules.
 * @param ours - this zone's desired rules for the phase.
 * @param prefix - {@link refPrefix} of the zone.
 */
export function mergeFirst(existing, ours, prefix) {
  const kept = existing
    .filter((r) => !(r.ref ?? "").startsWith(prefix))
    .map(({ version: _v, last_updated: _l, ...rest }) => rest);
  return [...ours, ...kept];
}

/**
 * What an apply would change in one phase: {@link diffRules}, plus `moveFirst` when the custom phase's skip
 * rule exists but is not the first rule.
 */
export function diffPhase(phase, existing, ours, prefix) {
  const d = diffRules(existing, ours, prefix);
  const moveFirst =
    phase === "http_request_firewall_custom" &&
    ours.length > 0 &&
    d.add.length === 0 &&
    existing[0]?.ref !== ours[0].ref;
  return { ...d, moveFirst };
}

/** One line on standard output (the dry run, the diff). Never a token. */
const say = (line) => process.stdout.write(`${line}\n`);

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

/**
 * Refuse a zone whose plan cannot hold these rules: the `log` action and the managed rulesets' overrides
 * are Enterprise features.
 *
 * @param zone - the zone object from `GET /zones?name=`.
 */
export function checkZonePlan(zone) {
  const plan = zone?.plan?.legacy_id ?? zone?.plan?.name ?? "unknown";
  if (!/enterprise/i.test(String(plan)))
    throw new Error(
      `zone ${zone?.name}: plan ${plan}; the WAF wave needs an Enterprise zone (log action, ruleset overrides)`,
    );
}

async function main(argv) {
  const zoneName = argv[0];
  const apply = argv.includes("--apply");
  const diff = argv.includes("--diff");
  const config = loadConfig();
  const rules = desiredRules(zoneName, config);
  const prefix = refPrefix(config.zones[zoneName].key);

  if (!apply && !diff) {
    say(JSON.stringify(rules, null, 2));
    say(
      `\nDry run: ${zoneName}, mode ${config.zones[zoneName].mode}. --diff (read only) or --apply need CLOUDFLARE_API_TOKEN.`,
    );
    return;
  }
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error("CLOUDFLARE_API_TOKEN is not set");

  const zone = (await cf(token, `/zones?name=${encodeURIComponent(zoneName)}`))?.[0];
  if (!zone?.id) throw new Error(`zone ${zoneName} not visible to this token`);
  checkZonePlan(zone);

  for (const phase of PHASES) {
    const at = `/zones/${zone.id}/rulesets/phases/${phase}/entrypoint`;
    const existing = (await cf(token, at))?.rules ?? [];
    const d = diffPhase(phase, existing, rules[phase], prefix);
    say(
      `${phase}: add ${d.add.length}, change ${d.change.length}, remove ${d.remove.length}, others kept ${d.othersKept}${d.moveFirst ? ", skip moved first" : ""}`,
    );
    for (const [what, refs] of [
      ["+", d.add],
      ["~", d.change],
      ["-", d.remove],
    ])
      for (const r of refs) say(`  ${what} ${r}`);
    const changes = d.add.length + d.change.length + d.remove.length;
    if (!apply || (changes === 0 && !d.moveFirst)) continue;
    const next =
      phase === "http_request_firewall_custom"
        ? mergeFirst(existing, rules[phase], prefix)
        : mergeRules(existing, rules[phase], prefix);
    await cf(token, at, { method: "PUT", body: JSON.stringify({ rules: next }) });
    say(`  written`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
