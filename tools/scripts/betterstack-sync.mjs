#!/usr/bin/env node
// Create / update the Better Stack uptime monitors and the public status page from
// tools/scripts/betterstack.config.json (backlog 1.2). A HUMAN runs it, once at launch and after a
// config change; it is idempotent. Dry run by default: it prints what it would do and changes nothing.
//
//   BETTERSTACK_API_TOKEN=… node tools/scripts/betterstack-sync.mjs            # plan only
//   BETTERSTACK_API_TOKEN=… node tools/scripts/betterstack-sync.mjs --apply    # do it
//   … --apply --env prod            only the prod monitors (default: all environments)
//   … --apply --force               PATCH every managed field, even those the API does not echo back
//   … --apply --no-status-page      monitors only
//   … --apply --skip-policy         do not attach an escalation policy (before the on-call rota exists)
//
// The token is an Uptime API token (Better Stack → Settings → API tokens), kept in the environment
// only: never written to a file, never printed. It never deletes: a monitor it does not manage is
// reported and left alone. Monitors are matched by their name ("Academorix prod · Landing").
//
// What stays manual (people and money, not code): the on-call calendar and its members, the
// escalation policy named in the config, phone numbers, the status page's DNS record and logo.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

export const CONFIG_PATH = join(here, "betterstack.config.json");
export const loadConfig = (path = CONFIG_PATH) => JSON.parse(readFileSync(path, "utf8"));

// --- desired state ----------------------------------------------------------------------------

/** The name a monitor carries in Better Stack, and the key its plan row is matched on. */
export const monitorName = (config, env, monitor) =>
  `${config.namePrefix} ${env} · ${monitor.label}`;

/** Request body for one monitor in one environment (without `policy_id`, which needs a lookup). */
export function desiredMonitor(config, env, monitor) {
  const base = config.environments[env];
  if (!base) throw new Error(`unknown environment: ${env}`);
  const url = monitor.urls[env];
  if (!url) throw new Error(`monitor ${monitor.key} has no ${env} url`);
  const body = {
    ...base.defaults,
    monitor_type: monitor.monitor_type,
    url,
    pronounceable_name: monitorName(config, env, monitor),
  };
  if (monitor.required_keyword) body.required_keyword = monitor.required_keyword;
  return body;
}

/** Every monitor this config manages, with the environment and monitor it came from. */
export function desiredMonitors(config, onlyEnv) {
  const out = [];
  for (const env of Object.keys(config.environments)) {
    if (onlyEnv && env !== onlyEnv) continue;
    for (const monitor of config.monitors) {
      out.push({ env, monitor, body: desiredMonitor(config, env, monitor) });
    }
  }
  return out;
}

// --- comparison -------------------------------------------------------------------------------

const norm = (v) => {
  if (Array.isArray(v))
    return JSON.stringify(
      [...v]
        .map((item) => (item && typeof item === "object" ? JSON.stringify(item) : String(item)))
        .sort(),
    );
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v.toLowerCase();
  return String(v);
};

/**
 * Fields of `desired` that differ from what Better Stack returned. A field the API response does not
 * echo (it omits some, such as `push` and `confirmation_period`) cannot be compared, so it is only
 * sent on create or with `--force`.
 */
export function changedFields(desired, existingAttributes, { force = false } = {}) {
  const changed = {};
  for (const [key, value] of Object.entries(desired)) {
    const known = Object.prototype.hasOwnProperty.call(existingAttributes, key);
    if (!known) {
      if (force) changed[key] = value;
      continue;
    }
    if (norm(existingAttributes[key]) !== norm(value)) changed[key] = value;
  }
  return changed;
}

/**
 * The plan for monitors: one row per desired monitor (`create` / `update` / `ok`), plus the
 * Better Stack monitors this config does not manage (`unmanaged`, reported only).
 */
export function planMonitors(wanted, existing, { force = false } = {}) {
  const byName = new Map(existing.map((m) => [m.attributes.pronounceable_name, m]));
  const rows = wanted.map(({ body }) => {
    const found = byName.get(body.pronounceable_name);
    if (!found) return { kind: "create", name: body.pronounceable_name, body };
    const changes = changedFields(body, found.attributes, { force });
    return Object.keys(changes).length
      ? { kind: "update", name: body.pronounceable_name, id: found.id, changes }
      : { kind: "ok", name: body.pronounceable_name, id: found.id };
  });
  const managed = new Set(wanted.map((w) => w.body.pronounceable_name));
  const unmanaged = existing
    .map((m) => m.attributes.pronounceable_name)
    .filter((n) => !managed.has(n));
  return { rows, unmanaged };
}

/** Status page resources still to add: monitors in the config that are not on the page yet. */
export function missingResources(config, monitorIdsByKey, existingResources) {
  const onPage = new Set(
    existingResources
      .filter((r) => r.attributes.resource_type === "Monitor")
      .map((r) => String(r.attributes.resource_id)),
  );
  return config.statusPage.resources
    .map((r, position) => ({ ...r, position, id: monitorIdsByKey[r.monitor] }))
    .filter((r) => r.id && !onPage.has(String(r.id)));
}

/** Problems in the config itself (so a typo is caught before any API call). */
export function validateConfig(config) {
  const problems = [];
  const keys = new Set();
  for (const m of config.monitors) {
    if (keys.has(m.key)) problems.push(`duplicate monitor key ${m.key}`);
    keys.add(m.key);
    if (m.monitor_type === "keyword" && !m.required_keyword)
      problems.push(`monitor ${m.key} is a keyword monitor without required_keyword`);
    for (const env of Object.keys(config.environments)) {
      const url = m.urls[env];
      if (!url) problems.push(`monitor ${m.key} has no ${env} url`);
      else if (!url.startsWith("https://"))
        problems.push(`monitor ${m.key} ${env} url is not https`);
    }
  }
  for (const [env, e] of Object.entries(config.environments)) {
    const d = e.defaults;
    if (d.request_timeout > d.check_frequency)
      problems.push(`${env}: request_timeout must not exceed check_frequency`);
    if ((d.regions ?? []).length < 2) problems.push(`${env}: use at least two regions`);
  }
  if (!config.environments.prod?.escalationPolicy)
    problems.push("prod needs an escalationPolicy name (the on-call policy)");
  for (const r of config.statusPage.resources)
    if (!keys.has(r.monitor))
      problems.push(`status page resource names unknown monitor ${r.monitor}`);
  return problems;
}

/** Better Stack documents some create responses wrapped in `data` and some bare: accept both. */
export const unwrap = (response) => response?.data ?? response;

// --- Better Stack API -------------------------------------------------------------------------

export class BetterStack {
  constructor({ base, token, fetchImpl = fetch }) {
    this.base = base.replace(/\/$/, "");
    this.token = token;
    this.fetch = fetchImpl;
  }

  async call(method, path, body) {
    const url = path.startsWith("http") ? path : `${this.base}${path}`;
    const res = await this.fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* non-JSON error page */
    }
    if (!res.ok) {
      const detail = json?.errors ? JSON.stringify(json.errors) : text.slice(0, 300);
      throw new Error(`${method} ${path} → ${res.status} ${detail}`);
    }
    return json;
  }

  /** Every page of a list endpoint. */
  async list(path) {
    const all = [];
    let next = path;
    while (next) {
      const page = await this.call("GET", next);
      all.push(...(page?.data ?? []));
      next = page?.pagination?.next ?? null;
    }
    return all;
  }
}

// --- run --------------------------------------------------------------------------------------

function parseArgs(argv) {
  const args = { apply: false, force: false, statusPage: true, skipPolicy: false, env: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--apply") args.apply = true;
    else if (a === "--force") args.force = true;
    else if (a === "--no-status-page") args.statusPage = false;
    else if (a === "--skip-policy") args.skipPolicy = true;
    else if (a === "--env") args.env = argv[++i];
    else throw new Error(`unknown argument: ${a}`);
  }
  return args;
}

export async function run(argv, env = process.env, log = console.log) {
  const args = parseArgs(argv);
  const config = loadConfig();
  const problems = validateConfig(config);
  if (problems.length) throw new Error(`config problems:\n- ${problems.join("\n- ")}`);
  if (args.env && !config.environments[args.env]) throw new Error(`unknown --env ${args.env}`);

  const token = env.BETTERSTACK_API_TOKEN;
  if (!token)
    throw new Error("BETTERSTACK_API_TOKEN is not set (Better Stack → Settings → API tokens)");
  const api = new BetterStack({ base: env.BETTERSTACK_API_URL || config.apiBase, token });

  log(args.apply ? "APPLY" : "DRY RUN (nothing is changed; add --apply)");

  // Escalation policies are matched by name; the policy itself (and the on-call calendar behind it)
  // is created by a human in the Better Stack UI.
  const policyIds = {};
  if (!args.skipPolicy) {
    const policies = await api.list("/api/v3/policies");
    for (const [e, cfg] of Object.entries(config.environments)) {
      if (!cfg.escalationPolicy || (args.env && args.env !== e)) continue;
      const found = policies.find((p) => p.attributes.name === cfg.escalationPolicy);
      if (found) policyIds[e] = String(found.id);
      else
        throw new Error(
          `escalation policy "${cfg.escalationPolicy}" does not exist yet: create it in Better Stack ` +
            `(On-call → Escalation policies; docs/runbooks/incident.md section 1) or pass --skip-policy`,
        );
    }
  }

  const wanted = desiredMonitors(config, args.env).map((w) => ({
    ...w,
    body: policyIds[w.env] ? { ...w.body, policy_id: policyIds[w.env] } : w.body,
  }));
  const existing = await api.list("/api/v2/monitors");
  const { rows, unmanaged } = planMonitors(wanted, existing, { force: args.force });

  const idsByKey = {};
  for (const row of rows) {
    const label = { create: "create", update: "update", ok: "ok    " }[row.kind];
    const extra = row.kind === "update" ? `  (${Object.keys(row.changes).join(", ")})` : "";
    log(`monitor ${label} ${row.name}${extra}`);
    if (!args.apply) continue;
    if (row.kind === "create")
      row.id = unwrap(await api.call("POST", "/api/v2/monitors", row.body)).id;
    else if (row.kind === "update")
      await api.call("PATCH", `/api/v2/monitors/${row.id}`, row.changes);
  }
  rows.forEach((row, i) => {
    if (wanted[i].env === config.statusPage.environment) idsByKey[wanted[i].monitor.key] = row.id;
  });
  for (const n of unmanaged) log(`monitor left alone (not in the config): ${n}`);

  if (args.statusPage && (!args.env || args.env === config.statusPage.environment)) {
    await syncStatusPage(api, config, idsByKey, args, log);
  }
  if (!args.apply) log("dry run complete");
}

async function syncStatusPage(api, config, idsByKey, args, log) {
  const sp = config.statusPage;
  const pages = await api.list("/api/v2/status-pages");
  let page = pages.find(
    (p) =>
      p.attributes.custom_domain === sp.customDomain || p.attributes.subdomain === sp.subdomain,
  );
  const wantedAttrs = { ...sp.attributes, subdomain: sp.subdomain, custom_domain: sp.customDomain };
  if (!page) {
    log(`status page create ${sp.customDomain}`);
    if (args.apply) page = unwrap(await api.call("POST", "/api/v2/status-pages", wantedAttrs));
  } else {
    const changes = changedFields(wantedAttrs, page.attributes, { force: args.force });
    log(
      Object.keys(changes).length
        ? `status page update ${sp.customDomain}  (${Object.keys(changes).join(", ")})`
        : `status page ok     ${sp.customDomain}`,
    );
    if (args.apply && Object.keys(changes).length)
      await api.call("PATCH", `/api/v2/status-pages/${page.id}`, changes);
  }
  if (!page) return; // dry run on a page that does not exist yet

  const existing = await api.list(`/api/v2/status-pages/${page.id}/resources`);
  const missing = missingResources(config, idsByKey, existing);
  for (const r of missing) {
    log(`status page resource add ${r.public_name}`);
    if (args.apply)
      await api.call("POST", `/api/v2/status-pages/${page.id}/resources`, {
        resource_id: String(r.id),
        resource_type: "Monitor",
        public_name: r.public_name,
        widget_type: r.widget_type,
        position: r.position,
      });
  }
  if (!missing.length) log("status page resources ok");
  log(
    `DNS (human, once): in Cloudflare add CNAME ${sp.customDomain} → the target shown in Better Stack ` +
      `(status page → Custom domain), DNS only (grey cloud)`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run(process.argv.slice(2)).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
