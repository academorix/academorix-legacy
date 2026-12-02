#!/usr/bin/env node
/**
 * Cloudflare Access on every internal tool (ACA-2952 f5): the offline plan of the Terraform root next to this
 * file, and the inventory of internal hosts.
 *
 *   node infra/cloudflare/access/access.mjs                       # every scope: the plan and the hosts not behind Access
 *   node infra/cloudflare/access/access.mjs academorix-staging    # one scope
 *
 * No network, no token, no Cloudflare call: it reads envs/<scope>.tfvars.json and inventory.json, applies the
 * same rules as the root's variable validations (so a var-file Terraform would refuse fails here first, without
 * the provider download), and prints what an apply would make. `terraform plan` (the CTO, with the scope's token)
 * stays the real plan.
 *
 * Exit 1 when a var-file breaks a rule.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/** The three scopes: one account and one state each (versions.tf). */
export const SCOPES = ["academorix-staging", "academorix-production", "figentra"];

/** An application's switch (`access_applications.<key>.mode`). */
export const MODES = ["off", "adopt", "on"];

/** The reusable policies (policies.tf). `breakglass` is the emergency one (ACA-2981). */
export const POLICIES = ["staff", "admins", "bypass", "breakglass"];

/** The sessions a break-glass application or its policy may have: short (variables.tf). */
export const BREAK_GLASS_SESSIONS = ["15m", "30m", "1h"];

/** Values that come from the environment only (TF_VAR_…), never from a var-file. */
export const TF_VAR_ONLY = [
  "named_admin_emails",
  "break_glass_emails",
  "otp_idp_id",
  "zoho_idp_id",
];

/** Inventory statuses that mean "not (provably) behind Access today". */
export const NOT_BEHIND = ["none", "unknown", "access-unverified"];

const DESTINATION =
  /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(\/[A-Za-z0-9._~*/-]*)?$/;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z0-9.-]+/;

/** A scope's var-file. */
export function loadScope(scope, dir = here) {
  if (!SCOPES.includes(scope)) throw new Error(`unknown scope "${scope}" (${SCOPES.join(", ")})`);
  return JSON.parse(readFileSync(join(dir, "envs", `${scope}.tfvars.json`), "utf8"));
}

/** The host inventory (inventory.json). */
export function loadInventory(dir = here) {
  return JSON.parse(readFileSync(join(dir, "inventory.json"), "utf8")).hosts;
}

/** `host/path` → { host, path } (path "" = the whole host). */
export function splitDestination(d) {
  const i = d.indexOf("/");
  return i < 0 ? { host: d, path: "" } : { host: d.slice(0, i), path: d.slice(i) };
}

/**
 * Whether an application host covers `host`. `*.zone` is read as ONE label under the zone (the narrow reading),
 * so a deeper family (`*.sites.academorix.online`) must be listed on its own.
 */
export function hostCovers(pattern, host) {
  if (!pattern.startsWith("*.")) return pattern === host;
  const zone = pattern.slice(2);
  if (!host.endsWith(`.${zone}`)) return false;
  const label = host.slice(0, -zone.length - 1);
  return label.length > 0 && !label.includes(".");
}

/** Whether an application path covers `path`: a path covers its subpaths; `*` matches within the path. */
export function pathCovers(pattern, path) {
  if (pattern === "") return true;
  const re = new RegExp(
    `^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^?#]+")}(/.*)?$`,
  );
  return re.test(path || "/");
}

/**
 * The application that answers `host` + `path` in a scope, as Access picks it: the most specific match (an exact
 * host before a wildcard, then the longest path). `live` true counts only applications that are not off.
 */
export function coveringApp(cfg, host, path = "/", { live = false } = {}) {
  let best = null;
  for (const [key, app] of Object.entries(cfg.access_applications)) {
    if (live && app.mode === "off") continue;
    for (const d of app.destinations) {
      const { host: h, path: p } = splitDestination(d);
      if (!hostCovers(h, host) || !pathCovers(p, path)) continue;
      const score = (h.startsWith("*.") ? 0 : 10_000) + p.length;
      if (!best || score > best.score) best = { key, app, score };
    }
  }
  return best && { key: best.key, app: best.app };
}

/** The rules of variables.tf, plus the repository's own: problems as text (empty = fine). */
export function checkScope(cfg) {
  const out = [];
  if (!SCOPES.includes(cfg.scope))
    out.push(`scope "${cfg.scope}" is not one of ${SCOPES.join(", ")}`);
  const doms = cfg.staff_email_domains ?? [];
  if (doms.length === 0 || doms.some((d) => !["figentra.com", "academorix.com"].includes(d)))
    out.push("staff_email_domains lists only figentra.com and academorix.com");
  if (EMAIL.test(JSON.stringify(cfg)))
    out.push(
      "an email address is in the var-file: named admins come from TF_VAR_named_admin_emails only",
    );
  for (const k of TF_VAR_ONLY)
    if (cfg[k] !== undefined) out.push(`${k} is never in a var-file (TF_VAR only)`);
  if (
    cfg.break_glass_session_duration !== undefined &&
    !BREAK_GLASS_SESSIONS.includes(cfg.break_glass_session_duration)
  )
    out.push(`break_glass_session_duration is one of ${BREAK_GLASS_SESSIONS.join(", ")}`);
  if (cfg.break_glass_mfa !== undefined && !["off", "on"].includes(cfg.break_glass_mfa))
    out.push("break_glass_mfa is off or on");
  const apps = cfg.access_applications ?? {};
  for (const [key, a] of Object.entries(apps)) {
    const at = `${cfg.scope}/${key}`;
    if (!MODES.includes(a.mode)) out.push(`${at}: mode is off, adopt or on`);
    if (!POLICIES.includes(a.policy)) out.push(`${at}: policy is ${POLICIES.join(", ")}`);
    if (!a.name) out.push(`${at}: no name`);
    if (
      !/^\d+h$/.test(a.session_duration ?? "") &&
      !BREAK_GLASS_SESSIONS.includes(a.session_duration)
    )
      out.push(`${at}: session_duration like "24h"`);
    if (!Array.isArray(a.destinations) || a.destinations.length === 0)
      out.push(`${at}: no destination`);
    for (const d of a.destinations ?? [])
      if (!DESTINATION.test(d)) out.push(`${at}: destination "${d}" is not host or host/path`);
    const launcher = a.launcher ?? true;
    if (a.policy === "bypass" && launcher)
      out.push(`${at}: a bypass application is never in the launcher`);
    if (a.policy === "bypass" && a.destinations.some((d) => d.startsWith("*.")))
      out.push(`${at}: a bypass application never covers a wildcard host`);
    if (a.mode !== "off" && a.policy === "admins" && !a.zoho_only)
      out.push(
        `${at}: an admins application that is not off needs the Zoho provider (zoho_only): its MFA is never reported by the One-time PIN`,
      );
    if (a.mode !== "off" && a.zoho_only && !process.env.TF_VAR_zoho_idp_id)
      out.push(
        `${at}: zoho_only needs the Zoho provider id (TF_VAR_zoho_idp_id; the Figentra account has none yet)`,
      );
    if (a.zoho_only && a.otp_only) out.push(`${at}: zoho_only or otp_only, never both`);
    if (a.policy === "breakglass") {
      if (!a.otp_only)
        out.push(`${at}: a break-glass application offers the One-time PIN only (otp_only)`);
      if (launcher) out.push(`${at}: a break-glass application is never in the launcher`);
      if (!BREAK_GLASS_SESSIONS.includes(a.session_duration))
        out.push(`${at}: a break-glass session is ${BREAK_GLASS_SESSIONS.join(", ")}`);
      for (const d of a.destinations ?? []) {
        const { host, path } = splitDestination(d);
        if (host.startsWith("*.") || path.length < 2)
          out.push(`${at}: a break-glass application covers only a path of a named host ("${d}")`);
      }
    }
    for (const n of a.needs ?? []) {
      if (!apps[n]) out.push(`${at}: needs "${n}", which is not declared`);
      else if (a.mode !== "off" && apps[n].mode === "off")
        out.push(`${at}: is ${a.mode} but needs "${n}", which is off`);
    }
    if (
      a.mode === "adopt" &&
      !(cfg.adopt_ids && cfg.adopt_ids[key]) &&
      !process.env.TF_VAR_adopt_ids
    )
      out.push(`${at}: adopt needs its id in adopt_ids (TF_VAR_adopt_ids)`);
  }
  for (const key of Object.keys(cfg.expected_audiences ?? {}))
    if (!apps[key])
      out.push(`${cfg.scope}: expected_audiences names "${key}", which is not declared`);
  return out;
}

/** What an apply of this var-file would make, one line per application. */
export function plan(cfg) {
  const lines = [`scope ${cfg.scope}`];
  const live = Object.entries(cfg.access_applications).filter(([, a]) => a.mode !== "off");
  const policies = [...new Set(live.map(([, a]) => a.policy))];
  lines.push(
    `  policies made: ${policies.length ? policies.join(", ") : "none (every application is off)"}`,
  );
  for (const [key, a] of Object.entries(cfg.access_applications)) {
    const what = {
      off: "nothing (declared only)",
      adopt: "import, then in-place changes only",
      on: "create",
    }[a.mode];
    lines.push(
      `  ${a.mode.padEnd(5)} ${key}: "${a.name}" [${a.policy}, ${a.session_duration}${a.otp_only ? ", one-time PIN only" : ""}] -> ${what}`,
    );
    for (const d of a.destinations) lines.push(`          ${d}`);
  }
  return lines;
}

/** The inventory rows whose host is not (provably) behind Access today. */
export function notBehindAccess(rows = loadInventory()) {
  return rows.filter((r) => NOT_BEHIND.includes(r.today));
}

export function run(argv) {
  const scopes = argv.length ? argv : SCOPES;
  let problems = [];
  const out = [];
  for (const s of scopes) {
    const cfg = loadScope(s);
    problems = problems.concat(checkScope(cfg));
    out.push(...plan(cfg), "");
  }
  out.push("Hosts not behind Access today (inventory.json):");
  for (const r of notBehindAccess())
    out.push(`  ${r.host}  (${r.tool}; ${r.today})${r.app ? `  -> ${r.scope}/${r.app}` : ""}`);
  if (problems.length) out.push("", "PROBLEMS:", ...problems.map((p) => `  ${p}`));
  return { code: problems.length ? 1 : 0, text: out.join("\n") };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { code, text } = run(process.argv.slice(2));
  process.stdout.write(`${text}\n`);
  process.exit(code);
}
