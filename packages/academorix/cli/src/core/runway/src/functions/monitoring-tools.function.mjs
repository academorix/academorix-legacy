// The monitoring plan against the live tools (ADR 0084 section 12.3, ACA-3026): the HTTP client, the reads of
// Better Stack and Sentry, the diff, and the writes apply would make. Used by
// packages/academorix/cli/src/core/scripts/monitoring/reconcile.script.mjs (read-only) and apply.script.mjs (the
// separate, explicit write).
//
// The client is read-only unless the caller asks for writes: a read-only client throws on any method other than GET
// before it sends anything (the unit test proves it). Tokens come from the caller (the environment); this module never
// prints, stores or returns one, and never prints a heartbeat URL.

import { MONITORING_ENVS } from "./monitoring.function.mjs";

export const BETTER_STACK_API = "https://uptime.betterstack.com/api/v2";
export const SENTRY_DEFAULT_URL = "https://sentry.io";

/**
 * The alert policy every monitor gets (the CTO's ACA-8 decision, infra/platform/config/betterstack.json
 * `alertPolicy`): a failure confirmed from 2+ regions; the routing comes from the monitor's severity.
 */
export const ALERT_POLICY = {
  regions: ["eu", "us", "as", "au"],
  request_timeout: 30,
  recovery_period: 180,
  confirmation_period: 60,
};

/**
 * An HTTP client. `authorization` is the header value (never logged). With `readOnly` (the default) every method
 * other than GET throws before `fetchImpl` is called.
 */
export function createClient({
  fetchImpl = globalThis.fetch,
  authorization,
  readOnly = true,
} = {}) {
  async function request(method, url, body) {
    const m = String(method).toUpperCase();
    if (readOnly && m !== "GET")
      throw new Error(`read-only client: ${m} ${url.replace(/\?.*$/, "")} refused before sending`);
    const res = await fetchImpl(url, {
      method: m,
      headers: {
        ...(authorization ? { authorization } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${m} ${url.replace(/\?.*$/, "")}: ${res.status}`);
    return { json: text ? JSON.parse(text) : {}, link: res.headers?.get?.("link") ?? null };
  }
  return { request, readOnly };
}

/** Every item of a Better Stack list (it pages with `pagination.next`). */
export async function betterStackList(client, path) {
  const out = [];
  let next = `${BETTER_STACK_API}${path}?per_page=250`;
  while (next) {
    const { json } = await client.request("GET", next);
    out.push(...(json.data ?? []));
    next = json.pagination?.next ?? null;
  }
  return out;
}

/** Every item of a Sentry list (it pages with a `Link` header whose next cursor says results="true"). */
export async function sentryList(client, url) {
  const out = [];
  let next = url;
  while (next) {
    const { json, link } = await client.request("GET", next);
    out.push(...(Array.isArray(json) ? json : []));
    const m = link && /<([^>]+)>;\s*rel="next";\s*results="true"/.exec(link);
    next = m ? m[1] : null;
  }
  return out;
}

/** The Better Stack monitor attributes the plan wants for one monitor. */
export function monitorAttributes(m) {
  const routes = new Set(m.routing ?? []);
  return {
    url: m.url,
    pronounceable_name: m.name,
    monitor_type: m.check,
    check_frequency: m.interval,
    ...(m.check === "keyword" ? { required_keyword: m.keyword } : {}),
    ...(m.check === "expected_status_code" ? { expected_status_codes: m.expect } : {}),
    ...ALERT_POLICY,
    call: routes.has("betterstack:call"),
    email: routes.has("betterstack:email"),
    push: routes.has("betterstack:push"),
    sms: false,
    // `maintenance` is a paused monitor (production until the cutover runbook's step E3); active otherwise.
    paused: m.state === "maintenance",
  };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The attributes of `want` that `have` (a live item's attributes) does not match. */
function changes(want, have) {
  const out = {};
  for (const [k, v] of Object.entries(want))
    if (k !== "url" && have?.[k] !== undefined && !same(v, have[k])) out[k] = v;
  return out;
}

/**
 * The Better Stack part of the diff for the environments in `envs`: monitors matched by URL, heartbeats by name.
 * `live` is { monitors, heartbeats } as Better Stack lists them ({ id, attributes }).
 */
export function diffBetterStack(plan, live, envs = MONITORING_ENVS) {
  const out = { monitors: [], heartbeats: [], unmanaged: { monitors: [], heartbeats: [] } };
  const planUrls = new Set();
  const planBeats = new Set();
  for (const env of MONITORING_ENVS) {
    for (const m of plan.environments[env].monitors) planUrls.add(m.url);
    for (const h of plan.environments[env].heartbeats) planBeats.add(h.name);
  }
  for (const env of envs) {
    for (const m of plan.environments[env].monitors) {
      const have = live.monitors.find((x) => x.attributes?.url === m.url);
      const want = monitorAttributes(m);
      if (!have) out.monitors.push({ env, key: m.key, url: m.url, state: "missing", want });
      else {
        const c = changes(want, have.attributes);
        out.monitors.push({
          env,
          key: m.key,
          url: m.url,
          id: have.id,
          state: Object.keys(c).length ? "changed" : "ok",
          ...(Object.keys(c).length ? { change: c } : {}),
        });
      }
    }
    for (const h of plan.environments[env].heartbeats) {
      const have = live.heartbeats.find((x) => x.attributes?.name === h.name);
      const want = { name: h.name, period: h.period, grace: h.grace };
      if (!have)
        out.heartbeats.push({
          env,
          cron: h.cron,
          name: h.name,
          secret: h.secret,
          state: "missing",
          want,
        });
      else {
        const c = changes(want, have.attributes);
        out.heartbeats.push({
          env,
          cron: h.cron,
          name: h.name,
          secret: h.secret,
          id: have.id,
          state: Object.keys(c).length ? "changed" : "ok",
          ...(Object.keys(c).length ? { change: c } : {}),
        });
      }
    }
  }
  for (const x of live.monitors)
    if (!planUrls.has(x.attributes?.url))
      out.unmanaged.monitors.push({ id: x.id, name: x.attributes?.pronounceable_name ?? "" });
  for (const x of live.heartbeats)
    if (!planBeats.has(x.attributes?.name))
      out.unmanaged.heartbeats.push({ id: x.id, name: x.attributes?.name ?? "" });
  return out;
}

/** The Sentry part of the diff: projects by slug, and whether each has at least one alert rule. */
export function diffSentry(plan, live) {
  const out = { projects: [], unmanaged: [] };
  const want = new Set(plan.sentry.map((s) => s.project));
  for (const s of plan.sentry) {
    const have = live.projects.find((p) => p.slug === s.project);
    if (!have) out.projects.push({ project: s.project, unit: s.unit, state: "missing" });
    else {
      const rules = live.rules[s.project];
      out.projects.push({
        project: s.project,
        unit: s.unit,
        state:
          rules === undefined ? "ok (alert rules not read)" : rules > 0 ? "ok" : "no alert rule",
        ...(rules === undefined ? {} : { alertRules: rules }),
      });
    }
  }
  for (const p of live.projects) if (!want.has(p.slug)) out.unmanaged.push(p.slug);
  return out;
}

/** The plain-text lines of a diff. */
export function diffLines({ betterStack, sentry }) {
  const lines = [];
  if (betterStack.error) lines.push(`Better Stack: not read (${betterStack.error})`);
  else {
    for (const m of betterStack.monitors)
      lines.push(
        `Better Stack monitor ${m.env}/${m.key} ${m.url}: ${m.state}${m.change ? ` (${Object.keys(m.change).join(", ")})` : ""}`,
      );
    for (const h of betterStack.heartbeats)
      lines.push(
        `Better Stack heartbeat ${h.env}/${h.cron} "${h.name}" (secret ${h.secret}): ${h.state}${h.change ? ` (${Object.keys(h.change).join(", ")})` : ""}`,
      );
    for (const u of betterStack.unmanaged.monitors)
      lines.push(
        `Better Stack monitor ${u.id} "${u.name}": unmanaged (in Better Stack, not in the plan)`,
      );
    for (const u of betterStack.unmanaged.heartbeats)
      lines.push(
        `Better Stack heartbeat ${u.id} "${u.name}": unmanaged (in Better Stack, not in the plan)`,
      );
  }
  if (sentry.error) lines.push(`Sentry: not read (${sentry.error})`);
  else {
    for (const p of sentry.projects)
      lines.push(`Sentry project ${p.project} (${p.unit}): ${p.state}`);
    for (const u of sentry.unmanaged)
      lines.push(`Sentry project ${u}: unmanaged (in Sentry, not in the plan)`);
  }
  return lines;
}

/** How many entries of a diff are not "ok" (missing, changed, no alert rule, unmanaged). */
export function driftCount({ betterStack, sentry }) {
  let n = 0;
  if (!betterStack.error)
    n +=
      betterStack.monitors.filter((m) => m.state !== "ok").length +
      betterStack.heartbeats.filter((h) => h.state !== "ok").length +
      betterStack.unmanaged.monitors.length +
      betterStack.unmanaged.heartbeats.length;
  if (!sentry.error)
    n += sentry.projects.filter((p) => !p.state.startsWith("ok")).length + sentry.unmanaged.length;
  return n;
}
