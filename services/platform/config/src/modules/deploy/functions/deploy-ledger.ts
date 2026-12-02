import { createHash } from "node:crypto";

import {
  presentedToken,
  tokenMatches,
  usableToken,
  type DatabaseMigrations,
} from "./deploy-migrations";

/*
 * The per-environment roll ledger (ACA-2851 r3, CTO Idris 29 Nov 2026, FIG-88), the pure half: no Encore import, so
 * every rule here is unit-tested without the daemon. `deploy-guard.ts` wires the two endpoints, `deploy-ledger-store.ts`
 * holds the SQL.
 *
 * Why: Encore keeps one `schema_migrations` row per database (the last version applied), so the deploy-time
 * migration-order guard cannot read which FILES ran. After every SUCCESSFUL roll a deploy path (backend.yml,
 * packages/academorix/cli/src/core/scripts/box/academorix-deploy, packages/academorix/cli/src/core/scripts/deploy/deploy-backend.sh) appends one record: the environment, the released commit,
 * and for every database the exact migration files that commit carries (file name + SHA-256 of the contents). The guard
 * reads the records back as each database's applied set (packages/academorix/cli/src/core/scripts/check/migration-order-lib.mjs).
 *
 *   POST /internal/deploy/rolls   append one record (no route changes or removes one)
 *   GET  /internal/deploy/rolls   the records of this environment, oldest first, in pages (?after=<id>&limit=<n>)
 *
 * Round 4 (ACA-2851 r4, CTO Idris 29 Nov 2026): a record two people retired (the retire route,
 * deploy-retire.ts) is served as `retired` instead of as a record, and a stored record this build cannot read is served
 * as `unreadable` (its id and digest) instead of failing the whole read, so it can be retired; the guard ignores the
 * first (and says so) and treats the second as an unreadable ledger.
 *
 * Threat model (the brief's, verified only against it):
 *   - only the token opens either route: the same DeployGuardToken as GET /internal/deploy/migrations (r2), compared in
 *     constant time; unset (or shorter than 32), missing, repeated or wrong answers the identical 404 before the body is
 *     read and before any database is read or written;
 *   - append-only: no route changes or removes a record, and the table refuses it for everyone (migration 4);
 *   - a record is bound to the build that serves it: its env must be this environment, its sha this build's revision,
 *     and Encore's deploy id (from the runtime, never from the caller) is unique, so a deploy has one record at most. A
 *     roll that failed never serves its commit, so its record is refused (409) and nothing is written. A replayed POST
 *     writes nothing (same deploy id);
 *   - what a token holder can still do is pre-empt the deploy path's own record for the current deploy with a false file
 *     list. The guard therefore takes a record's files from git at its sha whenever git has that commit (and reports a
 *     record that differs); a record git cannot confirm can only make the guard stricter
 *     (packages/academorix/cli/src/core/scripts/check/migration-order-lib.mjs, `ledgerView`, `ledgerJudge`);
 *   - each applied version in a record is read by the server from the database itself when the record is written,
 *     never taken from the caller;
 *   - no token or secret is in a record, an answer or the audit line.
 */

/** The ledger's path (both methods). */
export const LEDGER_PATH = "/internal/deploy/rolls";
/** Audit line names (structured log, every call). */
export const LEDGER_RECORD_EVENT = "deploy.rolls.record";
export const LEDGER_READ_EVENT = "deploy.rolls.read";
/** The largest request body read (44 databases of a few hundred files each fit many times over). */
export const LEDGER_MAX_BODY_BYTES = 1_048_576;
export const LEDGER_MAX_DATABASES = 200;
export const LEDGER_MAX_FILES = 2_000;
/** Records per GET page. */
export const LEDGER_PAGE_DEFAULT = 100;
export const LEDGER_PAGE_MAX = 500;
/** Who wrote a record: the CI workflow, box 1, or the hand deploy. */
export type Writer = "ci" | "box" | "hand";
export const WRITERS: readonly Writer[] = ["ci", "box", "hand"];

const ENV_NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;
const SHA = /^[0-9a-f]{40}$/;
const DB_NAME = /^[A-Za-z0-9_-]{1,63}$/;
/** An up migration file, as Encore reads one (the guard's MIGRATION_FILE, up only). */
const UP_FILE = /^\d{1,15}_[A-Za-z0-9_.-]{1,200}\.up\.sql$/;
const SHA256 = /^[0-9a-f]{64}$/;
const DIGITS = /^\d{1,15}$/;

export interface LedgerFile {
  file: string;
  sha256: string;
}

export interface RollSubmission {
  env: string;
  sha: string;
  writer: Writer;
  databases: { name: string; files: LedgerFile[] }[];
}

/** One database of a stored record: its files' tree digest and what the server read when recording. */
export interface StoredDatabase {
  name: string;
  tree: string;
  files: number;
  applied: number | null;
  dirty: boolean;
  state: "read" | "unreadable";
}

export interface RollRecord {
  id: number;
  env: string;
  sha: string;
  deployId: string;
  writer: Writer;
  at: string;
  digest: string;
  databases: StoredDatabase[];
}

/** What the store appends: the record and the file trees it names (content-addressed, shared between records). */
export interface NewRoll {
  env: string;
  sha: string;
  deployId: string;
  writer: Writer;
  digest: string;
  databases: StoredDatabase[];
  trees: Map<string, LedgerFile[]>;
}

/** The build that serves this request, from Encore's runtime (appMeta), never from the caller. */
export interface RunningBuild {
  env: string;
  revision: string;
  deployId: string;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function hasExactKeys(v: Record<string, unknown>, keys: readonly string[]): boolean {
  const have = Object.keys(v).sort();
  const want = [...keys].sort();
  return have.length === want.length && have.every((k, i) => k === want[i]);
}

function isWriter(v: unknown): v is Writer {
  return typeof v === "string" && WRITERS.some((w) => w === v);
}

const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * The digest of one database's files: SHA-256 of `[["<file>", "<sha256>"], …]` sorted by file name (code points), as
 * compact JSON. packages/academorix/cli/src/core/scripts/check/migration-order-lib.mjs `treeDigest` computes the same; both test suites pin one vector.
 */
export function treeDigest(files: readonly LedgerFile[]): string {
  const sorted = [...files].sort((a, b) => byCodePoint(a.file, b.file));
  return sha256Hex(JSON.stringify(sorted.map((f) => [f.file, f.sha256])));
}

/**
 * The digest of a record's content as the writer sent it: SHA-256 of `[env, sha, writer, [[name, tree], …]]` (databases
 * sorted by name). The writer computes the same (`rollDigest` in migration-order-lib.mjs) and compares it with the
 * answer, so a record that already exists for this deploy with other content is noticed.
 */
export function contentDigest(
  env: string,
  sha: string,
  writer: Writer,
  databases: readonly { name: string; tree: string }[],
): string {
  const sorted = [...databases].sort((a, b) => byCodePoint(a.name, b.name));
  return sha256Hex(JSON.stringify([env, sha, writer, sorted.map((d) => [d.name, d.tree])]));
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; why: string };

/**
 * The POST body, strictly: exactly `{ env, sha, writer, databases: [{ name, files: [{ file, sha256 }] }] }`, every
 * database of this build exactly once (`known`), up migration file names, lower-case SHA-256 hex.
 */
export function parseSubmission(body: unknown, known: readonly string[]): Parsed<RollSubmission> {
  if (!isObject(body) || !hasExactKeys(body, ["env", "sha", "writer", "databases"]))
    return { ok: false, why: "the body is not exactly { env, sha, writer, databases }" };
  const { env, sha, writer, databases } = body;
  if (typeof env !== "string" || !ENV_NAME.test(env))
    return { ok: false, why: "env is not an environment name" };
  if (typeof sha !== "string" || !SHA.test(sha))
    return { ok: false, why: "sha is not a full commit sha" };
  if (!isWriter(writer)) return { ok: false, why: `writer is not one of ${WRITERS.join(", ")}` };
  if (!Array.isArray(databases) || databases.length === 0)
    return { ok: false, why: "databases is not a non-empty list" };
  if (databases.length > LEDGER_MAX_DATABASES) return { ok: false, why: "too many databases" };
  const out: RollSubmission["databases"] = [];
  const names = new Set<string>();
  for (const d of databases) {
    if (!isObject(d) || !hasExactKeys(d, ["name", "files"]))
      return { ok: false, why: "a database is not exactly { name, files }" };
    const { name, files } = d;
    if (typeof name !== "string" || !DB_NAME.test(name))
      return { ok: false, why: "a database has no valid name" };
    if (names.has(name)) return { ok: false, why: `database ${name} is listed twice` };
    names.add(name);
    if (!Array.isArray(files) || files.length > LEDGER_MAX_FILES)
      return {
        ok: false,
        why: `database ${name}: files is not a list of at most ${LEDGER_MAX_FILES}`,
      };
    const seen = new Set<string>();
    const list: LedgerFile[] = [];
    for (const f of files) {
      if (!isObject(f) || !hasExactKeys(f, ["file", "sha256"]))
        return { ok: false, why: `database ${name}: a file is not exactly { file, sha256 }` };
      const { file, sha256 } = f;
      if (typeof file !== "string" || !UP_FILE.test(file))
        return { ok: false, why: `database ${name}: a file is not an up migration file name` };
      if (typeof sha256 !== "string" || !SHA256.test(sha256))
        return { ok: false, why: `database ${name}: ${file} has no lower-case SHA-256` };
      if (seen.has(file)) return { ok: false, why: `database ${name}: ${file} is listed twice` };
      seen.add(file);
      list.push({ file, sha256 });
    }
    out.push({ name, files: list });
  }
  const missing = known.filter((n) => !names.has(n));
  const unknown = [...names].filter((n) => !known.includes(n));
  if (missing.length || unknown.length)
    return {
      ok: false,
      why: `databases must be exactly this build's (missing: ${missing.join(", ") || "none"}; unknown: ${unknown.join(", ") || "none"})`,
    };
  return { ok: true, value: { env, sha, writer, databases: out } };
}

/**
 * The record to append: the submission's trees (digest → files), and per database what this server read from that
 * database just now (the applied version is never the caller's word).
 */
export function buildRoll(
  s: RollSubmission,
  running: RunningBuild,
  stamped: readonly DatabaseMigrations[],
): NewRoll {
  const trees = new Map<string, LedgerFile[]>();
  const read = new Map(stamped.map((d) => [d.name, d]));
  const databases = s.databases
    .map((d): StoredDatabase => {
      const tree = treeDigest(d.files);
      trees.set(
        tree,
        [...d.files].sort((a, b) => byCodePoint(a.file, b.file)),
      );
      const r = read.get(d.name);
      if (r === undefined || r.state !== "read")
        return {
          name: d.name,
          tree,
          files: d.files.length,
          applied: null,
          dirty: false,
          state: "unreadable",
        };
      return {
        name: d.name,
        tree,
        files: d.files.length,
        applied: r.highest,
        dirty: r.dirty,
        state: "read",
      };
    })
    .sort((a, b) => byCodePoint(a.name, b.name));
  return {
    env: running.env,
    sha: running.revision,
    deployId: running.deployId,
    writer: s.writer,
    digest: contentDigest(s.env, s.sha, s.writer, databases),
    databases,
    trees,
  };
}

/** A request body read up to `limit` bytes; a longer one is never read to the end. */
export async function readLimitedBody(
  chunks: AsyncIterable<unknown>,
  limit: number,
): Promise<{ ok: true; text: string } | { ok: false; reason: "too_large" | "unreadable" }> {
  const parts: Buffer[] = [];
  let size = 0;
  try {
    for await (const c of chunks) {
      const b = Buffer.isBuffer(c) ? c : typeof c === "string" ? Buffer.from(c, "utf8") : null;
      if (b === null) return { ok: false, reason: "unreadable" };
      size += b.length;
      if (size > limit) return { ok: false, reason: "too_large" };
      parts.push(b);
    }
  } catch {
    return { ok: false, reason: "unreadable" };
  }
  return { ok: true, text: Buffer.concat(parts).toString("utf8") };
}

// ---- the two endpoints ------------------------------------------------------------------------------------------------

export type LedgerRefusal =
  | "unset"
  | "missing"
  | "mismatch"
  | "rate_limited"
  | "too_large"
  | "invalid"
  | "wrong_env"
  | "not_serving";

/** What the shared token check can answer (a subset of every route's refusals). */
export type TokenRefusal = "unset" | "missing" | "mismatch" | "rate_limited";

export interface LedgerAuditLine {
  audit: typeof LEDGER_RECORD_EVENT | typeof LEDGER_READ_EVENT;
  outcome: "recorded" | "duplicate" | "served" | "refused";
  reason: LedgerRefusal | null;
  id: number | null;
  records: number;
  revision: string;
}

type ErrorBody<C extends string> = { code: C; message: string };

export type LedgerAnswer<T> =
  | { status: 200; body: T }
  | { status: 400; body: ErrorBody<"invalid_argument"> }
  | { status: 404; body: { code: "not_found"; message: "not found" } }
  | { status: 409; body: ErrorBody<"failed_precondition"> }
  | { status: 413; body: ErrorBody<"invalid_argument"> }
  | { status: 429; body: { code: "resource_exhausted"; message: "too many requests" } };

export interface RecordedBody {
  recorded: boolean;
  id: number;
  digest: string;
}

/**
 * A record that two people retired (ACA-2851 r4, deploy-retire.ts): served in place of the record, which the guard then
 * ignores (and says so). `id` is the record's id, `retire` the retire's own.
 */
export interface RetiredRecord {
  id: number;
  retire: number;
  reason: string;
  proposer: string;
  approver: string;
  at: string;
}

/**
 * A stored record this build cannot read (a row in another shape, a tree that is missing or malformed: a writer fault or
 * a later, stricter reader). Never skipped and never half-read: the guard treats it as an unreadable ledger, and its id
 * and digest are what a retire names (apps/academorix/docs/src/internal/runbooks/ci.md 8a). `digest` is null only when the column itself is not one.
 */
export interface UnreadableRecord {
  id: number;
  digest: string | null;
}

/** One page of the store, in ledger order: the readable records, the retired and unreadable ones, the trees. */
export interface RollPage {
  records: RollRecord[];
  trees: Map<string, LedgerFile[]>;
  retired: RetiredRecord[];
  unreadable: UnreadableRecord[];
  /** Whether more rows follow, and the id of the last row of this page (whatever kind it was). */
  more: boolean;
  lastId: number | null;
}

/**
 * The GET answer. `retired` and `unreadable` are present only when the page has any, so a guard from before round 4
 * reads a ledger without retires exactly as before (and fails loudly on one with them).
 */
export interface LedgerPageBody {
  env: string;
  records: RollRecord[];
  trees: Record<string, [string, string][]>;
  next: number | null;
  retired?: RetiredRecord[];
  unreadable?: UnreadableRecord[];
}

/** The token part shared by the ledger's routes (the same rules and order as GET /internal/deploy/migrations). */
export interface TokenDeps {
  header: string | string[] | undefined;
  configured: string | undefined;
  admit: () => Promise<boolean>;
}

/**
 * Null when the token opens the route, else the refusal (404 before anything is read, 429 when over the limit). Shared by
 * the retire route (deploy-retire.ts).
 */
export async function tokenRefusal(d: TokenDeps): Promise<TokenRefusal | null> {
  const expected = usableToken(d.configured);
  if (expected === undefined) return "unset";
  if (!(await d.admit())) return "rate_limited";
  const presented = presentedToken(d.header);
  if (presented === undefined) return "missing";
  if (!tokenMatches(presented, expected)) return "mismatch";
  return null;
}

export const NOT_FOUND: { status: 404; body: { code: "not_found"; message: "not found" } } = {
  status: 404,
  body: { code: "not_found", message: "not found" },
};
export const TOO_MANY: {
  status: 429;
  body: { code: "resource_exhausted"; message: "too many requests" };
} = {
  status: 429,
  body: { code: "resource_exhausted", message: "too many requests" },
};

export interface RecordDeps extends TokenDeps {
  /** The request body, read only after the token matched. */
  readBody: () => Promise<
    { ok: true; text: string } | { ok: false; reason: "too_large" | "unreadable" }
  >;
  running: RunningBuild;
  /** This build's databases (deploy-databases.ts). */
  knownDatabases: readonly string[];
  /** Every database's migrations as this server reads them now (deploy-migrations.ts readAll). */
  stamp: () => Promise<DatabaseMigrations[]>;
  /** Appends the record, or finds this deploy's existing one (one record per deploy). */
  append: (roll: NewRoll) => Promise<{ inserted: boolean; id: number; digest: string }>;
  audit: (line: LedgerAuditLine) => void;
}

/**
 * POST: append one record. Order: the token (404 / 429, nothing read); the body (413 / 400); the binding to the build
 * that serves this request (409: a roll that did not finish serves the old build, so it writes nothing); then this
 * server reads every database and appends. A second POST for the same deploy appends nothing and answers the
 * existing record's id and digest (`recorded: false`). Every call writes exactly one audit line, never a token.
 */
export async function serveRecordRoll(d: RecordDeps): Promise<LedgerAnswer<RecordedBody>> {
  const line = (
    outcome: LedgerAuditLine["outcome"],
    reason: LedgerRefusal | null,
    id: number | null,
  ) =>
    d.audit({
      audit: LEDGER_RECORD_EVENT,
      outcome,
      reason,
      id,
      records: id === null ? 0 : 1,
      revision: d.running.revision,
    });
  const refused = await tokenRefusal(d);
  if (refused !== null) {
    line("refused", refused, null);
    return refused === "rate_limited" ? TOO_MANY : NOT_FOUND;
  }
  const body = await d.readBody();
  if (!body.ok) {
    line("refused", body.reason === "too_large" ? "too_large" : "invalid", null);
    return body.reason === "too_large"
      ? { status: 413, body: { code: "invalid_argument", message: "the body is too large" } }
      : { status: 400, body: { code: "invalid_argument", message: "the body could not be read" } };
  }
  let json: unknown;
  try {
    json = JSON.parse(body.text);
  } catch {
    line("refused", "invalid", null);
    return { status: 400, body: { code: "invalid_argument", message: "the body is not JSON" } };
  }
  const parsed = parseSubmission(json, d.knownDatabases);
  if (!parsed.ok) {
    line("refused", "invalid", null);
    return { status: 400, body: { code: "invalid_argument", message: parsed.why } };
  }
  const s = parsed.value;
  if (s.env !== d.running.env) {
    line("refused", "wrong_env", null);
    return {
      status: 409,
      body: {
        code: "failed_precondition",
        message: `this is environment ${d.running.env}, not ${s.env}`,
      },
    };
  }
  if (!SHA.test(d.running.revision) || s.sha !== d.running.revision || d.running.deployId === "") {
    line("refused", "not_serving", null);
    return {
      status: 409,
      body: {
        code: "failed_precondition",
        message: `this environment does not serve ${s.sha.slice(0, 10)} yet (it serves ${d.running.revision.slice(0, 10) || "an unknown build"}): a roll is recorded once it serves`,
      },
    };
  }
  const roll = buildRoll(s, d.running, await d.stamp());
  const out = await d.append(roll);
  line(out.inserted ? "recorded" : "duplicate", null, out.id);
  return { status: 200, body: { recorded: out.inserted, id: out.id, digest: out.digest } };
}

export interface ReadDeps extends TokenDeps {
  after: string | null;
  limit: string | null;
  running: RunningBuild;
  /** Rows with id > after, oldest first, at most `limit`: records, retired and unreadable ones, the trees named. */
  page: (after: number, limit: number) => Promise<RollPage>;
  audit: (line: LedgerAuditLine) => void;
}

/** GET: one page of this environment's records, oldest first. The same token rules; nothing is read before them. */
export async function serveReadRolls(d: ReadDeps): Promise<LedgerAnswer<LedgerPageBody>> {
  const line = (
    outcome: LedgerAuditLine["outcome"],
    reason: LedgerRefusal | null,
    records: number,
  ) =>
    d.audit({
      audit: LEDGER_READ_EVENT,
      outcome,
      reason,
      id: null,
      records,
      revision: d.running.revision,
    });
  const refused = await tokenRefusal(d);
  if (refused !== null) {
    line("refused", refused, 0);
    return refused === "rate_limited" ? TOO_MANY : NOT_FOUND;
  }
  const after =
    d.after === null || d.after === "" ? 0 : DIGITS.test(d.after) ? Number(d.after) : -1;
  const limit =
    d.limit === null || d.limit === ""
      ? LEDGER_PAGE_DEFAULT
      : DIGITS.test(d.limit)
        ? Number(d.limit)
        : -1;
  if (after < 0 || !Number.isSafeInteger(after) || limit < 1 || limit > LEDGER_PAGE_MAX) {
    line("refused", "invalid", 0);
    return {
      status: 400,
      body: {
        code: "invalid_argument",
        message: `after is a record id, limit 1 to ${LEDGER_PAGE_MAX}`,
      },
    };
  }
  const p = await d.page(after, limit);
  const records = p.records.filter((r) => r.env === d.running.env);
  const trees: Record<string, [string, string][]> = {};
  for (const r of records)
    for (const db of r.databases) {
      const files = p.trees.get(db.tree);
      if (files) trees[db.tree] = files.map((f) => [f.file, f.sha256]);
    }
  line("served", null, records.length);
  // `next` is the last ROW of the page (a retired or unreadable one included), so paging never re-reads or skips one.
  const body: LedgerPageBody = {
    env: d.running.env,
    records,
    trees,
    next: p.more && p.lastId !== null ? p.lastId : null,
  };
  if (p.retired.length) body.retired = p.retired;
  if (p.unreadable.length) body.unreadable = p.unreadable;
  return { status: 200, body };
}

// ---- reading stored rows back (the store hands text; nothing is trusted unchecked) ----------------------------------

/** A stored `databases` column → its entries, or null when it is not the shape this module writes. */
export function parseStoredDatabases(text: string): StoredDatabase[] | null {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(v)) return null;
  const out: StoredDatabase[] = [];
  for (const d of v) {
    if (!isObject(d) || !hasExactKeys(d, ["name", "tree", "files", "applied", "dirty", "state"]))
      return null;
    const { name, tree, files, applied, dirty, state } = d;
    if (typeof name !== "string" || !DB_NAME.test(name)) return null;
    if (typeof tree !== "string" || !SHA256.test(tree)) return null;
    if (typeof files !== "number" || !Number.isSafeInteger(files) || files < 0) return null;
    if (
      applied !== null &&
      (typeof applied !== "number" || !Number.isSafeInteger(applied) || applied < 0)
    )
      return null;
    if (typeof dirty !== "boolean") return null;
    if (state !== "read" && state !== "unreadable") return null;
    out.push({ name, tree, files, applied, dirty, state });
  }
  return out;
}

/** A stored tree's `files` column → its files, or null when it is not the shape this module writes. */
export function parseStoredFiles(text: string): LedgerFile[] | null {
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(v)) return null;
  const out: LedgerFile[] = [];
  for (const f of v) {
    if (!isObject(f) || !hasExactKeys(f, ["file", "sha256"])) return null;
    const { file, sha256 } = f;
    if (typeof file !== "string" || !UP_FILE.test(file)) return null;
    if (typeof sha256 !== "string" || !SHA256.test(sha256)) return null;
    out.push({ file, sha256 });
  }
  return out;
}

/** One stored row → a record, or null when any column is not what this module writes. */
export function recordFromRow(row: {
  id: string;
  env: string;
  sha: string;
  deploy_id: string;
  writer: string;
  digest: string;
  databases: string;
  at: string;
}): RollRecord | null {
  const databases = parseStoredDatabases(row.databases);
  if (!databases || !DIGITS.test(row.id) || !isWriter(row.writer)) return null;
  if (!ENV_NAME.test(row.env) || !SHA.test(row.sha) || !SHA256.test(row.digest)) return null;
  return {
    id: Number(row.id),
    env: row.env,
    sha: row.sha,
    deployId: row.deploy_id,
    writer: row.writer,
    at: row.at,
    digest: row.digest,
    databases,
  };
}
