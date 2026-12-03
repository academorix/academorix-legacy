// Where-is-it listings for the doctor and the sync dry run: NAMES and update times only.
//
// Each lister runs its target's list command and keeps names (and a time where the target shows
// one). A command whose output can carry a value (the Infisical CLI fallback, `eas env:list` for a
// plaintext variable) is parsed in memory and only the names are kept; nothing a command prints is
// ever echoed. Values are never read back from a destination.
//
// A lister returns { ok: true, names: Map<name, time | null> } or { ok: false, reason } when the
// target could not be asked (CLI missing, not signed in): that is "not checked", never "missing".
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Run a command, never echoing its output. The Infisical token is not passed on (only the Infisical CLI gets it):
 * a lister such as `npx --yes wrangler` installs a package at run time and has no use for it.
 */
export function runCommand(cmd, args, { cwd, timeout = 90_000, env } = {}) {
  const { INFISICAL_TOKEN, ...inherited } = process.env;
  try {
    const stdout = execFileSync(cmd, args, {
      cwd,
      env: {
        ...inherited,
        ...(cmd === "infisical" && INFISICAL_TOKEN ? { INFISICAL_TOKEN } : {}),
        CI: "1",
        ...env,
      },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout,
      maxBuffer: 64 * 1024 * 1024,
    });
    return { ok: true, stdout };
  } catch (e) {
    if (e.code === "ENOENT") return { ok: false, error: `${cmd} not found` };
    return { ok: false, error: oneLine(e.stderr || e.message) };
  }
}

// ESC [ … m: terminal colour codes (built from the char code: a literal ESC trips no-control-regex).
const ANSI_COLOUR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

/** One line of an error text, colour codes removed, at most 200 characters. */
export function oneLine(text = "") {
  return String(text).replace(ANSI_COLOUR, "").replace(/\s+/g, " ").trim().slice(0, 200);
}

// ---- Infisical ----

/** The environment variable that names a project's id: INFISICAL_PROJECT_ID_ then the slug upper-cased (academorix-box-deploy -> ACADEMORIX_BOX_DEPLOY). */
export function projectIdVariable(slug) {
  return `INFISICAL_PROJECT_ID_${String(slug)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "_")}`;
}

/**
 * The project: INFISICAL_PROJECT_ID / _SLUG, or the id in this or the main checkout's file.
 * With `name` (a manifest row's `project:`, a slug such as academorix-box-deploy) it is that other project: its
 * id from INFISICAL_PROJECT_ID_<SLUG>, else the slug itself (the API takes a slug with INFISICAL_TOKEN). The
 * default project's id, slug and file are never used for it, or the doctor would look in the wrong project.
 */
export function infisicalProject(root, env = process.env, name = "") {
  if (name) {
    const id = env[projectIdVariable(name)];
    return id ? { workspaceId: id } : { workspaceSlug: name };
  }
  if (env.INFISICAL_PROJECT_ID) return { workspaceId: env.INFISICAL_PROJECT_ID };
  if (env.INFISICAL_PROJECT_SLUG) return { workspaceSlug: env.INFISICAL_PROJECT_SLUG };
  let common = "";
  try {
    common = join(
      execFileSync("git", ["rev-parse", "--git-common-dir"], {
        cwd: root,
        encoding: "utf8",
      }).trim(),
      "..",
    );
    if (!common.startsWith("/")) common = join(root, common);
  } catch {}
  for (const dir of [root, common]) {
    for (const f of [".infisical.yaml", ".infisical.json"]) {
      const path = dir && join(dir, f);
      if (!path || !existsSync(path)) continue;
      const id = readFileSync(path, "utf8").match(
        /"?(?:project-id|projectId|workspaceId)"?\s*:\s*"?([A-Za-z0-9-]+)/,
      )?.[1];
      if (id) return { workspaceId: id };
    }
  }
  return null;
}

/**
 * Keys under one folder. With INFISICAL_TOKEN (box-secrets, CI's OIDC login, or
 * `export INFISICAL_TOKEN=$(infisical login … --plain)`) the REST API is asked with
 * viewSecretValue=false, so no value is even sent, and each key's updatedAt comes back. Without a
 * token the signed-in CLI lists the folder; its JSON holds values, which are dropped at once.
 */
export async function listInfisical({
  project,
  env,
  path,
  token,
  domain,
  fetchImpl = fetch,
  run = runCommand,
}) {
  if (!project) return { ok: false, reason: "no Infisical project id (set INFISICAL_PROJECT_ID)" };
  if (token) {
    const base = (domain || "https://eu.infisical.com").replace(/\/+$/, "").replace(/\/api$/, "");
    const q = new URLSearchParams({
      ...project,
      environment: env,
      secretPath: path,
      viewSecretValue: "false",
    });
    let res;
    try {
      res = await fetchImpl(`${base}/api/v3/secrets/raw?${q}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch (e) {
      return { ok: false, reason: oneLine(e.message) };
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, reason: oneLine(body.message || `HTTP ${res.status}`) };
    return {
      ok: true,
      names: new Map((body.secrets ?? []).map((s) => [s.secretKey, s.updatedAt ?? null])),
    };
  }
  if (!project.workspaceId)
    return {
      ok: false,
      reason:
        "the CLI needs INFISICAL_PROJECT_ID, or INFISICAL_PROJECT_ID_<SLUG> for a named project (a slug works with INFISICAL_TOKEN only)",
    };
  const r = run("infisical", [
    "secrets",
    `--projectId=${project.workspaceId}`,
    `--env=${env}`,
    `--path=${path}`,
    "--silent",
    "-o",
    "json",
  ]);
  if (!r.ok) return { ok: false, reason: r.error };
  try {
    const keys = JSON.parse(r.stdout).map((s) => s.secretKey);
    return { ok: true, names: new Map(keys.map((k) => [k, null])) };
  } catch {
    return { ok: false, reason: "unrecognised infisical output" };
  }
}

// ---- Encore ----

const TYPES = ["production", "development", "local", "preview"];
const TYPE_ALIASES = { prod: "production", dev: "development", pr: "preview", local: "local" };
const isSet = (cell = "") => /^(✓|✔|✅|yes|y|true|set)$/i.test(cell);

/**
 * Parse `encore secret list`'s table: header `Secret Key  Production  Development  Local  Preview
 * Specific Envs`, then one row per name with a set / unset mark per type and, last, any
 * environment-specific overrides. Returns name → { types: Set, envs: Set }.
 */
export function parseSecretList(text) {
  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const head = lines.findIndex((l) => /^secret key\b/i.test(l));
  if (head < 0)
    throw new Error("unrecognised `encore secret list` output (no 'Secret Key' header)");
  const out = new Map();
  for (const line of lines.slice(head + 1)) {
    const [name, ...cells] = line.split(/\s+/);
    if (!name || !/^[A-Za-z0-9_]+$/.test(name)) continue;
    const types = new Set(TYPES.filter((_, i) => isSet(cells[i])));
    const envs = new Set(
      cells
        .slice(TYPES.length)
        .join(" ")
        .split(/[\s,]+/)
        .filter(Boolean),
    );
    out.set(name, { types, envs });
  }
  return out;
}

/** Does an Encore destination (`env:<name>` or `type:<a,b>`) have a value for this name? */
export function encoreHas(entry, at, envTypes = {}) {
  if (!entry) return false;
  if (at.startsWith("env:")) {
    const env = at.slice(4);
    return entry.envs.has(env) || (envTypes[env] ? entry.types.has(envTypes[env]) : false);
  }
  return at
    .slice(5)
    .split(",")
    .every((t) => entry.types.has(TYPE_ALIASES[t] ?? t));
}

export function listEncore({ root, run = runCommand }) {
  const r = run("encore", ["secret", "list"], { cwd: join(root, "services") });
  if (!r.ok) return { ok: false, reason: r.error };
  try {
    return { ok: true, table: parseSecretList(r.stdout) };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}

// ---- Cloudflare Workers ----

/** `wrangler secret list --name <worker> --format json`: [{ name, type }]. No time is shown. */
export function listWorker({ root, worker, run = runCommand, wrangler = process.env.WRANGLER }) {
  const local = join(root, "apps/academorix/landing/node_modules/.bin/wrangler");
  const [cmd, ...pre] = (wrangler || (existsSync(local) ? local : "pnpm exec wrangler")).split(
    /\s+/,
  );
  const r = run(cmd, [...pre, "secret", "list", "--name", worker, "--format", "json"], {
    cwd: join(root, "apps/academorix/landing"),
  });
  if (!r.ok) return { ok: false, reason: r.error };
  try {
    const list = JSON.parse(r.stdout.slice(r.stdout.indexOf("[")));
    return { ok: true, names: new Map(list.map((s) => [s.name, null])) };
  } catch {
    return { ok: false, reason: "unrecognised wrangler output" };
  }
}

// ---- AWS Secrets Manager ----

/** describe-secret (metadata only): present + LastChangedDate, or absent. */
export function listAws({ id, region, run = runCommand }) {
  const r = run("aws", [
    "secretsmanager",
    "describe-secret",
    "--region",
    region,
    "--secret-id",
    id,
    "--query",
    "{n:Name,t:LastChangedDate}",
    "--output",
    "json",
  ]);
  if (!r.ok) {
    if (/ResourceNotFoundException/.test(r.error)) return { ok: true, names: new Map() };
    return { ok: false, reason: r.error };
  }
  try {
    const { t } = JSON.parse(r.stdout);
    return {
      ok: true,
      names: new Map([
        [id, t ? new Date(typeof t === "number" ? t * 1000 : t).toISOString() : null],
      ]),
    };
  } catch {
    return { ok: false, reason: "unrecognised aws output" };
  }
}

// ---- AWS SSM Parameter Store (the Plan B self-host SecureStrings, ACA-3137) ----

/**
 * describe-parameters under one folder (`/academorix/selfhost/<stage>/secrets`): metadata only, so a value is never
 * asked for. Names map to LastModifiedDate, keyed by the full parameter name (the manifest row's `at`).
 */
export function listSsm({ path, region, run = runCommand }) {
  const r = run("aws", [
    "ssm",
    "describe-parameters",
    "--region",
    region,
    "--parameter-filters",
    `Key=Path,Option=OneLevel,Values=${path}`,
    "--query",
    "Parameters[].{n:Name,t:LastModifiedDate}",
    "--output",
    "json",
  ]);
  if (!r.ok) return { ok: false, reason: r.error };
  try {
    return {
      ok: true,
      names: new Map(
        JSON.parse(r.stdout).map(({ n, t }) => [
          n,
          t ? new Date(typeof t === "number" ? t * 1000 : t).toISOString() : null,
        ]),
      ),
    };
  } catch {
    return { ok: false, reason: "unrecognised aws ssm output" };
  }
}

// ---- Expo EAS ----

/** `eas env:list <env> --format short`: NAME=value lines; only the names are kept. */
export function parseEasList(text) {
  const names = new Map();
  for (const line of text.split("\n")) {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=/);
    if (m) names.set(m[1], null);
  }
  return names;
}

export function listEas({ root, environment, run = runCommand }) {
  const [cmd, ...pre] = (process.env.EAS || "npx --yes eas-cli").split(/\s+/);
  const r = run(
    cmd,
    [
      ...pre,
      "env:list",
      environment,
      "--scope",
      "project",
      "--format",
      "short",
      "--non-interactive",
    ],
    {
      cwd: process.env.EAS_PROJECT_DIR || join(root, "apps/academorix/mobile"),
    },
  );
  if (!r.ok) return { ok: false, reason: r.error };
  return { ok: true, names: parseEasList(r.stdout) };
}

// ---- GitHub Actions ----

/** `gh secret list --json name,updatedAt` for the repository or one environment. */
export function listGithub({ repo, at, run = runCommand }) {
  const scope = at === "repo" ? [] : ["--env", at.slice(4)];
  const r = run("gh", ["secret", "list", "--repo", repo, ...scope, "--json", "name,updatedAt"]);
  if (!r.ok) return { ok: false, reason: r.error };
  try {
    return {
      ok: true,
      names: new Map(JSON.parse(r.stdout).map((s) => [s.name, s.updatedAt ?? null])),
    };
  } catch {
    return { ok: false, reason: "unrecognised gh output" };
  }
}

// ---- The box ----

export function listBox() {
  return {
    ok: false,
    reason:
      "owner-only file on box 1; copied by hand until the run-time read lands (apps/academorix/docs/src/internal/runbooks/secrets-sync.md, box proposal)",
  };
}
