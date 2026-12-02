// Monitoring needs from runway (ADR 0084 section 12, ACA-3026; same registry idea as section 9, ACA-2962).
//
// Each runway unit declares what watches it in the optional `monitoring:` block of its own `runway.yaml`
// (schema: packages/academorix/cli/src/config/runway/runway.v2.schema.json): its health checks, one heartbeat per
// cron that must run (or `heartbeat: none` with a written reason), its Sentry project, and the severity of each
// signal (SEV1 to SEV4, apps/academorix/docs/src/internal/runbooks/incident-standard.md section 2). This module reads
// every block, checks it, and builds the generated files under `.generated/monitoring/`:
//
//   plan.json       per environment: the Better Stack monitors and heartbeats with their resolved severity and
//                   routing; the Sentry projects; every opt-out with its reason; the heartbeat secret NAMES
//   manifest.json   a version, a content hash, the owning unit of every monitor, heartbeat and project, and the
//                   count against the Better Stack free plan (keep / drop or merge)
//
// Pure: no network, no credential. `buildMonitoring` is the generator, `monitoringFindings` the runway check (rules
// O1 to O4), `budgetOf` the plan count. The reconcile and apply commands (scripts/monitoring/) do the I/O.
// Secret names only, never a value: a heartbeat URL or a DSN in a block is refused (O3).

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { stableJson } from "./edge.function.mjs";

/** The environments the plan has monitors for (the logical ones, as the edge's). */
export const MONITORING_ENVS = ["staging", "production"];

export const GENERATED_DIR = ".generated/monitoring";

/** The format version of the generated files (not the content: `manifest.json` carries the hash). */
export const FORMAT_VERSION = 1;

export const SEVERITIES = ["SEV1", "SEV2", "SEV3", "SEV4"];

/** A staging signal is never above this (the incident standard: "Staging is down" is SEV3). */
export const STAGING_CAP = "SEV3";

/**
 * The state every PRODUCTION monitor of the plan is created in (ACA-3026, CTO ruling 2 Dec): `maintenance`, which
 * apply sends to Better Stack as `paused: true`, so production does not page while production-aws is not serving.
 * The AWS cutover runbook step E3 (gcp-to-aws-cutover.md, phase 4) changes this to `active`, regenerates the plan and
 * applies it. A staging monitor is always `active`.
 */
export const PRODUCTION_MONITOR_STATE = "maintenance";

/** The default severity of a signal that names none, when its unit names none either. */
export const DEFAULT_SEVERITY = "SEV3";

/** The Better Stack free plan's monitor count (ACA-3026). */
export const BETTER_STACK_FREE_MONITORS = 10;

/** The check interval of a health monitor that names none, in seconds (betterstack.json alertPolicy.checkFrequency). */
export const DEFAULT_INTERVAL = 180;

/**
 * Where an alert of each severity goes (incident standard section 2). Better Stack pages the on-call; the Linear
 * incident integration opens the issue; the owner is told for SEV1 (phone) and SEV2 (message).
 */
export const ROUTING = {
  SEV1: ["betterstack:call", "betterstack:email", "linear:incident", "owner:phone"],
  SEV2: ["betterstack:call", "betterstack:email", "linear:incident", "owner:message"],
  SEV3: ["betterstack:email", "betterstack:push", "linear:incident"],
  SEV4: ["linear:issue"],
};

const CHECKS = ["status", "keyword", "expected_status_code"];
const SECRET_NAME = /^[A-Z][A-Za-z0-9_]*$/;
const VARIABLE_NAME = /^[A-Z][A-Z0-9_]*$/;
const KEY = /^[a-z][a-z0-9-]*$/;
/** A secret VALUE in a file: a heartbeat URL, a DSN (`https://<key>@host`), a bearer token. */
const SECRET_VALUE = [
  /betterstack\.com\/api\/v\d+\/heartbeat\//i,
  /^[a-z][a-z0-9+.-]*:\/\/[^/\s@]+@/i,
  /\bBearer\s+[A-Za-z0-9._-]{8,}/,
];
const NOT_A_REASON = /^(none|n\/a|na|todo|tbd|-|\.+)$/i;

/** A written reason: a sentence of at least 12 characters, never only "none", "n/a", "todo" or "tbd". */
export const isReason = (s) =>
  typeof s === "string" && s.trim().length >= 12 && !NOT_A_REASON.test(s.trim());

const sevIndex = (s) => SEVERITIES.indexOf(s);
/** The milder of two severities (SEV3 is milder than SEV1). */
const milder = (a, b) => (sevIndex(a) >= sevIndex(b) ? a : b);
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** The severity a signal has in `env`: its own, else the unit's, else the default; staging capped at SEV3. */
export function severityIn(env, own, unitDefault) {
  const s = SEVERITIES.includes(own)
    ? own
    : SEVERITIES.includes(unitDefault)
      ? unitDefault
      : DEFAULT_SEVERITY;
  return env === "staging" ? milder(s, STAGING_CAP) : s;
}

// ---------------------------------------------------------------------------------------------
// What a unit exposes and runs

/**
 * The hosts a unit serves in a `staging*` or `production*` environment that is not `planned` (a placeholder such as
 * `<env>-…` or `pr<N>-…` is not a host). A unit with any must declare a health check or opt out (O1).
 */
export function exposedHosts(doc) {
  const out = [];
  for (const [env, e] of Object.entries(doc?.environments ?? {})) {
    if (!/^(staging|production)/.test(env) || !e || typeof e !== "object" || e.state === "planned")
      continue;
    for (const h of e.hosts ?? [])
      if (typeof h === "string" && h.trim() && !h.includes("<")) out.push(`${env}: ${h}`);
  }
  return out;
}

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "__tests__",
  "encore.gen",
  ".generated",
  ".wrangler",
  ".turbo",
  ".next",
  "dist",
  "build",
]);
/** `new CronJob("<name>", …)`: the Encore cron id is a literal kebab-case name right after the parenthesis. */
const ENCORE_CRON = /new\s+CronJob\(\s*["'`]([a-z0-9][a-z0-9-]*)["'`]/g;
const WRANGLER_CRONS = /"crons"\s*:\s*\[([^\]]*)\]/g;

function walk(root, rel, out) {
  let entries;
  try {
    entries = readdirSync(join(root, rel), { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (SKIP_DIRS.has(e.name)) continue;
    const p = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) walk(root, p, out);
    else if (e.isFile()) out.push(p);
  }
}

/**
 * The crons in a unit's own folders: Encore `new CronJob("<name>", …)` in a `.ts` file (not a test), and every
 * `triggers.crons` schedule of a `wrangler.jsonc` / `wrangler.json` (named `wrangler:<schedule>`).
 * Returns [{ name, file }], sorted by name, one entry per name.
 */
export function discoverCrons(root, unit) {
  const own = unit.doc?.paths?.own ?? [];
  const files = [];
  for (const dir of own) {
    if (typeof dir !== "string" || !dir || dir === "." || dir.includes("*")) continue;
    let st;
    try {
      st = statSync(join(root, dir));
    } catch {
      continue;
    }
    if (st.isDirectory()) walk(root, dir, files);
  }
  const found = new Map();
  for (const file of files) {
    const base = file.split("/").pop();
    if (base.endsWith(".ts") && !/\.(test|spec|d)\.ts$/.test(base)) {
      const text = readFileSync(join(root, file), "utf8");
      if (!text.includes("CronJob")) continue;
      for (const m of text.matchAll(ENCORE_CRON)) if (!found.has(m[1])) found.set(m[1], file);
    } else if (base === "wrangler.jsonc" || base === "wrangler.json") {
      const text = readFileSync(join(root, file), "utf8");
      for (const m of text.matchAll(WRANGLER_CRONS))
        for (const s of m[1].matchAll(/"([^"]+)"/g)) {
          const name = `wrangler:${s[1]}`;
          if (!found.has(name)) found.set(name, file);
        }
    }
  }
  return [...found.entries()]
    .map(([name, file]) => ({ name, file }))
    .sort((a, b) => byText(a.name, b.name));
}

/** Every string inside a value, with its path, for the secret-value scan. */
function strings(value, path, out = []) {
  if (typeof value === "string") out.push([path, value]);
  else if (Array.isArray(value)) value.forEach((v, i) => strings(v, `${path}[${i}]`, out));
  else if (value && typeof value === "object")
    for (const [k, v] of Object.entries(value)) strings(v, `${path}.${k}`, out);
  return out;
}

// ---------------------------------------------------------------------------------------------
// The plan

/** The version 2 units, sorted by unit name. */
const v2Units = (units) =>
  units
    .filter((u) => u.doc?.version === 2 && typeof u.doc.unit === "string")
    .sort((a, b) => byText(a.doc.unit, b.doc.unit));

/** True when at least one unit declares a `monitoring:` block (the rules apply to the whole tree from then on). */
export const monitoringAdopted = (units) =>
  v2Units(units).some((u) => u.doc.monitoring && typeof u.doc.monitoring === "object");

/**
 * The plan and every finding. `units` is loadUnits() output. `crons` optionally maps a unit name to its cron
 * names (tests); otherwise the crons are read from `root` (discoverCrons). Findings are { id, file, message, level }
 * with level "error" (O1 to O3) or "warn" (O4).
 */
export function buildMonitoring(units, { root = null, crons = null } = {}) {
  const findings = [];
  const find = (id, file, message, level = "error") => findings.push({ id, file, message, level });
  const plan = {
    environments: Object.fromEntries(
      MONITORING_ENVS.map((e) => [e, { monitors: [], heartbeats: [] }]),
    ),
    sentry: [],
    optOuts: { health: [], heartbeats: [], sentry: [] },
    crons: {},
  };
  const monitorOwner = {}; // `${env}/${key}` -> unit
  const heartbeatSecretOwner = {}; // secret -> unit

  for (const u of v2Units(units)) {
    const file = u.file;
    const name = u.doc.unit;
    const m = u.doc.monitoring && typeof u.doc.monitoring === "object" ? u.doc.monitoring : null;
    const unitSeverity = m?.severity;

    // O3: no secret value anywhere in the block.
    for (const [path, s] of strings(m ?? {}, "monitoring"))
      if (SECRET_VALUE.some((re) => re.test(s)))
        find(
          "O3",
          file,
          `${path} holds what looks like a secret value (a heartbeat URL, a DSN or a token); name the secret instead, its value stays in Infisical`,
        );

    // O1: an endpoint is watched or opted out with a written reason.
    const hosts = exposedHosts(u.doc);
    const health = Array.isArray(m?.health) ? m.health : [];
    const healthOptOut = m?.optOut?.health;
    if (healthOptOut !== undefined && !isReason(healthOptOut))
      find(
        "O1",
        file,
        "optOut.health needs a written reason (a sentence of at least 12 characters)",
      );
    if (health.length && healthOptOut !== undefined)
      find("O3", file, "declares monitoring.health and optOut.health; keep one");
    if (hosts.length && !health.length && !isReason(healthOptOut))
      find(
        "O1",
        file,
        `serves ${hosts.join(", ")} but declares no monitoring.health; add a health check, or optOut.health with a written reason (ADR 0084 section 12.4)`,
      );
    if (!health.length && isReason(healthOptOut))
      plan.optOuts.health.push({ unit: name, reason: healthOptOut.trim() });

    for (const h of health) {
      const id = h?.key ?? "(no key)";
      if (!KEY.test(h?.key ?? "")) find("O3", file, `health ${id}: key must be kebab-case`);
      if (!CHECKS.includes(h?.check ?? "status"))
        find("O3", file, `health ${id}: check must be one of ${CHECKS.join(", ")}`);
      if (h?.check === "keyword" && !(typeof h.keyword === "string" && h.keyword))
        find("O3", file, `health ${id}: a keyword check needs its keyword`);
      if (h?.check === "expected_status_code" && !(Array.isArray(h.expect) && h.expect.length))
        find("O3", file, `health ${id}: an expected_status_code check needs its expect codes`);
      const urls = h?.urls ?? {};
      const envs = MONITORING_ENVS.filter((e) => urls[e] !== undefined);
      if (!envs.length) find("O3", file, `health ${id}: needs a URL for staging or production`);
      for (const env of envs) {
        const url = urls[env];
        if (typeof url !== "string" || !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/|$)/.test(url)) {
          find("O3", file, `health ${id}: urls.${env} must be an https:// URL`);
          continue;
        }
        const ownerKey = `${env}/${h.key}`;
        if (monitorOwner[ownerKey] && monitorOwner[ownerKey] !== name)
          find(
            "O3",
            file,
            `health ${id}: the key is already ${monitorOwner[ownerKey]}'s in ${env}; one monitor, one owner`,
          );
        monitorOwner[ownerKey] = name;
        const severity = severityIn(env, h.severity, unitSeverity);
        plan.environments[env].monitors.push({
          key: h.key,
          unit: name,
          name: env === "staging" ? `${h.name} (staging)` : h.name,
          url,
          check: h.check ?? "status",
          ...(h.check === "keyword" ? { keyword: h.keyword } : {}),
          ...(h.check === "expected_status_code" ? { expect: h.expect } : {}),
          interval: Number.isInteger(h.interval) && h.interval > 0 ? h.interval : DEFAULT_INTERVAL,
          severity,
          routing: ROUTING[severity],
          state: env === "production" ? PRODUCTION_MONITOR_STATE : "active",
          ...(h.maintenance === "auto" ? { maintenance: "auto" } : {}),
        });
      }
    }

    // O2: every cron has a heartbeat or a written opt-out.
    const code =
      crons && name in crons
        ? crons[name].map((n) => (typeof n === "string" ? { name: n, file } : n))
        : root
          ? discoverCrons(root, u)
          : [];
    const codeNames = new Set(code.map((c) => c.name));
    const covered = new Map(); // cron -> how often an entry names it
    const cover = (cron) => covered.set(cron, (covered.get(cron) ?? 0) + 1);
    let beats = 0;
    let optedOut = 0;
    for (const hb of Array.isArray(m?.heartbeats) ? m.heartbeats : []) {
      if (hb?.heartbeat === "none") {
        const names = Array.isArray(hb.crons) ? hb.crons : hb.cron ? [hb.cron] : [];
        if (!names.length) find("O3", file, "a heartbeat: none entry names no cron (crons: [...])");
        if (!isReason(hb.reason))
          find(
            "O2",
            file,
            `heartbeat: none for ${names.join(", ") || "(no cron)"} needs a written reason (a sentence of at least 12 characters)`,
          );
        for (const c of names) cover(c);
        optedOut += names.length;
        if (names.length && isReason(hb.reason))
          plan.optOuts.heartbeats.push({
            unit: name,
            crons: [...names].sort(byText),
            reason: hb.reason.trim(),
          });
        continue;
      }
      if (hb?.heartbeat !== undefined)
        find("O3", file, `heartbeat ${hb.cron ?? "?"}: heartbeat may only be "none"`);
      const cron = hb?.cron;
      if (typeof cron !== "string" || !cron) {
        find("O3", file, "a heartbeat names no cron");
        continue;
      }
      cover(cron);
      beats += 1;
      if (!(typeof hb.secret === "string" && SECRET_NAME.test(hb.secret)))
        find(
          "O3",
          file,
          `heartbeat ${cron}: secret must be the NAME of the secret that holds the heartbeat URL (never the URL)`,
        );
      else if (
        heartbeatSecretOwner[hb.secret] &&
        heartbeatSecretOwner[hb.secret] !== `${name}/${cron}`
      )
        find(
          "O3",
          file,
          `heartbeat ${cron}: secret ${hb.secret} already serves ${heartbeatSecretOwner[hb.secret]}`,
        );
      else heartbeatSecretOwner[hb.secret] = `${name}/${cron}`;
      if (
        !(Number.isInteger(hb.period) && hb.period > 0) ||
        !(Number.isInteger(hb.grace) && hb.grace > 0)
      )
        find("O3", file, `heartbeat ${cron}: period and grace are whole seconds above 0`);
      const envs =
        Array.isArray(hb.environments) && hb.environments.length ? hb.environments : ["production"];
      for (const env of envs) {
        if (!MONITORING_ENVS.includes(env)) {
          find(
            "O3",
            file,
            `heartbeat ${cron}: environment ${env} is not one of ${MONITORING_ENVS.join(", ")}`,
          );
          continue;
        }
        const severity = severityIn(env, hb.severity, unitSeverity);
        plan.environments[env].heartbeats.push({
          cron,
          unit: name,
          name: env === "staging" ? `${hb.name ?? cron} (staging)` : (hb.name ?? cron),
          secret: hb.secret,
          period: hb.period,
          grace: hb.grace,
          severity,
          routing: ROUTING[severity],
        });
      }
    }
    for (const [cron, n] of covered) {
      if (n > 1)
        find(
          "O2",
          file,
          `cron ${cron} is listed ${n} times under monitoring.heartbeats; list it once`,
        );
      if ((root || (crons && name in crons)) && !codeNames.has(cron))
        find(
          "O2",
          file,
          `monitoring.heartbeats names cron ${cron}, which the unit's code does not have; remove it`,
        );
    }
    for (const c of code)
      if (!covered.has(c.name))
        find(
          "O2",
          file,
          `cron ${c.name} (${c.file}) has no heartbeat; add one under monitoring.heartbeats, or list it under an entry with heartbeat: none and a written reason (ADR 0084 section 12.4)`,
        );
    if (code.length || beats || optedOut)
      plan.crons[name] = { total: code.length, heartbeat: beats, optedOut };

    // Sentry: a project, or a written opt-out; neither is required.
    const sentryOptOut = m?.optOut?.sentry;
    if (sentryOptOut !== undefined && !isReason(sentryOptOut))
      find(
        "O3",
        file,
        "optOut.sentry needs a written reason (a sentence of at least 12 characters)",
      );
    if (m?.sentry && sentryOptOut !== undefined)
      find("O3", file, "declares monitoring.sentry and optOut.sentry; keep one");
    if (m?.sentry) {
      const s = m.sentry;
      if (!VARIABLE_NAME.test(s.dsn ?? ""))
        find(
          "O3",
          file,
          "sentry.dsn must be the NAME of the build variable that holds the DSN (never the DSN)",
        );
      if (s.pii !== "none")
        find("O3", file, "sentry.pii must be none (no user, IP, screenshots or replay; AGENTS.md)");
      plan.sentry.push({
        unit: name,
        project: s.project,
        platform: s.platform,
        dsn: s.dsn,
        pii: "none",
        ...(typeof s.sampleRate === "number" ? { sampleRate: s.sampleRate } : {}),
        ...(typeof s.tracesSampleRate === "number" ? { tracesSampleRate: s.tracesSampleRate } : {}),
      });
    } else if (isReason(sentryOptOut))
      plan.optOuts.sentry.push({ unit: name, reason: sentryOptOut.trim() });
  }

  for (const env of MONITORING_ENVS) {
    plan.environments[env].monitors.sort((a, b) => byText(a.key, b.key));
    plan.environments[env].heartbeats.sort((a, b) => byText(a.cron, b.cron));
  }
  plan.sentry.sort((a, b) => byText(a.project ?? "", b.project ?? ""));
  plan.secrets = [
    ...new Set(
      MONITORING_ENVS.flatMap((e) => plan.environments[e].heartbeats.map((h) => h.secret)).filter(
        Boolean,
      ),
    ),
  ].sort(byText);

  const budget = budgetOf(plan);
  if (budget.over > 0)
    find(
      "O4",
      "runway.yaml",
      `the plan holds ${budget.monitors} Better Stack monitors against the free plan's ${budget.limit}; keep ${budget.keep.join(", ")}; drop or merge ${budget.dropOrMerge.map((d) => d.id).join(", ")} (\`pnpm academorix gen monitoring\` prints why), or the owner moves to a paid plan`,
      "warn",
    );
  return { plan, budget, findings };
}

/**
 * The count against the Better Stack free plan: every monitor of both environments, ordered severity first
 * (SEV1 first), production before staging, then by key. The first `limit` are kept; for the rest, what to do.
 */
export function budgetOf(plan, limit = BETTER_STACK_FREE_MONITORS) {
  const all = MONITORING_ENVS.flatMap((env) =>
    plan.environments[env].monitors.map((m) => ({ ...m, env, id: `${env}/${m.key}` })),
  ).sort(
    (a, b) =>
      sevIndex(a.severity) - sevIndex(b.severity) ||
      (a.env === b.env ? 0 : a.env === "production" ? -1 : 1) ||
      byText(a.key, b.key),
  );
  const heartbeats = MONITORING_ENVS.reduce(
    (n, env) => n + plan.environments[env].heartbeats.length,
    0,
  );
  const keep = all.slice(0, limit);
  const host = (url) => url.replace(/^https:\/\//, "").replace(/\/.*$/, "");
  const dropOrMerge = all.slice(limit).map((m) => {
    const twin = keep.find((k) => k.key === m.key && k.env === "production");
    if (m.env === "staging" && twin)
      return {
        id: m.id,
        advice: `drop: the staging twin of ${twin.id} (staging is at most ${STAGING_CAP})`,
      };
    const sameHost = keep.find((k) => k.env === m.env && host(k.url) === host(m.url));
    if (sameHost)
      return {
        id: m.id,
        advice: `merge into ${sameHost.id}: one keyword check on ${host(m.url)} can cover both`,
      };
    return { id: m.id, advice: `drop, or move to a paid plan (${m.severity})` };
  });
  return {
    limit,
    monitors: all.length,
    heartbeats,
    total: all.length + heartbeats,
    over: Math.max(0, all.length - limit),
    keep: keep.map((m) => m.id),
    dropOrMerge,
  };
}

/** The generated files of a plan: `plan.json` and `manifest.json` (with the content hash and the count). */
export function monitoringFiles({ plan, budget }) {
  const files = {};
  files["plan.json"] = stableJson({
    version: FORMAT_VERSION,
    note: "Generated by `pnpm academorix gen monitoring` from every unit's runway.yaml `monitoring:` block (ADR 0084 section 12). Do not edit. Secret names only, never a value.",
    routing: ROUTING,
    stagingCap: STAGING_CAP,
    productionState: PRODUCTION_MONITOR_STATE,
    environments: plan.environments,
    sentry: plan.sentry,
    optOuts: plan.optOuts,
    crons: plan.crons,
    secrets: plan.secrets,
  });
  const hash = createHash("sha256").update(files["plan.json"]).digest("hex");
  const owners = {
    monitors: Object.fromEntries(
      MONITORING_ENVS.flatMap((env) =>
        plan.environments[env].monitors.map((m) => [`${env}/${m.key}`, m.unit]),
      ).sort(([a], [b]) => byText(a, b)),
    ),
    heartbeats: Object.fromEntries(
      MONITORING_ENVS.flatMap((env) =>
        plan.environments[env].heartbeats.map((h) => [`${env}/${h.cron}`, h.unit]),
      ).sort(([a], [b]) => byText(a, b)),
    ),
    sentry: Object.fromEntries(plan.sentry.map((s) => [s.project, s.unit])),
  };
  files["manifest.json"] = stableJson({
    version: FORMAT_VERSION,
    hash,
    note: "Generated by `pnpm academorix gen monitoring` (ADR 0084 section 12). Do not edit.",
    owners,
    betterStackFreePlan: budget,
  });
  return files;
}

/** The runway check's view: rules O1 to O4, only once a unit declares a `monitoring:` block. */
export function monitoringFindings(units, { root = null, crons = null } = {}) {
  if (!monitoringAdopted(units)) return [];
  return buildMonitoring(units, { root, crons }).findings;
}

/** The lines `gen monitoring` prints for the count against the Better Stack free plan. */
export function budgetLines(budget) {
  const lines = [
    `Better Stack: ${budget.monitors} monitors against the free plan's ${budget.limit}${budget.over ? ` (${budget.over} over)` : ""}; ${budget.heartbeats} heartbeats; plan total ${budget.total}`,
  ];
  if (budget.over) {
    lines.push(`  keep (severity first, production before staging): ${budget.keep.join(", ")}`);
    for (const d of budget.dropOrMerge) lines.push(`  ${d.id}: ${d.advice}`);
    lines.push(
      "  needs Better Stack paid, or the drops above: an owner-list line (deferred subscriptions); apply creates the kept ones first",
    );
  }
  return lines;
}

/** Read a generated plan back (reconcile and apply read the committed file, never a fresh build). */
export function readPlan(root) {
  const p = join(root, GENERATED_DIR, "plan.json");
  if (!existsSync(p)) return null;
  return JSON.parse(readFileSync(p, "utf8"));
}
