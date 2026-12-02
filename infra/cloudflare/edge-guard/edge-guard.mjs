#!/usr/bin/env node
/**
 * Edge guard: Cloudflare rate limits and bot rules on the auth and public AI paths, as code (ACA-2952 f2;
 * the Enterprise build, ACA-2981: every environment in `log` first, the OAuth endpoints on the sign-in host,
 * and the Bot Management score on sign-up, written only while `botScore.enabled`: off, the zones have no Bot
 * Management entitlement).
 *
 * The rules are built from `edge-guard.json` (the thresholds, the hosts, the switch per environment) and
 * written into the zone's two rule phases next to every other rule there: only rules whose `ref` starts
 * with `academorix-edge-guard--<env>--` are ours, exactly as `packages/academorix/cli/src/core/scripts/api/api-waf.script.mjs` keeps its own
 * (whose `mergeRules` this reuses). Terraform is not used for these phases on purpose: a zone has ONE
 * entry-point ruleset per phase, `academorix.com` carries staging AND production and the row 7.7 API WAF
 * rules, and a Terraform `cloudflare_ruleset` would own (and delete) every rule it does not list.
 *
 *   node infra/cloudflare/edge-guard/edge-guard.mjs prod              # print the rules (no network)
 *   CLOUDFLARE_API_TOKEN=… node infra/cloudflare/edge-guard/edge-guard.mjs prod --diff     # read only
 *   CLOUDFLARE_API_TOKEN=… node infra/cloudflare/edge-guard/edge-guard.mjs prod --apply
 *
 * A HUMAN (the CTO) runs `--diff` and `--apply`; box agents never do. The token comes from the environment
 * only and is never printed; its one job is Zone > Zone WAF > Edit plus Zone > Zone > Read on
 * `academorix.com` and `academorix.online` (infra/cloudflare/README.md, "Token scopes"). The f6 WAF script
 * (`../waf/waf.mjs`) puts its webhook skip rule first in the custom rules phase; this script's merge keeps
 * every other rule in place, so the skip stays first.
 *
 * Nothing personal is stored: a rule holds hosts, paths and numbers. Cloudflare counts requests per
 * client address per data centre in transit, as its proxy and firewall already do.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { mergeRules } from "../../../packages/academorix/cli/src/core/scripts/api/api-waf.script.mjs";

/** The three switch positions of an environment (`modes` in edge-guard.json). */
export const MODES = ["off", "log", "enforce"];

/**
 * The host kinds of an environment: the API, the sign-in host (the console Worker on `auth.`, which forwards
 * the OAuth endpoints to the API: `apps/academorix/console/src/worker/oauth-proxy.ts`), the landing and the
 * Help Centre. A group names one kind in `on`.
 */
export const HOST_KINDS = ["api", "auth", "landing", "help"];

/** Rate-limit periods Cloudflare accepts on an Enterprise zone, in seconds. */
export const PERIODS = [10, 60, 120, 300, 600, 3600];

/** Block durations (`mitigation_timeout`) Cloudflare accepts on an Enterprise zone, in seconds. */
export const BLOCK_FOR = [10, 60, 120, 300, 600, 3600, 86400];

/** The phases this script writes; every other phase is never read or touched. */
export const PHASES = ["http_ratelimit", "http_request_firewall_custom"];

/**
 * The body Cloudflare answers a rate-limited request with: the API's own 429 shape
 * (`services/platform/service-kit/rate-limit.ts` `rateLimitedResponse`), so a client that can read it shows the same copy.
 */
export const RATE_LIMITED_BODY = JSON.stringify({
  code: "resource_exhausted",
  message: "too many attempts; try again later",
  details: { fields: [{ field: "code", message: "rate_limited" }] },
});

/** The body of a request refused by a bot rule. It names no rule and no reason. */
export const REFUSED_BODY = JSON.stringify({
  code: "permission_denied",
  message: "this request was refused",
});

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Read the thresholds file.
 *
 * @param path - the JSON file; defaults to `edge-guard.json` next to this script.
 * @returns the parsed configuration (checked by {@link checkConfig} before any rule is built).
 */
export function loadConfig(path = join(here, "edge-guard.json")) {
  return JSON.parse(readFileSync(path, "utf8"));
}

/**
 * The `ref` prefix of one environment's rules. The double dash keeps `staging` from matching
 * `staging-aws` (a plain `-<env>-` prefix would).
 *
 * @param env - `staging`, `staging-aws` or `prod`.
 */
export const refPrefix = (env) => `academorix-edge-guard--${env}--`;

/**
 * Refuse a configuration Cloudflare would refuse or that would guard nothing.
 *
 * @param config - the parsed edge-guard.json.
 * @throws Error naming the first problem.
 */
export function checkConfig(config) {
  const envs = Object.keys(config.environments ?? {});
  if (envs.length === 0) throw new Error("no environments");
  for (const env of envs) {
    const mode = config.modes?.[env];
    if (!MODES.includes(mode)) throw new Error(`modes.${env} must be one of ${MODES.join(", ")}`);
    const e = config.environments[env];
    if (!/^[a-z0-9.-]+$/.test(e.zone ?? "")) throw new Error(`${env}: zone`);
    for (const kind of HOST_KINDS) {
      const hosts = e[kind] ?? [];
      if (hosts.length === 0) throw new Error(`${env}: no ${kind} host`);
      for (const h of hosts)
        if (h !== e.zone && !h.endsWith(`.${e.zone}`))
          throw new Error(`${env}: ${h} is not on the zone ${e.zone}`);
    }
  }
  for (const [name, g] of Object.entries(config.groups ?? {})) {
    if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`group name ${name}`);
    if (!HOST_KINDS.includes(g.on)) throw new Error(`${name}: on`);
    if (g.bots !== undefined && typeof g.bots !== "boolean") throw new Error(`${name}: bots`);
    if (!Array.isArray(g.paths) || g.paths.length === 0) throw new Error(`${name}: no paths`);
    for (const p of g.paths)
      if (!/^\/[A-Za-z0-9/_-]+$/.test(p) || p.endsWith("/"))
        throw new Error(
          `${name}: path ${p} must be a plain absolute path without a trailing slash`,
        );
    if (!Number.isInteger(g.requests) || g.requests < 1) throw new Error(`${name}: requests`);
    if (!PERIODS.includes(g.period)) throw new Error(`${name}: period must be one of ${PERIODS}`);
    if (!BLOCK_FOR.includes(g.blockFor))
      throw new Error(`${name}: blockFor must be one of ${BLOCK_FOR}`);
  }
  const b = config.botScore ?? {};
  if (typeof b.enabled !== "boolean") throw new Error("botScore.enabled");
  if (!Number.isInteger(b.below) || b.below < 2 || b.below > 30)
    throw new Error("botScore.below must be 2 to 30 (1 = automated, 2-29 = likely automated)");
  if (b.groups !== undefined) {
    if (!Array.isArray(b.groups) || b.groups.length === 0)
      throw new Error(
        "botScore.groups: a non-empty list of group names, or left out for every group",
      );
    for (const name of b.groups) {
      const g = config.groups?.[name];
      if (!g) throw new Error(`botScore.groups: no group ${name}`);
      if (g.bots === false) throw new Error(`botScore.groups: ${name} has bots false`);
    }
  }
}

/**
 * The groups the bot rules cover: every group except one marked `bots: false` (the OAuth endpoints, which
 * the AI apps' servers call: such a server can be a verified bot, and a person never calls them).
 *
 * @param config - the parsed edge-guard.json.
 */
export function botGroups(config) {
  return Object.entries(config.groups).filter(([, g]) => g.bots !== false);
}

const set = (items) => `{${items.map((x) => JSON.stringify(x)).join(" ")}}`;

/**
 * The guarded request of a group: POST, on the group's hosts, on one of its paths (with or without a
 * trailing slash, which the routers behind accept alike).
 *
 * @param env - the environment's hosts from edge-guard.json.
 * @param group - one entry of `groups`.
 */
export function groupExpression(env, group) {
  const paths = group.paths.flatMap((p) => [p, `${p}/`]);
  return `http.request.method eq "POST" and http.host in ${set(env[group.on])} and http.request.uri.path in ${set(paths)}`;
}

/** What an enforced rule does: answer with our JSON body, never Cloudflare's HTML page. */
const blockWith = (status, content) => ({
  action: "block",
  action_parameters: {
    response: { status_code: status, content_type: "application/json", content },
  },
});

/**
 * Apply an environment's switch to one rule: `off` writes it disabled, `log` only records matches in
 * Security > Events, `enforce` refuses.
 */
function withMode(rule, enforced, mode) {
  if (mode === "log") return { ...rule, action: "log", enabled: true };
  return { ...rule, ...enforced, enabled: mode === "enforce" };
}

/**
 * The rules of one environment, per phase.
 *
 * Rate limits: one rule per group, counted per client address per data centre (`ip.src`, `cf.colo.id`).
 * Bot rules (custom rules phase), over the guarded requests of every group not marked `bots: false`: a
 * verified bot (a search crawler) never signs in or asks the AI; a request with no User-Agent is not a
 * browser or one of our apps; and, only where the zone has Bot Management (`botScore.enabled`), a bot score
 * below `botScore.below` on the groups in `botScore.groups` (sign-up; every bot group when left out).
 *
 * @param envName - `staging`, `staging-aws` or `prod`.
 * @param config - the parsed edge-guard.json (checked here).
 * @returns `{ http_ratelimit: Rule[], http_request_firewall_custom: Rule[] }`.
 */
export function desiredRules(envName, config = loadConfig()) {
  checkConfig(config);
  const env = config.environments[envName];
  if (!env)
    throw new Error(`environment must be one of ${Object.keys(config.environments).join(", ")}`);
  const mode = config.modes[envName];
  const ref = (name) => refPrefix(envName) + name;

  const ratelimit = Object.entries(config.groups).map(([name, g]) =>
    withMode(
      {
        ref: ref(`rl-${name}`),
        description: `edge guard ${envName}: ${name}, ${g.requests} POST / ${g.period} s per address`,
        expression: groupExpression(env, g),
        ratelimit: {
          characteristics: ["cf.colo.id", "ip.src"],
          period: g.period,
          requests_per_period: g.requests,
          mitigation_timeout: g.blockFor,
        },
      },
      blockWith(429, RATE_LIMITED_BODY),
      mode,
    ),
  );

  const any = (groups) => groups.map(([, g]) => `(${groupExpression(env, g)})`).join(" or ");
  const guarded = any(botGroups(config));
  const scored = any(
    botGroups(config).filter(
      ([name]) => !config.botScore.groups || config.botScore.groups.includes(name),
    ),
  );
  const bots = [
    {
      ref: ref("bot-verified"),
      description: `edge guard ${envName}: verified bots never sign in or ask the AI`,
      expression: `(${guarded}) and cf.client.bot`,
    },
    {
      ref: ref("bot-no-user-agent"),
      description: `edge guard ${envName}: no User-Agent on a guarded request`,
      expression: `(${guarded}) and http.user_agent eq ""`,
    },
  ];
  if (config.botScore.enabled)
    bots.push({
      ref: ref("bot-score"),
      description: `edge guard ${envName}: bot score below ${config.botScore.below} (${(config.botScore.groups ?? ["every group"]).join(", ")})`,
      expression: `(${scored}) and not cf.client.bot and cf.bot_management.score lt ${config.botScore.below}`,
    });

  return {
    http_ratelimit: ratelimit,
    http_request_firewall_custom: bots.map((r) => withMode(r, blockWith(403, REFUSED_BODY), mode)),
  };
}

/**
 * Whether a rule as Cloudflare returns it already says everything we want: every field we set has the
 * same value. Fields Cloudflare adds itself (id, version, defaults such as `requests_to_origin`) are not
 * a change.
 */
export function covers(actual, wanted) {
  if (Array.isArray(wanted))
    return (
      Array.isArray(actual) &&
      actual.length === wanted.length &&
      wanted.every((w, i) => covers(actual[i], w))
    );
  if (wanted && typeof wanted === "object")
    return (
      !!actual &&
      typeof actual === "object" &&
      Object.entries(wanted).every(([k, w]) => covers(actual[k], w))
    );
  return actual === wanted;
}

/**
 * What an apply would change in one phase: our rules added, changed or removed (by `ref`), and how
 * many rules of others are kept untouched.
 *
 * @param existing - the phase entry point's current rules (empty when the phase has none).
 * @param ours - this environment's desired rules for the phase.
 * @param prefix - {@link refPrefix} of the environment.
 */
export function diffRules(existing, ours, prefix) {
  const mine = new Map(
    existing.filter((r) => (r.ref ?? "").startsWith(prefix)).map((r) => [r.ref, r]),
  );
  const add = [];
  const change = [];
  for (const r of ours) {
    const now = mine.get(r.ref);
    if (!now) add.push(r.ref);
    else if (!covers(now, r)) change.push(r.ref);
    mine.delete(r.ref);
  }
  return {
    add,
    change,
    remove: [...mine.keys()],
    othersKept: existing.filter((r) => !(r.ref ?? "").startsWith(prefix)).length,
  };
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
 * Refuse a zone whose plan cannot hold these rules: the rule counts (six rate limits per environment,
 * two on `academorix.com`), the periods above 10 s and the `log` action are Enterprise features.
 *
 * @param zone - the zone object from `GET /zones?name=`.
 */
export function checkZonePlan(zone) {
  const plan = zone?.plan?.legacy_id ?? zone?.plan?.name ?? "unknown";
  if (!/enterprise/i.test(String(plan)))
    throw new Error(
      `zone ${zone?.name}: plan ${plan}; the edge guard needs an Enterprise zone (rule count, periods, log action)`,
    );
}

async function main(argv) {
  const envName = argv[0];
  const apply = argv.includes("--apply");
  const diff = argv.includes("--diff");
  const config = loadConfig();
  const rules = desiredRules(envName, config);
  const prefix = refPrefix(envName);

  if (!apply && !diff) {
    say(JSON.stringify(rules, null, 2));
    say(
      `\nDry run: ${envName}, mode ${config.modes[envName]}. --diff (read only) or --apply need CLOUDFLARE_API_TOKEN.`,
    );
    return;
  }
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error("CLOUDFLARE_API_TOKEN is not set");

  const zoneName = config.environments[envName].zone;
  const zone = (await cf(token, `/zones?name=${encodeURIComponent(zoneName)}`))?.[0];
  if (!zone?.id) throw new Error(`zone ${zoneName} not visible to this token`);
  checkZonePlan(zone);

  for (const phase of PHASES) {
    const at = `/zones/${zone.id}/rulesets/phases/${phase}/entrypoint`;
    const existing = (await cf(token, at))?.rules ?? [];
    const d = diffRules(existing, rules[phase], prefix);
    say(
      `${phase}: add ${d.add.length}, change ${d.change.length}, remove ${d.remove.length}, others kept ${d.othersKept}`,
    );
    for (const [what, refs] of [
      ["+", d.add],
      ["~", d.change],
      ["-", d.remove],
    ])
      for (const r of refs) say(`  ${what} ${r}`);
    if (!apply || d.add.length + d.change.length + d.remove.length === 0) continue;
    await cf(token, at, {
      method: "PUT",
      body: JSON.stringify({ rules: mergeRules(existing, rules[phase], prefix) }),
    });
    say(`  written`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
