#!/usr/bin/env node
/**
 * Page Shield (Cloudflare client-side security): script monitoring and new-script alerts for the public
 * sites, as code (ACA-2952 f4).
 *
 * Two jobs, each with its own token (infra/cloudflare/README.md, "Token scopes"):
 *
 * - `--part zone`: the zone setting. Resource monitoring makes Cloudflare add a
 *   `content-security-policy-report-only` header to a sample of HTML responses on the zone; the visitor's
 *   browser reports every script and connection to Cloudflare's reporting endpoint; Cloudflare lists the
 *   scripts, the hosts they connect to and the cookies' names. Nothing is blocked. Token: Zone > Page Shield
 *   > Edit plus Zone > Zone > Read, on `academorix.com` and `academorix.online` only.
 * - `--part alerts`: the account's notification policies "new script" and "script from a new host" (and,
 *   with Client-Side Security Advanced, the malicious-script and code-change alerts), mailed to our security
 *   mailbox. Token: Account > Notifications > Edit on the Academorix account only.
 *
 *   node infra/cloudflare/page-shield/page-shield.mjs                         # the plan (no network)
 *   CLOUDFLARE_API_TOKEN=… node infra/cloudflare/page-shield/page-shield.mjs --diff --part zone      # read only
 *   CLOUDFLARE_API_TOKEN=… node infra/cloudflare/page-shield/page-shield.mjs --apply --part zone
 *   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node infra/cloudflare/page-shield/page-shield.mjs --apply --part alerts
 *
 * A HUMAN (the CTO) runs `--diff` and `--apply`; box agents never do. The token comes from the environment
 * only and is never printed. Only our own objects are written: the Page Shield setting of the zones named in
 * page-shield.json, and notification policies whose name starts with `academorix-page-shield--`; every other
 * notification policy is never changed.
 *
 * Not Terraform on purpose: the setting is one per zone and `academorix.com` carries staging AND production,
 * as in f2; a plain script keeps the switch per zone in one reviewed file and never owns anything else.
 *
 * Nothing personal is stored by anything here: the config holds zone names, switches and a role mailbox.
 * What Cloudflare keeps once monitoring is on (script URLs, connection hosts, cookie names, the page a
 * script was first seen on) is described in the README with the privacy step that comes before any zone
 * goes on.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The switch positions of a zone (`zones.<zone>.mode`). */
export const ZONE_MODES = ["off", "monitor"];

/** The switch positions of the alerts (`alerts.mode`). */
export const ALERT_MODES = ["off", "on"];

/** The two jobs, one token each. */
export const PARTS = ["zone", "alerts"];

/** The name prefix of every notification policy this script owns. */
export const ALERT_PREFIX = "academorix-page-shield--";

/**
 * Cloudflare's Page Shield alert types (`POST /accounts/{id}/alerting/v3/policies`, `alert_type`), by what
 * the account needs for them. `business`: a Business or Enterprise zone. `advanced`: Client-Side Security
 * Advanced (the malicious and code-change classifiers).
 */
export const ALERT_TYPES = {
  business: [
    "scriptmonitor_alert_new_resources",
    "scriptmonitor_alert_new_hosts",
    "scriptmonitor_alert_new_max_length_resource_url",
  ],
  advanced: [
    "scriptmonitor_alert_new_malicious_scripts",
    "scriptmonitor_alert_new_malicious_hosts",
    "scriptmonitor_alert_new_malicious_url",
    "scriptmonitor_alert_new_code_change_detections",
  ],
};

/** What each alert says, as the policy's description (shown in the dashboard and the mail). */
const ALERT_TEXT = {
  scriptmonitor_alert_new_resources: "a new script appeared on a public site",
  scriptmonitor_alert_new_hosts: "a script loads from, or connects to, a host never seen before",
  scriptmonitor_alert_new_max_length_resource_url: "a new script URL is too long to check",
  scriptmonitor_alert_new_malicious_scripts: "a script was classified as malicious",
  scriptmonitor_alert_new_malicious_hosts: "a script uses a known malicious host",
  scriptmonitor_alert_new_malicious_url: "a script uses a known malicious URL",
  scriptmonitor_alert_new_code_change_detections: "the code of a known script changed",
};

const here = dirname(fileURLToPath(import.meta.url));

/**
 * Read the switches file.
 *
 * @param path - the JSON file; defaults to `page-shield.json` next to this script.
 * @returns the parsed configuration (checked by {@link checkConfig} before anything is built).
 */
export function loadConfig(path = join(here, "page-shield.json")) {
  return JSON.parse(readFileSync(path, "utf8"));
}

const HOSTNAME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const MAILBOX = /^[a-z0-9._-]+@academorix\.com$/;

/**
 * Refuse a configuration that would leak a path, mail a person, or name an alert Cloudflare does not have.
 *
 * @param config - the parsed page-shield.json.
 * @throws Error naming the first problem.
 */
export function checkConfig(config) {
  const zones = Object.entries(config.zones ?? {});
  if (zones.length === 0) throw new Error("no zones");
  for (const [name, z] of zones) {
    if (!HOSTNAME.test(name)) throw new Error(`zone ${name}: a bare lower-case zone name`);
    if (!ZONE_MODES.includes(z.mode))
      throw new Error(`zones.${name}.mode must be one of ${ZONE_MODES.join(", ")}`);
    if (!Array.isArray(z.environments) || z.environments.length === 0)
      throw new Error(`zones.${name}: name the environments it carries`);
  }
  const s = config.settings ?? {};
  // Reports go to Cloudflare's own endpoint, never through our Workers or our logs.
  if (s.useCloudflareReportingEndpoint !== true)
    throw new Error("settings.useCloudflareReportingEndpoint must stay true");
  // Connection URLs are kept as hosts only: a path could carry an id or a code.
  if (s.useConnectionUrlPath !== false)
    throw new Error("settings.useConnectionUrlPath must stay false (hosts only, never paths)");
  const a = config.alerts ?? {};
  if (!ALERT_MODES.includes(a.mode))
    throw new Error(`alerts.mode must be one of ${ALERT_MODES.join(", ")}`);
  if (typeof a.advanced !== "boolean") throw new Error("alerts.advanced");
  if (!Array.isArray(a.email) || a.email.length === 0) throw new Error("alerts.email: no mailbox");
  for (const m of a.email)
    if (!MAILBOX.test(m)) throw new Error(`alerts.email: ${m} is not one of our role mailboxes`);
}

/**
 * The Page Shield setting each zone should have (`PUT /zones/{id}/page_shield`).
 *
 * @param config - the parsed page-shield.json (checked here).
 * @returns `{ [zone]: { enabled, use_cloudflare_reporting_endpoint, use_connection_url_path } }`.
 */
export function desiredSettings(config = loadConfig()) {
  checkConfig(config);
  return Object.fromEntries(
    Object.entries(config.zones).map(([name, z]) => [
      name,
      {
        enabled: z.mode === "monitor",
        use_cloudflare_reporting_endpoint: config.settings.useCloudflareReportingEndpoint,
        use_connection_url_path: config.settings.useConnectionUrlPath,
      },
    ]),
  );
}

/**
 * The notification policies this script owns: one per alert type the account can have, all disabled
 * while `alerts.mode` is `off`. Unscoped (no zone filter): they cover every zone of the Academorix
 * account, which holds only our own zones; a zone filter is a Client-Side Security Advanced feature.
 *
 * @param config - the parsed page-shield.json (checked here).
 * @returns the policies as `POST /accounts/{id}/alerting/v3/policies` takes them.
 */
export function desiredAlerts(config = loadConfig()) {
  checkConfig(config);
  const types = [...ALERT_TYPES.business, ...(config.alerts.advanced ? ALERT_TYPES.advanced : [])];
  return types.map((type) => ({
    name: ALERT_PREFIX + type.replace(/^scriptmonitor_alert_/, "").replaceAll("_", "-"),
    alert_type: type,
    description: `Page Shield (ACA-2952 f4, infra/cloudflare/page-shield): ${ALERT_TEXT[type]}. Check it is ours; if not, remove it from the page and tell security.`,
    enabled: config.alerts.mode === "on",
    mechanisms: { email: config.alerts.email.map((id) => ({ id })) },
    filters: {},
  }));
}

/**
 * Whether a zone's current setting already says what we want.
 *
 * @param actual - `GET /zones/{id}/page_shield` result (null when the zone has none yet).
 * @param wanted - one entry of {@link desiredSettings}.
 */
export function settingsMatch(actual, wanted) {
  return !!actual && Object.entries(wanted).every(([k, v]) => actual[k] === v);
}

const emails = (p) =>
  (p?.mechanisms?.email ?? [])
    .map((e) => e.id)
    .sort()
    .join(",");

/**
 * Whether a notification policy as Cloudflare returns it already says what we want (fields Cloudflare
 * adds itself, such as id, created and modified, are not a change).
 */
export function alertMatches(actual, wanted) {
  return (
    actual.alert_type === wanted.alert_type &&
    actual.enabled === wanted.enabled &&
    (actual.description ?? "") === wanted.description &&
    emails(actual) === emails(wanted) &&
    Object.keys(actual.mechanisms ?? {}).every((k) => k === "email") &&
    Object.keys(actual.filters ?? {}).length === 0
  );
}

/**
 * What an apply would change in the account's notification policies: ours added, changed or removed (by
 * name), and how many policies of others are kept untouched.
 *
 * @param existing - every notification policy of the account.
 * @param ours - {@link desiredAlerts}.
 */
export function diffAlerts(existing, ours) {
  const mine = new Map(
    existing.filter((p) => (p.name ?? "").startsWith(ALERT_PREFIX)).map((p) => [p.name, p]),
  );
  const add = [];
  const change = [];
  for (const p of ours) {
    const now = mine.get(p.name);
    if (!now) add.push(p);
    else if (!alertMatches(now, p)) change.push({ ...p, id: now.id });
    mine.delete(p.name);
  }
  return {
    add,
    change,
    remove: [...mine.values()],
    othersKept: existing.filter((p) => !(p.name ?? "").startsWith(ALERT_PREFIX)).length,
  };
}

/**
 * Read the command line.
 *
 * @param argv - the arguments after the script name.
 * @returns `{ diff, apply, part }`.
 * @throws Error on an unknown argument, or a `--diff` / `--apply` without exactly one `--part`.
 */
export function parseArgs(argv) {
  const out = { diff: false, apply: false, part: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--diff") out.diff = true;
    else if (a === "--apply") out.apply = true;
    else if (a === "--part") out.part = argv[++i] ?? null;
    else throw new Error(`unknown argument ${a}`);
  }
  if (out.part !== null && !PARTS.includes(out.part))
    throw new Error(`--part must be one of ${PARTS.join(", ")}`);
  if ((out.diff || out.apply) && !out.part)
    throw new Error("--diff and --apply need --part zone or --part alerts (one token per job)");
  return out;
}

/**
 * A tiny Cloudflare API client. The token is only ever put in the Authorization header.
 *
 * @param token - the API token from the environment.
 * @param fetchImpl - `fetch` (a stub in tests).
 */
function client(token, fetchImpl) {
  return async (path, init = {}) => {
    const res = await fetchImpl(`https://api.cloudflare.com/client/v4${path}`, {
      ...init,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.success === false) {
      const why = (body.errors ?? []).map((e) => `${e.code} ${e.message}`).join("; ");
      throw new Error(`${init.method ?? "GET"} ${path}: HTTP ${res.status} ${why}`);
    }
    return body.result;
  };
}

/**
 * Run the command.
 *
 * @param argv - the arguments after the script name.
 * @param opts - `env` (process.env), `fetch`, `say` (one output line) and `config`; tests pass stubs.
 */
export async function run(argv, opts = {}) {
  const env = opts.env ?? process.env;
  const say = opts.say ?? ((line) => process.stdout.write(`${line}\n`));
  const fetchImpl = opts.fetch ?? globalThis.fetch;
  const config = opts.config ?? loadConfig();
  const args = parseArgs(argv);
  const settings = desiredSettings(config);
  const alerts = desiredAlerts(config);

  if (!args.diff && !args.apply) {
    say(JSON.stringify({ zones: settings, alerts }, null, 2));
    say(
      `\nDry run. Zones: ${Object.entries(config.zones)
        .map(([z, v]) => `${z} ${v.mode}`)
        .join(
          ", ",
        )}; alerts ${config.alerts.mode}. --diff (read only) or --apply need --part and CLOUDFLARE_API_TOKEN.`,
    );
    return;
  }
  const token = env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new Error("CLOUDFLARE_API_TOKEN is not set");
  const cf = client(token, fetchImpl);

  if (args.part === "zone") {
    for (const [name, wanted] of Object.entries(settings)) {
      const zone = (await cf(`/zones?name=${encodeURIComponent(name)}`))?.[0];
      if (!zone?.id) throw new Error(`zone ${name} not visible to this token`);
      const at = `/zones/${zone.id}/page_shield`;
      const now = await cf(at);
      if (settingsMatch(now, wanted)) {
        say(`${name}: unchanged (enabled ${wanted.enabled})`);
        continue;
      }
      say(`${name}: ~ enabled ${now?.enabled} -> ${wanted.enabled}`);
      if (!args.apply) continue;
      await cf(at, { method: "PUT", body: JSON.stringify(wanted) });
      say(`  written`);
    }
    return;
  }

  const account = env.CLOUDFLARE_ACCOUNT_ID ?? "";
  if (!/^[0-9a-f]{32}$/.test(account))
    throw new Error("CLOUDFLARE_ACCOUNT_ID must be the Academorix account's 32-character id");
  const base = `/accounts/${account}/alerting/v3/policies`;
  const d = diffAlerts((await cf(base)) ?? [], alerts);
  say(
    `alerts: add ${d.add.length}, change ${d.change.length}, remove ${d.remove.length}, others kept ${d.othersKept}`,
  );
  for (const [what, list] of [
    ["+", d.add],
    ["~", d.change],
    ["-", d.remove],
  ])
    for (const p of list) say(`  ${what} ${p.name}`);
  if (!args.apply) return;
  for (const p of d.add) await cf(base, { method: "POST", body: JSON.stringify(p) });
  for (const { id, ...p } of d.change)
    await cf(`${base}/${id}`, { method: "PUT", body: JSON.stringify(p) });
  for (const p of d.remove) await cf(`${base}/${p.id}`, { method: "DELETE" });
  if (d.add.length + d.change.length + d.remove.length > 0) say(`  written`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  run(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
