#!/usr/bin/env node
// Deploy-time migration-order guard (ACA-2851), run before every backend roll (backend.yml deploy job,
// packages/academorix/cli/src/core/scripts/box/academorix-deploy, packages/academorix/cli/src/core/scripts/deploy/deploy-backend.sh).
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
//   node packages/academorix/cli/src/core/scripts/check/migration-deploy-guard.mjs --env <encore env> --release <full sha> [--app academorix-xt52] [--git-dir <dir>]
//   node packages/academorix/cli/src/core/scripts/check/migration-deploy-guard.mjs --dry-run --env <env> --release <sha> [--deployed-sha <sha>] [--applied <file.json>]
//
// What it reads (CTO ruling 29 Nov 2026, FIG-88: no database credential on the box or in CI):
//   - the deployed revision: GET <base>/health ("revision", the commit the environment serves);
//   - every database's applied versions: GET <base>/internal/deploy/migrations, ONE call per environment, with
//     DEPLOY_GUARD_TOKEN from the environment (GitHub Environment secret; Infisical <env>:/box/deploy through
//     packages/academorix/cli/src/core/scripts/box/deploy-guard-env; Infisical <env>:/ci for the hand deploy) in X-Deploy-Guard-Token. The token is
//     never an argument, never read from a file, never printed. The endpoint (services/platform/config/
//     deploy-guard.ts) answers migration versions and nothing else;
//   - <base> is DEPLOY_GUARD_BASE_URL when set (an https origin), else https://<env>-<app>.encr.app, Encore's own
//     URL of the environment;
//   - git: rev-parse, ls-tree, grep, cat-file and log only. It never writes, and sends nothing but two GETs.
//
// ADVISORY or BLOCKING. The ONE switch is packages/academorix/cli/src/config/ci/migration-guard.json ({"mode": "advisory" | "blocking"}) in the
// RELEASE being rolled out, so the same commit decides for CI, the box and the hand deploy alike; flipping it is a
// reviewed change (apps/academorix/docs/src/internal/runbooks/ci.md 8a). No file in the release: advisory. A file it cannot read: blocking.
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
// THE ROLL LEDGER (round 3, CTO Idris 29 Nov 2026, FIG-88). A third GET, GET <base>/internal/deploy/rolls with the same
// token, reads the environment's roll ledger: one record per successful roll, written by the deploy paths after the roll
// (packages/academorix/cli/src/core/scripts/check/migration-roll-ledger.mjs), holding for every database the files the rolled commit carries (name +
// SHA-256) and the applied version the server read. Per database, versions above its FIRST recorded version are judged
// from the ledger, at or below it from the git inference above (history older than the ledger); the output names that
// boundary. Plus the hash rule: a release file at or below the highest applied is refused when the ledger holds its
// number with another name or another SHA-256. A record's commit, deploy and applied versions are the server's own; its
// file lists are the writer's, so where git has the commit the guard uses the commit's own files (and reports a record
// that differs); a record git cannot confirm never proves a file ran and can only add refusals (migration-order-lib.mjs
// ledgerView, ledgerJudge). Before any record exists (the first
// roll after r3 lands writes the first), or when the deployed build has no ledger route (404 from a build before r3),
// every database is judged as in round 2, and the output says so.
//
// THE RETIRE LIST (round 4, CTO Idris 29 Nov 2026, FIG-88). The ledger is append-only even for its owner, so a bad record
// (a forged file list, a writer fault, a row a later reader cannot parse) is RETIRED, never edited: two people sign a
// retire of that record (packages/academorix/cli/src/core/scripts/check/migration-retire.mjs, POST <base>/internal/deploy/retires; apps/academorix/docs/src/internal/runbooks/ci.md 8a)
// and from then on the ledger answer carries it as `retired`. The guard prints each one (`ledger: record #n RETIRED
// (retire #m, <time>, proposed by <a>, approved by <b>: <reason>); ignored ...`) and takes proofs away with it
// (migration-order-lib.mjs ledgerView): nothing the record says is used and no range recorded before it proves a file
// ran any more (its refusals stay), so a retire never makes an unapplied file pass. A record the deployed build cannot read is served as `unreadable` (id + digest) and is a problem like any other
// unreadable input (advisory warns, blocking refuses), naming what a retire needs.
//
// --dry-run (local use): the same reads and the same verdicts; it may also take the deployed revision
// (--deployed-sha) and the applied versions (--applied, JSON {"<database>": <version> | [<versions>] | null}: one
// number is what Encore records, a list is a whole applied set) and the ledger (--ledger, one GET answer as JSON) by
// hand. All three are refused without --dry-run, so a deploy can never be fed them.
//
// Exit: 0 the roll may go (advisory: possibly with warnings), 1 REFUSE the roll (blocking, or a release commit git
// does not have), 2 a wrong command line.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import {
  deployVerdict,
  makeBlobHasher,
  makeGit,
  makeTreeReader,
  ranges,
  resolveCommit,
  revDatabases,
  revDeclarations,
  revInventory,
  revLedgerDatabases,
  revMigrationHistory,
  serviceOf,
  treeDigest,
  upFiles,
} from "./migration-order-lib.mjs";

export const DEFAULT_APP = "academorix-xt52";
/** The one switch, read from the release commit. */
export const MODE_FILE = "packages/academorix/cli/src/config/ci/migration-guard.json";
export const MODES = ["advisory", "blocking"];
/** The endpoint's path and the header its token goes in. */
export const MIGRATIONS_PATH = "/internal/deploy/migrations";
/** The roll ledger's path (round 3); the same token and header. */
export const LEDGER_PATH = "/internal/deploy/rolls";
/** Records per ledger page asked for, and the most pages read (a longer ledger is a problem, never cut short). */
export const LEDGER_PAGE = 500;
export const LEDGER_MAX_PAGES = 400;
const SHA256 = /^[0-9a-f]{64}$/;
const UP_FILE = /^\d{1,15}_[A-Za-z0-9_.-]{1,200}\.up\.sql$/;
const WRITERS = ["ci", "box", "hand"];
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
 * The mode the release asks for: its packages/academorix/cli/src/config/ci/migration-guard.json. Missing: advisory (a release from before the switch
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

function exactKeys(v, keys) {
  return Object.keys(v).sort().join(",") === [...keys].sort().join(",");
}

const RETIRE_PERSON = /^[a-z][a-z0-9-]{1,31}$/;
const RETIRE_REASON = /^[\x20-\x7e]{10,500}$/;

/**
 * One page of GET /internal/deploy/rolls, strictly: exactly `{ env, records, trees, next }`, plus `retired` and
 * `unreadable` when the page has any (round 4); every record exactly id, env, sha, deployId, writer, at, digest,
 * databases (ids ascending, above `after`); every database entry exactly name, tree, files, applied, dirty, state; every
 * tree named is present and its files hash to its digest; every retired entry exactly id, retire, reason, proposer,
 * approver, at; every unreadable entry exactly id, digest; no id twice across the three; `next` at or after the page's
 * last id. Throws on anything else, so a changed or foreign answer is never read as "no ledger".
 * @returns {{ records: Array<object>, trees: Map<string, Array<{ file: string, sha256: string }>>, retired: Array<object>, unreadable: Array<{ id: number, digest: string | null }>, next: number | null }}
 */
export function parseLedgerPage(body, envName, after = 0) {
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new Error("the ledger answer is not a JSON object");
  const keys = Object.keys(body);
  const required = ["env", "records", "trees", "next"];
  if (
    !required.every((k) => keys.includes(k)) ||
    !keys.every((k) => required.includes(k) || k === "retired" || k === "unreadable")
  )
    throw new Error(
      "the ledger answer is not exactly { env, records, trees, next } (plus retired / unreadable)",
    );
  if (body.env !== envName) throw new Error(`the ledger answer is for another environment`);
  if (!Array.isArray(body.records)) throw new Error("the ledger records are not a list");
  if (!body.trees || typeof body.trees !== "object" || Array.isArray(body.trees))
    throw new Error("the ledger trees are not an object");
  const trees = new Map();
  for (const [digest, list] of Object.entries(body.trees)) {
    if (!SHA256.test(digest) || !Array.isArray(list)) throw new Error("a ledger tree is malformed");
    const files = [];
    for (const pair of list) {
      if (
        !Array.isArray(pair) ||
        pair.length !== 2 ||
        typeof pair[0] !== "string" ||
        !UP_FILE.test(pair[0]) ||
        typeof pair[1] !== "string" ||
        !SHA256.test(pair[1])
      )
        throw new Error(`ledger tree ${digest.slice(0, 12)}: a file is malformed`);
      files.push({ file: pair[0], sha256: pair[1] });
    }
    if (treeDigest(files) !== digest)
      throw new Error(`ledger tree ${digest.slice(0, 12)}: its files do not hash to its digest`);
    trees.set(digest, files);
  }
  const records = [];
  let previous = after;
  for (const r of body.records) {
    if (!r || typeof r !== "object" || Array.isArray(r))
      throw new Error("a ledger record is not an object");
    if (!exactKeys(r, ["id", "env", "sha", "deployId", "writer", "at", "digest", "databases"]))
      throw new Error("a ledger record has unexpected fields");
    if (!Number.isSafeInteger(r.id) || r.id <= previous)
      throw new Error("ledger record ids are not ascending");
    previous = r.id;
    if (r.env !== envName) throw new Error(`ledger record #${r.id} is for another environment`);
    if (typeof r.sha !== "string" || !SHA.test(r.sha))
      throw new Error(`ledger record #${r.id}: sha malformed`);
    if (!WRITERS.includes(r.writer)) throw new Error(`ledger record #${r.id}: writer malformed`);
    if (typeof r.at !== "string" || typeof r.deployId !== "string" || typeof r.digest !== "string")
      throw new Error(`ledger record #${r.id}: at, deployId or digest malformed`);
    if (!Array.isArray(r.databases)) throw new Error(`ledger record #${r.id}: databases malformed`);
    const databases = new Map();
    for (const d of r.databases) {
      if (!d || typeof d !== "object" || Array.isArray(d))
        throw new Error(`ledger record #${r.id}: a database entry is not an object`);
      if (!exactKeys(d, ["name", "tree", "files", "applied", "dirty", "state"]))
        throw new Error(`ledger record #${r.id}: a database entry has unexpected fields`);
      if (typeof d.name !== "string" || !DB_NAME.test(d.name) || databases.has(d.name))
        throw new Error(`ledger record #${r.id}: a database name is malformed or repeated`);
      if (typeof d.tree !== "string" || !trees.has(d.tree))
        throw new Error(`ledger record #${r.id} (${d.name}): its tree is not in the answer`);
      if (trees.get(d.tree)?.length !== d.files)
        throw new Error(`ledger record #${r.id} (${d.name}): its file count is not its tree's`);
      if (d.applied !== null && (!Number.isSafeInteger(d.applied) || d.applied < 0))
        throw new Error(`ledger record #${r.id} (${d.name}): applied malformed`);
      if (typeof d.dirty !== "boolean" || (d.state !== "read" && d.state !== "unreadable"))
        throw new Error(`ledger record #${r.id} (${d.name}): dirty or state malformed`);
      databases.set(d.name, {
        tree: d.tree,
        files: d.files,
        applied: d.applied,
        dirty: d.dirty,
        state: d.state,
      });
    }
    records.push({ id: r.id, sha: r.sha, writer: r.writer, at: r.at, digest: r.digest, databases });
  }
  if (!Array.isArray(body.retired ?? []) || !Array.isArray(body.unreadable ?? []))
    throw new Error("the ledger's retired or unreadable entries are not lists");
  const retired = [];
  previous = after;
  for (const r of body.retired ?? []) {
    if (
      !r ||
      typeof r !== "object" ||
      Array.isArray(r) ||
      !exactKeys(r, ["id", "retire", "reason", "proposer", "approver", "at"])
    )
      throw new Error(
        "a retired ledger entry is not exactly { id, retire, reason, proposer, approver, at }",
      );
    if (!Number.isSafeInteger(r.id) || r.id <= previous)
      throw new Error("retired ledger ids are not ascending");
    previous = r.id;
    if (!Number.isSafeInteger(r.retire) || r.retire < 1)
      throw new Error(`retired ledger record #${r.id}: retire id malformed`);
    if (typeof r.reason !== "string" || !RETIRE_REASON.test(r.reason))
      throw new Error(`retired ledger record #${r.id}: reason malformed`);
    if (
      typeof r.proposer !== "string" ||
      typeof r.approver !== "string" ||
      !RETIRE_PERSON.test(r.proposer) ||
      !RETIRE_PERSON.test(r.approver) ||
      r.proposer === r.approver
    )
      throw new Error(`retired ledger record #${r.id}: proposer and approver are not two people`);
    if (typeof r.at !== "string") throw new Error(`retired ledger record #${r.id}: at malformed`);
    retired.push({
      id: r.id,
      retire: r.retire,
      reason: r.reason,
      proposer: r.proposer,
      approver: r.approver,
      at: r.at,
    });
  }
  const unreadable = [];
  previous = after;
  for (const u of body.unreadable ?? []) {
    if (!u || typeof u !== "object" || Array.isArray(u) || !exactKeys(u, ["id", "digest"]))
      throw new Error("an unreadable ledger entry is not exactly { id, digest }");
    if (!Number.isSafeInteger(u.id) || u.id <= previous)
      throw new Error("unreadable ledger ids are not ascending");
    previous = u.id;
    if (u.digest !== null && (typeof u.digest !== "string" || !SHA256.test(u.digest)))
      throw new Error(`unreadable ledger record #${u.id}: digest malformed`);
    unreadable.push({ id: u.id, digest: u.digest });
  }
  const ids = [...records, ...retired, ...unreadable].map((x) => x.id);
  if (new Set(ids).size !== ids.length) throw new Error("a ledger id is listed twice");
  const top = ids.length ? Math.max(...ids) : null;
  if (
    body.next !== null &&
    (top === null || !Number.isSafeInteger(body.next) || body.next < top || body.next <= after)
  )
    throw new Error("the ledger's next is not its last row");
  return { records, trees, retired, unreadable, next: body.next };
}

/**
 * The whole ledger of the environment, page by page, with the token in its header. `{ missing: true }` when the first
 * page answers 404 (the caller has just been served by GET /internal/deploy/migrations with the same token, so the
 * deployed build has no ledger route: a build from before round 3). Throws on anything else (never with the token).
 */
export async function fetchLedger(base, envName, token, fetchImpl = globalThis.fetch) {
  const records = [];
  const trees = new Map();
  const retired = [];
  const unreadable = [];
  let after = 0;
  for (let page = 0; page < LEDGER_MAX_PAGES; page++) {
    const url = `${base}${LEDGER_PATH}?after=${after}&limit=${LEDGER_PAGE}`;
    let failure = "";
    const res = await fetchImpl(url, {
      method: "GET",
      redirect: "error",
      headers: { [TOKEN_HEADER]: token, Accept: "application/json" },
      signal: AbortSignal.timeout(60_000),
    }).catch((e) => {
      failure = scrub(e instanceof Error ? e.message : String(e), [token]);
      return null;
    });
    if (res === null) throw new Error(failure || "the ledger request failed");
    if (res.status === 404 && page === 0)
      return { missing: true, records, trees, retired, unreadable };
    if (!res.ok) throw new Error(`${base}${LEDGER_PATH} answered HTTP ${res.status}`);
    let body;
    try {
      body = await res.json();
    } catch {
      throw new Error(`${base}${LEDGER_PATH} did not answer JSON`);
    }
    const p = parseLedgerPage(body, envName, after);
    for (const r of p.records) records.push(r);
    for (const r of p.retired) retired.push(r);
    for (const u of p.unreadable) unreadable.push(u);
    for (const [k, v] of p.trees) trees.set(k, v);
    if (p.next === null) return { missing: false, records, trees, retired, unreadable };
    after = p.next;
  }
  throw new Error(`the ledger has more than ${LEDGER_MAX_PAGES} pages; read it in a dry run`);
}

/** One-line GitHub annotation text (no newlines, % escaped as Actions asks). */
function annotation(text) {
  return text.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

/** The per-database boundary line: which versions the ledger judged and which git history did. */
function ledgerText(summary, top) {
  if (!summary) return "";
  if (summary.ignored) return `; ledger not used (${summary.ignored}): git history`;
  const b = summary.boundary;
  const fromGit = b > 0 ? `1-${b} from git history (before the ledger)` : "none before the ledger";
  const fromLedger = top > b ? `, ${b + 1 === top ? top : `${b + 1}-${top}`} from the ledger` : "";
  const unrecorded = summary.unrecorded.length
    ? ` (unrecorded ${ranges(summary.unrecorded)}: git history)`
    : "";
  return `; ledger since #${summary.firstId} ${summary.firstAt} (${summary.firstSha.slice(0, 10)}, applied ${b}): ${fromGit}${fromLedger}${unrecorded}`;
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
        ledger: { type: "string" },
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
  if (
    !dry &&
    (values["deployed-sha"] !== undefined ||
      values.applied !== undefined ||
      values.ledger !== undefined)
  ) {
    say(
      "--deployed-sha, --applied and --ledger are for --dry-run only: a deploy reads them from the environment",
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

  // 3b. The roll ledger (round 3): one or more GETs with the same token (or --ledger in a dry run). The deployed build
  // answering 404 (a build from before round 3; the token was just accepted above) means no ledger: round 2 rules.
  let ledger = null;
  let ledgerWhy = "";
  let unreadable = [];
  if (dry && values.ledger !== undefined) {
    try {
      const page = parseLedgerPage(JSON.parse(readFile(values.ledger)), envName);
      if (page.next !== null) throw new Error("give the whole ledger in one answer (next: null)");
      ledger = { records: page.records, trees: page.trees, retired: page.retired };
      unreadable = page.unreadable;
    } catch (e) {
      say(`--ledger: ${e instanceof Error ? e.message : String(e)}`);
      return { code: 2, lines, mode };
    }
  } else if (dry && values.applied !== undefined) {
    ledgerWhy = "none given (dry run with --applied; add --ledger to judge with one)";
  } else {
    try {
      const got = await fetchLedger(base, envName, token, fetchImpl);
      if (got.missing)
        ledgerWhy = `the deployed build answers 404 on ${LEDGER_PATH} (a build from before the ledger)`;
      else {
        ledger = { records: got.records, trees: got.trees, retired: got.retired };
        unreadable = got.unreadable;
      }
    } catch (e) {
      problems.push(
        `cannot read the roll ledger from ${base}${LEDGER_PATH} (${scrub(e instanceof Error ? e.message : String(e), [token])})`,
      );
      return finish("");
    }
  }

  // 3c. A record the deployed build cannot read (round 4): the ledger is incomplete, and the guard never judges on part
  // of it. Name each one with what a retire needs (apps/academorix/docs/src/internal/runbooks/ci.md 8a).
  if (unreadable.length) {
    for (const u of unreadable)
      problems.push(
        `the deployed build cannot read ledger record #${u.id} (digest ${u.digest ?? "unknown"}): the ledger is incomplete, so it is not judged on; retire the record (apps/academorix/docs/src/internal/runbooks/ci.md 8a: two people sign it) or fix the reader`,
      );
    return finish("");
  }
  for (const r of ledger?.retired ?? [])
    say(
      `${tag}ledger: record #${r.id} RETIRED (retire #${r.retire}, ${scrub(r.at)}, proposed by ${r.proposer}, approved by ${r.approver}: ${scrub(r.reason)}); ignored: git history decides the range the next record moved, and no range recorded before it proves a file ran any more (its refusals stay)`,
    );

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

  // 5. The verdict: the release against each database's applied set, file by file (with the ledger when there is one).
  const hasher = makeBlobHasher(git);
  let releaseHashes = new Map();
  const ledgerSha = new Map();
  const confirmed = new Map();
  /**
   * What git says a record's commit carries for database `name`: "match" / "mismatch" with the commit's own files (the
   * record's list equal to them or not), or "unknown" when git does not have the commit (or cannot read it).
   */
  const confirmRecord = (record, name) => {
    const key = `${record.sha}:${name}`;
    const hit = confirmed.get(key);
    if (hit) return hit;
    let out = { status: "unknown", files: null };
    try {
      if (resolveCommit(git, record.sha) === record.sha) {
        if (!ledgerSha.has(record.sha))
          ledgerSha.set(record.sha, revLedgerDatabases(git, record.sha));
        const mine = ledgerSha.get(record.sha).databases.find((d) => d.name === name);
        const d = record.databases.get(name);
        const h = hasher((mine?.files ?? []).map((f) => f.blob));
        const files = (mine?.files ?? []).map((f) => ({
          file: f.file,
          sha256: h.get(f.blob) ?? "",
        }));
        out = { status: d && treeDigest(files) === d.tree ? "match" : "mismatch", files };
      }
    } catch {
      out = { status: "unknown", files: null };
    }
    confirmed.set(key, out);
    return out;
  };
  if (ledger && ledger.records.length > 0) {
    try {
      const blobs = [];
      for (const db of rel.databases)
        for (const e of upFiles(db.entries)) if (e.blob) blobs.push(e.blob);
      releaseHashes = hasher(blobs);
    } catch (e) {
      problems.push(
        `cannot hash the release's migration files: ${scrub(e instanceof Error ? e.message : String(e))}`,
      );
      return finish("");
    }
  }
  const v = deployVerdict({
    release: rel.databases,
    deployed: deployedInv,
    deployedNames,
    applied,
    history,
    treeOf: makeTreeReader(git),
    ledger,
    hashOf: (e) => (e.blob ? (releaseHashes.get(e.blob) ?? null) : null),
    confirmRecord,
  });
  if (ledger === null)
    say(`${tag}ledger: ${ledgerWhy}; every database is judged from git history (round 2 rules)`);
  else if (ledger.records.length === 0 && (ledger.retired ?? []).length > 0)
    say(
      `${tag}ledger for ${envName}: no record left that is not retired (${ledger.retired.length} retired); every database is judged from git history (round 2 rules)`,
    );
  else if (ledger.records.length === 0)
    say(
      `${tag}ledger for ${envName}: no record yet (bootstrap: the first successful roll after round 3 lands writes the first); every database is judged from git history (round 2 rules)`,
    );
  else {
    const first = ledger.records[0];
    const last = ledger.records[ledger.records.length - 1];
    say(
      `${tag}ledger for ${envName}: ${ledger.records.length} record(s)${(ledger.retired ?? []).length ? ` (and ${ledger.retired.length} retired, ignored)` : ""}, #${first.id} ${first.at} (${first.sha.slice(0, 10)}) to #${last.id} ${last.at} (${last.sha.slice(0, 10)}); per database, versions at or below its first recorded version are judged from git history (older than the ledger), versions above it from the ledger`,
    );
  }
  for (const db of rel.databases) {
    const a = applied.get(db.name);
    const set = v.sets.get(db.name);
    const state = !a
      ? "not read"
      : a.state === "read"
        ? `applied ${a.version ?? "none"}${a.dirty ? " (dirty)" : ""}${
            set
              ? `; release files in the applied set: ${ranges(set.applied) || "none"}${set.unapplied.length ? `; NOT applied: ${ranges(set.unapplied)}` : ""}${ledgerText(set.ledger, a.version)}`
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
