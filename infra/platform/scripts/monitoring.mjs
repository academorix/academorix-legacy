// The pure part of the Better Stack monitoring config (ACA-8): load and check
// infra/platform/config/betterstack.json, turn a monitor into Better Stack Uptime API attributes,
// plan a sync against what the account holds, and judge one probe the way the monitor would.
// No network, no token: betterstack-sync.mjs and post-deploy-smoke.mjs do the I/O.
import { existsSync, readFileSync } from "node:fs";

export const CONFIG_PATH = new URL("../config/betterstack.json", import.meta.url);
const REPO_ROOT = new URL("../../../", import.meta.url);

export const ENVS = ["prod", "staging"];
export const SURFACES = ["web", "console", "api", "ops", "help", "sites"];
export const TYPES = ["status", "keyword", "expected_status_code"];
export const LOG_LEVELS = ["error", "warn"];

/** The config file, parsed. */
export function loadMonitoring(path = CONFIG_PATH) {
  return JSON.parse(readFileSync(path, "utf8"));
}

/** Every problem with the config, as sentences; empty when it is sound. */
export function validateMonitoring(cfg) {
  const errors = [];
  const p = cfg.alertPolicy ?? {};
  if (!Array.isArray(p.regions) || new Set(p.regions).size < 2)
    errors.push("alertPolicy.regions: a failure must be confirmed from at least 2 regions");
  if (!(p.confirmationPeriod > 0))
    errors.push(
      "alertPolicy.confirmationPeriod: must be above 0 so a second check confirms a failure",
    );
  const prod = p.notify?.prod ?? {};
  const staging = p.notify?.staging ?? {};
  if (prod.call !== true || prod.email !== true)
    errors.push("alertPolicy.notify.prod: production pages by phone call and email");
  if (
    staging.call !== false ||
    staging.sms !== false ||
    staging.email !== true ||
    staging.push !== true
  )
    errors.push("alertPolicy.notify.staging: staging alerts by email and push only");
  if (typeof p.onCall !== "string" || p.onCall.trim() === "")
    errors.push("alertPolicy.onCall: name the on-call person every alert pages");

  const seen = new Set();
  const urls = new Set();
  for (const m of cfg.monitors ?? []) {
    const id = `${m.env}/${m.key}`;
    if (seen.has(id)) errors.push(`${id}: duplicate key`);
    seen.add(id);
    if (urls.has(m.url)) errors.push(`${id}: duplicate url ${m.url}`);
    urls.add(m.url);
    if (!ENVS.includes(m.env)) errors.push(`${id}: env must be one of ${ENVS.join(", ")}`);
    if (!SURFACES.includes(m.surface))
      errors.push(`${id}: surface must be one of ${SURFACES.join(", ")}`);
    if (!TYPES.includes(m.type)) errors.push(`${id}: type must be one of ${TYPES.join(", ")}`);
    if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/|$)/.test(m.url ?? ""))
      errors.push(`${id}: url must be https`);
    if (!m.name) errors.push(`${id}: name is required`);
    if (m.type === "keyword" && !m.keyword) errors.push(`${id}: a keyword monitor needs keyword`);
    if (m.type === "expected_status_code" && !(m.expectedStatusCodes?.length > 0))
      errors.push(`${id}: an expected_status_code monitor needs expectedStatusCodes`);
    if (
      m.env === "staging" &&
      !/^https:\/\/(staging\.|[a-z0-9-]+\.academorix\.online\/)/.test(m.url ?? "")
    )
      errors.push(`${id}: a staging monitor must point at a staging host`);
    if (m.env === "prod" && /staging|academorix\.online/.test(m.url ?? ""))
      errors.push(`${id}: a production monitor must not point at a staging host`);
  }
  // Every production check has a staging twin (same key, surface and kind of check).
  for (const m of (cfg.monitors ?? []).filter((x) => x.env === "prod")) {
    const twin = cfg.monitors.find((x) => x.env === "staging" && x.key === m.key);
    if (!twin) errors.push(`prod/${m.key}: no staging twin`);
    else if (twin.surface !== m.surface || twin.type !== m.type)
      errors.push(
        `staging/${m.key}: the twin must have the same surface and type as prod/${m.key}`,
      );
  }
  for (const h of cfg.heartbeats ?? []) {
    if (!h.name || !(h.period > 0) || !(h.grace >= 0))
      errors.push(`heartbeat ${h.name ?? "?"}: name, period and grace`);
    if (!/^BetterStackHeartbeat[A-Z][A-Za-z]+$/.test(h.secret ?? ""))
      errors.push(`heartbeat ${h.name}: secret must name the Encore secret BetterStackHeartbeat…`);
  }
  const logSeen = new Set();
  for (const a of cfg.logAlerts ?? []) {
    const id = `log ${a.env}/${a.key}`;
    if (logSeen.has(id)) errors.push(`${id}: duplicate key`);
    logSeen.add(id);
    if (!ENVS.includes(a.env)) errors.push(`${id}: env must be one of ${ENVS.join(", ")}`);
    if (!a.name) errors.push(`${id}: name is required`);
    if (typeof a.message !== "string" || a.message.trim() === "")
      errors.push(`${id}: message must be the exact log message the alert matches`);
    if (!LOG_LEVELS.includes(a.level))
      errors.push(`${id}: level must be one of ${LOG_LEVELS.join(", ")}`);
    if (!(Number.isInteger(a.threshold) && a.threshold >= 1))
      errors.push(`${id}: threshold must be a whole number of lines, at least 1`);
    if (!(a.window > 0)) errors.push(`${id}: window must be above 0 seconds`);
    if (a.onCall !== p.onCall)
      errors.push(`${id}: onCall must name the on-call person alertPolicy.onCall names`);
    if (!/^apps\/academorix\/docs\/src\/internal\/runbooks\/[a-z0-9-]+\.md$/.test(a.runbook ?? ""))
      errors.push(`${id}: runbook must be a apps/academorix/docs/src/internal/runbooks/*.md file`);
    else if (!existsSync(new URL(a.runbook, REPO_ROOT)))
      errors.push(`${id}: runbook ${a.runbook} does not exist`);
  }
  // Every production log alert has a staging twin matching the same line.
  for (const a of (cfg.logAlerts ?? []).filter((x) => x.env === "prod")) {
    const twin = cfg.logAlerts.find((x) => x.env === "staging" && x.key === a.key);
    if (!twin) errors.push(`log prod/${a.key}: no staging twin`);
    else if (twin.message !== a.message || twin.level !== a.level || twin.onCall !== a.onCall)
      errors.push(
        `log staging/${a.key}: the twin must match the same message and level and page the same on-call`,
      );
  }
  return errors;
}

/**
 * The log alerts a person sets in Better Stack Telemetry, one environment or both, each with the
 * on-call it pages and the notification channels of its environment (alertPolicy.notify). Never
 * created by the sync.
 */
export function logAlertPlan(cfg, { env } = {}) {
  return (cfg.logAlerts ?? [])
    .filter((a) => !env || a.env === env)
    .map((a) => ({
      name: a.name,
      env: a.env,
      message: a.message,
      level: a.level,
      threshold: a.threshold,
      window: a.window,
      runbook: a.runbook,
      onCall: a.onCall,
      notify: cfg.alertPolicy.notify[a.env],
    }));
}

/** The Better Stack Uptime API attributes a monitor should have. */
export function monitorAttributes(m, policy) {
  const n = policy.notify[m.env];
  const a = {
    monitor_type: m.type,
    url: m.url,
    pronounceable_name: m.name,
    check_frequency: policy.checkFrequency,
    request_timeout: policy.requestTimeout,
    recovery_period: policy.recoveryPeriod,
    confirmation_period: policy.confirmationPeriod,
    regions: policy.regions,
    verify_ssl: true,
    follow_redirects: true,
    call: n.call,
    sms: n.sms,
    email: n.email,
    push: n.push,
  };
  if (m.type === "keyword") a.required_keyword = m.keyword;
  if (m.type === "expected_status_code") a.expected_status_codes = m.expectedStatusCodes;
  return a;
}

const norm = (v) => (Array.isArray(v) ? JSON.stringify([...v].sort()) : JSON.stringify(v ?? null));

/** The attributes of `want` that `have` doesn't match (regions and codes compare as sets). */
export function attributeChanges(want, have) {
  const out = {};
  for (const [k, v] of Object.entries(want)) if (norm(v) !== norm(have?.[k])) out[k] = v;
  return out;
}

/**
 * What a sync would do. `existing` is the account's monitors as the API lists them
 * (`{ id, attributes }`). A monitor matches by URL. Nothing is ever deleted: monitors the config
 * doesn't name come back as `unmanaged`, for a person to look at.
 */
export function planSync(cfg, existing, { env } = {}) {
  const byUrl = new Map(existing.map((e) => [e.attributes?.url, e]));
  const steps = [];
  const managed = new Set();
  for (const m of cfg.monitors) {
    if (env && m.env !== env) continue;
    const want = monitorAttributes(m, cfg.alertPolicy);
    const have = byUrl.get(m.url);
    if (!have) {
      steps.push({ action: "create", name: m.name, attributes: want });
      continue;
    }
    managed.add(have.id);
    const changes = attributeChanges(want, have.attributes);
    steps.push(
      Object.keys(changes).length
        ? { action: "update", id: have.id, name: m.name, changes }
        : { action: "ok", id: have.id, name: m.name },
    );
  }
  const unmanaged = env
    ? []
    : existing
        .filter(
          (e) =>
            !managed.has(e.id) &&
            /academorix/i.test(`${e.attributes?.url} ${e.attributes?.pronounceable_name}`),
        )
        .map((e) => ({ id: e.id, name: e.attributes?.pronounceable_name, url: e.attributes?.url }));
  return { steps, unmanaged };
}

/** Heartbeats the account lacks or holds with another period or grace (never created here). */
export function heartbeatDrift(cfg, existing) {
  const byName = new Map(existing.map((e) => [e.attributes?.name, e]));
  const out = [];
  for (const h of cfg.heartbeats ?? []) {
    const have = byName.get(h.name);
    if (!have) out.push({ name: h.name, problem: "missing" });
    else if (have.attributes.period !== h.period || have.attributes.grace !== h.grace)
      out.push({
        name: h.name,
        problem: `period/grace ${have.attributes.period}/${have.attributes.grace}, want ${h.period}/${h.grace}`,
      });
  }
  return out;
}

/** The monitors a post-deploy smoke probes: one environment, optionally some surfaces only. */
export function smokeTargets(cfg, env, surfaces) {
  if (!ENVS.includes(env)) throw new Error(`env must be one of ${ENVS.join(", ")}`);
  const only = surfaces?.length ? new Set(surfaces) : null;
  for (const s of only ?? []) if (!SURFACES.includes(s)) throw new Error(`unknown surface ${s}`);
  return cfg.monitors.filter((m) => m.env === env && (!only || only.has(m.surface)));
}

/** Why one probe fails the monitor, or null when it passes (after redirects, as the monitor does). */
export function judgeProbe(m, status, body = "") {
  if (m.type === "expected_status_code")
    return m.expectedStatusCodes.includes(status)
      ? null
      : `status ${status}, want ${m.expectedStatusCodes.join("/")}`;
  if (status < 200 || status >= 400) return `status ${status}`;
  if (m.type === "keyword" && !body.includes(m.keyword)) return `no ${m.keyword} in the answer`;
  return null;
}
