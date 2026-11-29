#!/usr/bin/env node
// Deploy-time migration-order guard (ACA-2851), run before every backend roll (backend.yml deploy job,
// tools/box/academorix-deploy, tools/scripts/deploy-backend.sh).
//
// Encore records the migrations it applied per database (schema_migrations) and runs only the files numbered above
// the highest. Before the roll this asks the environment which versions every database has applied and compares the
// release against each database's APPLIED SET, file by file (round 2, wave c2, CTO 29 Nov 2026, FIG-88):
//   - a release migration numbered above the highest applied version passes (this roll runs it);
//   - a release migration that is already in the applied set passes, so rolling forward after a rollback and retrying
//     after a roll that migrated and then failed both go through;
//   - an UNAPPLIED release migration numbered at or below the highest applied version is flagged (Encore would skip
//     it: silent drift), naming the service, the exact file, why it is not in the applied set and the next free number.
// The applied set (migration-order-lib.mjs appliedSet): the recorded versions (Encore keeps one row, the last applied),
// plus, below it, every file that no commit on the first-parent line of the release or of the deployed revision moved
// past without carrying (a commit holding a higher migration, at most the highest, but not that file). A shallow
// clone cannot prove that, so it is a problem like any other unreadable input.
//
//   node ci/scripts/migration-deploy-guard.mjs --env <encore env> --release <full sha> [--app academorix-xt52] [--git-dir <dir>]
//   node ci/scripts/migration-deploy-guard.mjs --dry-run --env <env> --release <sha> [--deployed-sha <sha>] [--applied <file.json>]
//
// What it reads (CTO ruling 29 Nov 2026, FIG-88: no database credential on the box or in CI):
//   - the deployed revision: GET <base>/health ("revision", the commit the environment serves);
//   - every database's applied versions: GET <base>/internal/deploy/migrations, ONE call per environment, with
//     DEPLOY_GUARD_TOKEN from the environment (GitHub Environment secret; Infisical <env>:/box/deploy through
//     tools/box/deploy-guard-env; Infisical <env>:/ci for the hand deploy) in X-Deploy-Guard-Token. The token is
//     never an argument, never read from a file, never printed. The endpoint (services/platform/config/
//     deploy-guard.ts) answers migration versions and nothing else;
//   - <base> is DEPLOY_GUARD_BASE_URL when set (an https origin), else https://<env>-<app>.encr.app, Encore's own
//     URL of the environment;
//   - git: rev-parse, ls-tree, grep, cat-file and log only. It never writes, and sends nothing but two GETs.
//
// ADVISORY or BLOCKING. The ONE switch is ci/migration-guard.json ({"mode": "advisory" | "blocking"}) in the
// RELEASE being rolled out, so the same commit decides for CI, the box and the hand deploy alike; flipping it is a
// reviewed change (docs/runbooks/ci.md 8a). No file in the release: advisory. A file it cannot read: blocking.
//   - advisory (the default until the endpoint is live on staging and production): every problem is printed as a
//     warning (a GitHub annotation in Actions) and the roll goes on, exit 0. That includes the deploy environment's
//     own settings: a DEPLOY_GUARD_BASE_URL that is not an https origin, no token;
//   - blocking: every problem REFUSES the roll, exit 1. It fails closed: a bad DEPLOY_GUARD_BASE_URL, no token, an
//     unreadable /health or endpoint, a wrong token (404), a deployed revision git does not have, a database the
//     endpoint could not read, a dirty schema_migrations, a migration folder it cannot map: each refuses; it never
//     skips; a shallow clone (the history that proves the applied set is incomplete) refuses too. The one exception
//     is a database the deployed revision does not declare at all: it is new, and Encore runs every file.
// The mode is read before anything else the deploy environment supplies, so only the command line itself can stop an
// advisory roll:
//   - a wrong argument (--env, --release, --app, --dry-run inputs): exit 2;
//   - --release naming a commit git does not have: exit 1 whatever the mode, the ONE exception to "advisory only
//     warns". The mode lives in that commit, so the guard cannot know it, and it never guesses one. None of the three
//     callers can hit it: backend.yml checks the release out (full history), deploy-backend.sh resolves it with
//     git rev-parse in the checkout it runs from, and academorix-deploy (which passes its hub as --git-dir) reads the
//     mode itself and treats any non-zero exit as a warning in advisory mode.
//
// --dry-run (local use): the same reads and the same verdicts; it may also take the deployed revision
// (--deployed-sha) and the applied versions (--applied, JSON {"<database>": <version> | [<versions>] | null}: one
// number is what Encore records, a list is a whole applied set) by hand. Both are refused without --dry-run, so a
// deploy can never be fed them.
//
// Exit: 0 the roll may go (advisory: possibly with warnings), 1 REFUSE the roll (blocking, or a release commit git
// does not have), 2 a wrong command line.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import {
  deployVerdict,
  makeGit,
  makeTreeReader,
  ranges,
  resolveCommit,
  revDatabases,
  revDeclarations,
  revInventory,
  revMigrationHistory,
  serviceOf,
} from "./migration-order-lib.mjs";

export const DEFAULT_APP = "academorix-xt52";
/** The one switch, read from the release commit. */
export const MODE_FILE = "ci/migration-guard.json";
export const MODES = ["advisory", "blocking"];
/** The endpoint's path and the header its token goes in. */
export const MIGRATIONS_PATH = "/internal/deploy/migrations";
export const TOKEN_HEADER = "X-Deploy-Guard-Token";
const ENV_NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;
const SHA = /^[0-9a-f]{40}$/;
const DB_NAME = /^[A-Za-z0-9_-]{1,63}$/;

/** Text safe to print: no secret given, no connection string, one line, short. */
export function scrub(text, secrets = []) {
  let t = String(text ?? "");
  for (const s of secrets) if (s && s.length >= 4) t = t.split(s).join("<redacted>");
  return t
    .replace(/postgres(?:ql)?:\/\/\S+/gi, "postgres://<redacted>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

/**
 * The environment's base URL: DEPLOY_GUARD_BASE_URL (an https origin: no path, query, fragment or user) or
 * Encore's own URL of the environment. Throws on a value that is not an https origin.
 */
export function baseUrlOf(envName, app, configured) {
  const given = (configured ?? "").trim();
  if (given === "") return `https://${envName}-${app}.encr.app`;
  let u;
  try {
    u = new URL(given);
  } catch {
    throw new Error("DEPLOY_GUARD_BASE_URL is not a URL");
  }
  if (
    u.protocol !== "https:" ||
    u.username !== "" ||
    u.password !== "" ||
    (u.pathname !== "/" && u.pathname !== "") ||
    u.search !== "" ||
    u.hash !== ""
  )
    throw new Error(
      "DEPLOY_GUARD_BASE_URL must be an https origin, like https://staging.api.example.com",
    );
  return u.origin;
}

/**
 * The mode the release asks for: its ci/migration-guard.json. Missing: advisory (a release from before the switch
 * existed). Present but unreadable or not one of MODES: blocking (fails safe).
 * @returns {{ mode: "advisory" | "blocking", source: string }}
 */
export function releaseMode(git, release) {
  const ls = git(["ls-tree", "-z", release, "--", MODE_FILE], { allowFail: true });
  if (ls.status !== 0)
    return { mode: "blocking", source: `${MODE_FILE} unreadable at the release` };
  const rec = ls.stdout.split("\0").find(Boolean);
  if (!rec) return { mode: "advisory", source: `no ${MODE_FILE} in the release (default)` };
  const [, type, blob] = rec.slice(0, rec.indexOf("\t")).split(" ");
  if (type !== "blob") return { mode: "blocking", source: `${MODE_FILE} is not a file` };
  const body = git(["cat-file", "blob", blob], { allowFail: true });
  if (body.status !== 0)
    return { mode: "blocking", source: `${MODE_FILE} unreadable at the release` };
  let doc;
  try {
    doc = JSON.parse(body.stdout);
  } catch {
    return { mode: "blocking", source: `${MODE_FILE} is not JSON` };
  }
  const mode = doc && typeof doc === "object" && !Array.isArray(doc) ? doc.mode : undefined;
  if (!MODES.includes(mode))
    return { mode: "blocking", source: `${MODE_FILE} has no "mode" of ${MODES.join(" or ")}` };
  return { mode, source: `${MODE_FILE} at the release` };
}

/** GET the environment's /health and return its "revision" (a full sha), or throw. */
export async function fetchRevision(url, fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(url, {
    method: "GET",
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`${url} answered HTTP ${res.status}`);
  const body = await res.json();
  const rev = body && typeof body === "object" ? body.revision : undefined;
  if (typeof rev !== "string" || !SHA.test(rev))
    throw new Error(`${url} has no full commit sha in "revision"`);
  return rev;
}

/**
 * The endpoint's answer → readApplied-shaped results per database. Strict: exactly `{ databases: [...] }`, each
 * entry exactly name, state, versions (ascending whole numbers), highest (the last, or null) and dirty. Throws on
 * anything else, so a changed or foreign answer is never read as "nothing applied".
 */
export function parseMigrationsAnswer(body) {
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new Error("the answer is not a JSON object");
  if (Object.keys(body).join(",") !== "databases" || !Array.isArray(body.databases))
    throw new Error('the answer is not exactly { "databases": [...] }');
  const out = new Map();
  for (const d of body.databases) {
    if (!d || typeof d !== "object" || Array.isArray(d))
      throw new Error("a database entry is not an object");
    const keys = Object.keys(d).sort().join(",");
    if (keys !== "dirty,highest,name,state,versions")
      throw new Error(`a database entry has the fields ${keys || "(none)"}`);
    if (typeof d.name !== "string" || !DB_NAME.test(d.name))
      throw new Error("a database entry has no valid name");
    if (out.has(d.name)) throw new Error(`database ${d.name} is listed twice`);
    if (!Array.isArray(d.versions) || typeof d.dirty !== "boolean")
      throw new Error(`database ${d.name}: versions or dirty malformed`);
    let previous = -1;
    for (const v of d.versions) {
      if (!Number.isSafeInteger(v) || v < 0 || v <= previous)
        throw new Error(`database ${d.name}: versions are not ascending whole numbers`);
      previous = v;
    }
    const last = d.versions.length ? d.versions[d.versions.length - 1] : null;
    if (d.highest !== last) throw new Error(`database ${d.name}: highest is not the last version`);
    if (d.state === "read")
      out.set(d.name, { state: "read", version: last, dirty: d.dirty, versions: [...d.versions] });
    else if (d.state === "unreadable")
      out.set(d.name, {
        state: "unreadable",
        reason: "the environment's endpoint could not read this database in time",
      });
    else throw new Error(`database ${d.name}: unknown state`);
  }
  return out;
}

/** GET the endpoint once with the token in its header; the parsed answer, or throw (never with the token). */
export async function fetchApplied(url, token, fetchImpl = globalThis.fetch) {
  let failure = "";
  const res = await fetchImpl(url, {
    method: "GET",
    redirect: "error",
    headers: { [TOKEN_HEADER]: token, Accept: "application/json" },
    signal: AbortSignal.timeout(60_000),
  }).catch((e) => {
    // Only a scrubbed message leaves: the original error (which may quote the request) is dropped on purpose.
    failure = scrub(e instanceof Error ? e.message : String(e), [token]);
    return null;
  });
  if (res === null) throw new Error(failure || "the request failed");
  if (res.status === 404)
    throw new Error(
      `${url} answered 404: DeployGuardToken is unset on that environment, or DEPLOY_GUARD_TOKEN does not match it`,
    );
  if (!res.ok) throw new Error(`${url} answered HTTP ${res.status}`);
  let body;
  try {
    body = await res.json();
  } catch {
    throw new Error(`${url} did not answer JSON`);
  }
  return parseMigrationsAnswer(body);
}

/**
 * Parse --applied JSON into the endpoint-shaped results: `{"db": version | [versions] | null}`. One number is what
 * Encore records (the last applied); a list (ascending whole numbers) is a whole applied set; null is no table yet.
 */
export function appliedFromJson(text) {
  const doc = JSON.parse(text);
  if (!doc || typeof doc !== "object" || Array.isArray(doc))
    throw new Error("--applied must be a JSON object");
  const out = new Map();
  for (const [db, v] of Object.entries(doc)) {
    if (v === null) out.set(db, { state: "read", version: null, dirty: false, versions: [] });
    else if (Number.isSafeInteger(v) && v >= 0)
      out.set(db, { state: "read", version: v, dirty: false, versions: [v] });
    else if (
      Array.isArray(v) &&
      v.length > 0 &&
      v.every((n, i) => Number.isSafeInteger(n) && n >= 0 && (i === 0 || n > v[i - 1]))
    )
      out.set(db, { state: "read", version: v[v.length - 1], dirty: false, versions: [...v] });
    else
      throw new Error(
        `--applied: ${db} must be a whole number, a non-empty ascending list of them, or null`,
      );
  }
  return out;
}

/** One-line GitHub annotation text (no newlines, % escaped as Actions asks). */
function annotation(text) {
  return text.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

/**
 * The guard. Returns `{ code, lines, mode }`.
 * @param {string[]} argv
 * @param {object} [deps] injectable for tests
 */
export async function main(argv, deps = {}) {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetch ?? globalThis.fetch;
  const readFile = deps.readFile ?? ((p) => readFileSync(p, "utf8"));
  const lines = [];
  const say = (l) => lines.push(`migration-deploy-guard: ${l}`);
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        env: { type: "string" },
        release: { type: "string" },
        app: { type: "string", default: DEFAULT_APP },
        "git-dir": { type: "string" },
        "dry-run": { type: "boolean", default: false },
        "deployed-sha": { type: "string" },
        applied: { type: "string" },
      },
    }));
  } catch (e) {
    say(e instanceof Error ? e.message : String(e));
    return { code: 2, lines, mode: null };
  }
  const dry = values["dry-run"] === true;
  const envName = values.env ?? "";
  const release = values.release ?? "";
  const app = values.app ?? DEFAULT_APP;
  if (!ENV_NAME.test(envName)) {
    say(`--env must be an Encore environment name (got '${envName}')`);
    return { code: 2, lines, mode: null };
  }
  if (!SHA.test(release)) {
    say(`--release must be a full 40-hex commit sha (got '${release}')`);
    return { code: 2, lines, mode: null };
  }
  if (!ENV_NAME.test(app)) {
    say(`--app must be an Encore app id (got '${app}')`);
    return { code: 2, lines, mode: null };
  }
  if (!dry && (values["deployed-sha"] !== undefined || values.applied !== undefined)) {
    say(
      "--deployed-sha and --applied are for --dry-run only: a deploy reads both from the environment",
    );
    return { code: 2, lines, mode: null };
  }
  const token = (env.DEPLOY_GUARD_TOKEN ?? "").trim();
  const tag = dry ? "DRY-RUN " : "";
  const git = deps.git ?? makeGit({ gitDir: values["git-dir"] });
  const actions = env.GITHUB_ACTIONS === "true";

  // The release decides the mode; a release git does not have cannot say, so that one refuses whatever the mode
  // (the one documented exception; none of the three callers can hit it, see the header).
  if (resolveCommit(git, release) !== release) {
    say(
      `${tag}REFUSE the roll of ${release.slice(0, 10)} to ${envName}: git does not have the release commit, so its mode (${MODE_FILE}) cannot be read (the one case that stops even an advisory roll: --release must name a commit of this checkout or --git-dir)`,
    );
    return { code: 1, lines, mode: null };
  }
  const { mode, source } = releaseMode(git, release);
  say(`${tag}mode ${mode.toUpperCase()} (${source})`);
  const problems = [];
  /** Report and decide. Advisory: warnings, exit 0. Blocking: REFUSED lines, exit 1. */
  const finish = (allowedText) => {
    if (problems.length === 0) {
      say(`${tag}ALLOWED: ${allowedText}`);
      return { code: 0, lines, mode };
    }
    if (mode === "advisory") {
      for (const p of problems) {
        say(`${tag}WARNING (advisory; blocking mode would refuse): ${p}`);
        if (actions)
          lines.push(
            `::warning title=Migration-order guard (advisory)::${annotation(scrub(p, [token]))}`,
          );
      }
      say(
        `${tag}ADVISORY: ${problems.length} problem(s) above; the roll of ${release.slice(0, 10)} to ${envName} goes on (mode ${mode}, ${MODE_FILE})`,
      );
      return { code: 0, lines, mode };
    }
    for (const p of problems) say(`${tag}REFUSED ${p}`);
    say(
      `${tag}REFUSE the roll of ${release.slice(0, 10)} to ${envName}: ${problems.length} problem(s) above`,
    );
    return { code: 1, lines, mode };
  };

  // 0. Where to ask: a deploy-environment setting, so it is judged by the mode (advisory warns, blocking refuses).
  let base;
  try {
    base = baseUrlOf(envName, app, env.DEPLOY_GUARD_BASE_URL);
  } catch (e) {
    problems.push(
      `${scrub(e instanceof Error ? e.message : String(e), [token])}: the environment cannot be asked (fix the deploy environment's DEPLOY_GUARD_BASE_URL or unset it)`,
    );
    return finish("");
  }

  // 1. The release: its databases and their migration files.
  let rel;
  try {
    rel = revDatabases(git, release);
  } catch (e) {
    problems.push(
      `cannot read the release's migrations: ${scrub(e instanceof Error ? e.message : String(e))}`,
    );
    return finish("");
  }
  if (rel.problems.length) {
    for (const p of rel.problems) problems.push(p);
    problems.push("a migration folder the guard cannot map to one database (fix the declaration)");
    return finish("");
  }

  // 2. The deployed revision: the environment's own /health.
  let deployedSha;
  const healthUrl = `${base}/health`;
  if (dry && values["deployed-sha"] !== undefined) {
    deployedSha = values["deployed-sha"];
    if (!SHA.test(deployedSha)) {
      say(`--deployed-sha must be a full 40-hex commit sha (got '${deployedSha}')`);
      return { code: 2, lines, mode };
    }
  } else {
    try {
      deployedSha = await fetchRevision(healthUrl, fetchImpl);
    } catch (e) {
      problems.push(
        `cannot read the deployed revision from ${healthUrl} (${scrub(e instanceof Error ? e.message : String(e), [token])}); without it no migration can be classified`,
      );
      return finish("");
    }
  }
  if (resolveCommit(git, deployedSha) !== deployedSha) {
    problems.push(
      `git does not have the deployed revision ${deployedSha} (fetch it; the guard never guesses)`,
    );
    return finish("");
  }
  let deployedInv;
  let deployedNames;
  try {
    deployedInv = revInventory(git, deployedSha);
    deployedNames = new Set(
      revDeclarations(git, deployedSha)
        .filter((d) => d && !d.unparsed)
        .map((d) => d.name),
    );
  } catch (e) {
    problems.push(
      `cannot read the deployed revision's migrations: ${scrub(e instanceof Error ? e.message : String(e))}`,
    );
    return finish("");
  }
  say(
    `${tag}env ${envName}, release ${release.slice(0, 10)}, deployed ${deployedSha.slice(0, 10)}${dry && values["deployed-sha"] !== undefined ? " (given by hand)" : ` (from ${healthUrl})`}, ${rel.databases.length} databases`,
  );

  // 3. The applied versions: one GET to the environment's endpoint (or --applied in a dry run).
  let applied = new Map();
  const migrationsUrl = `${base}${MIGRATIONS_PATH}`;
  if (dry && values.applied !== undefined) {
    try {
      applied = appliedFromJson(readFile(values.applied));
    } catch (e) {
      say(`--applied: ${e instanceof Error ? e.message : String(e)}`);
      return { code: 2, lines, mode };
    }
  } else if (token === "") {
    problems.push(
      "no DEPLOY_GUARD_TOKEN in the deploy environment (GitHub Environment secret / Infisical <env>:/box/deploy or <env>:/ci): the applied versions cannot be read",
    );
    return finish("");
  } else {
    try {
      applied = await fetchApplied(migrationsUrl, token, fetchImpl);
    } catch (e) {
      problems.push(
        `cannot read the applied versions from ${migrationsUrl} (${scrub(e instanceof Error ? e.message : String(e), [token])})`,
      );
      return finish("");
    }
  }

  // 4. The history that proves the applied set below each database's highest: the first-parent line of the release
  // and of the deployed revision (read-only git log). A shallow clone cannot prove it: a problem like any other.
  let history;
  try {
    history = revMigrationHistory(git, [release, deployedSha]);
  } catch (e) {
    problems.push(
      `cannot read the migration history: ${scrub(e instanceof Error ? e.message : String(e))}`,
    );
    return finish("");
  }
  if (history.shallow) {
    problems.push(
      "the git history is shallow (or git cannot say), so the applied set below each database's highest cannot be proven file by file (fetch the full history: fetch-depth 0, git fetch --unshallow)",
    );
    return finish("");
  }

  // 5. The verdict: the release against each database's applied set, file by file.
  const v = deployVerdict({
    release: rel.databases,
    deployed: deployedInv,
    deployedNames,
    applied,
    history,
    treeOf: makeTreeReader(git),
  });
  for (const db of rel.databases) {
    const a = applied.get(db.name);
    const set = v.sets.get(db.name);
    const state = !a
      ? "not read"
      : a.state === "read"
        ? `applied ${a.version ?? "none"}${a.dirty ? " (dirty)" : ""}${
            set
              ? `; release files in the applied set: ${ranges(set.applied) || "none"}${set.unapplied.length ? `; NOT applied: ${ranges(set.unapplied)}` : ""}`
              : ""
          }`
        : "unreadable";
    say(`${tag}${serviceOf(db.dir)} (${db.name}): ${state}`);
  }
  for (const n of v.notes) say(`${tag}note: ${n}`);
  for (const w of v.warnings) say(`${tag}warning: ${w}`);
  for (const r of v.refusals)
    problems.push(
      `${r.service}${r.file ? `: ${r.reason}. Renumber it to ${r.nextFree} (the next free number).` : ` (${r.db}): ${r.reason}`}`,
    );
  return finish(
    `no unapplied migration at or below a database's highest applied version (${rel.databases.length} databases)`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const r = await main(process.argv.slice(2));
  for (const l of r.lines) (r.code ? console.error : console.log)(l);
  process.exit(r.code);
}
