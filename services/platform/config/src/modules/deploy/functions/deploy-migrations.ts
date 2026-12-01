import { createHash, timingSafeEqual } from "node:crypto";

/*
 * `GET /internal/deploy/migrations` (ACA-2851, CTO 29 Nov 2026, FIG-88), the pure half: no Encore
 * import, so every rule here is unit-tested without the daemon. `deploy-guard.ts` wires it.
 *
 * The deploy-time migration-order guard (`packages/academorix/cli/src/core/scripts/check/migration-deploy-guard.mjs`) asks this
 * endpoint, once per environment, which migrations every database has applied, so the box and CI
 * never hold a database credential. The answer is the migration versions and nothing else:
 *
 *   { "databases": [ { "name": "safety", "state": "read", "versions": [19], "highest": 19, "dirty": false } ] }
 *
 * `versions` is every version Encore recorded in that database's `public.schema_migrations`
 * (sorted, no repeats; Encore keeps one row, the last applied, today), `highest` the largest or
 * null when none is recorded, `dirty` whether a migration stopped half-way (the table's only other
 * column). `state: "unreadable"` (versions [], highest null) when that database did not answer in
 * time; no error text, host or row of any table ever leaves.
 *
 * Who may ask: the caller presents `X-Deploy-Guard-Token`, compared in constant time with the
 * Encore secret `DeployGuardToken` (read only through readAppSecret). Unset (or shorter than
 * DEPLOY_GUARD_TOKEN_MIN), missing, repeated or wrong: 404, exactly as a path that does not exist,
 * before any database is read. Every call, served or refused, writes one audit line that never
 * holds the presented value or the secret.
 */

/** The header the guard sends. Lower case: Node lowercases incoming header names. */
export const DEPLOY_GUARD_HEADER = "x-deploy-guard-token";
/** A shorter configured value counts as unset (nothing matches), like the other shared secrets. */
export const DEPLOY_GUARD_TOKEN_MIN = 32;
/** One database that has not answered in this long is `unreadable`. */
export const DB_TIMEOUT_MS = 5_000;
/** Databases read at once (each read takes one connection from that database's pool). */
export const DB_CONCURRENCY = 6;
/** The audit line's name (structured log, every call). */
export const AUDIT_EVENT = "deploy.migrations.read";

export interface DatabaseMigrations {
  name: string;
  state: "read" | "unreadable";
  versions: number[];
  highest: number | null;
  dirty: boolean;
}

export interface DeployMigrationsBody {
  databases: DatabaseMigrations[];
}

/** One row of `public.schema_migrations`, version as text (bigint arrives unparsed). */
export interface MigrationRow {
  version: string;
  dirty: boolean;
}

/** What one database read gives: no table yet (null) or its rows. */
export type DatabaseRead = MigrationRow[] | null;

/** The only two statements ever sent: constant, SELECT only, no parameters, nothing interpolated. */
export const SQL_TABLE_PRESENT =
  "SELECT to_regclass('public.schema_migrations') IS NOT NULL AS present";
export const SQL_VERSIONS = "SELECT version::text AS version, dirty FROM public.schema_migrations";

export interface TablePresent {
  present: boolean;
}

/** One database as deploy-databases.ts lists it: the two statements, bound to its pool. */
export interface DeployDatabase {
  name: string;
  present: () => Promise<TablePresent | null>;
  rows: () => Promise<MigrationRow[]>;
}

/** One database's read: its `schema_migrations` rows, or null while the table does not exist. */
export async function readDatabase(d: DeployDatabase): Promise<DatabaseRead> {
  const table = await d.present();
  if (!table || table.present !== true) return null;
  return d.rows();
}

export type RefusalReason = "unset" | "missing" | "mismatch" | "rate_limited";

export interface AuditLine {
  audit: typeof AUDIT_EVENT;
  outcome: "served" | "refused";
  reason: RefusalReason | null;
  databases: number;
  unreadable: number;
  revision: string;
}

export type DeployMigrationsAnswer =
  | { status: 200; body: DeployMigrationsBody }
  | { status: 404; body: { code: "not_found"; message: "not found" } }
  | { status: 429; body: { code: "resource_exhausted"; message: "too many requests" } };

/** The configured token, or undefined when unset or too short to be a real token. */
export function usableToken(configured: string | undefined): string | undefined {
  return configured && configured.length >= DEPLOY_GUARD_TOKEN_MIN ? configured : undefined;
}

/** The presented header: exactly one non-empty value, else undefined (a repeated header is refused). */
export function presentedToken(header: string | string[] | undefined): string | undefined {
  if (typeof header !== "string") return undefined;
  return header === "" ? undefined : header;
}

/**
 * Constant-time comparison of the presented token with the configured one. Both are hashed first,
 * so the two buffers always have the same length and neither length nor a matching prefix shows in
 * the timing; a missing side matches nothing.
 */
export function tokenMatches(presented: string | undefined, expected: string | undefined): boolean {
  if (presented === undefined || expected === undefined) return false;
  const a = createHash("sha256").update(presented, "utf8").digest();
  const b = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(a, b);
}

/** `schema_migrations` rows → the versions only (sorted, unique), the highest and the dirty flag. */
export function summarise(name: string, read: DatabaseRead): DatabaseMigrations {
  if (read === null) return { name, state: "read", versions: [], highest: null, dirty: false };
  const versions = new Set<number>();
  let dirty = false;
  for (const row of read) {
    if (!/^\d{1,15}$/.test(row.version)) return unreadable(name);
    versions.add(Number(row.version));
    if (row.dirty === true) dirty = true;
  }
  const sorted = [...versions].sort((x, y) => x - y);
  const highest = sorted.length ? (sorted[sorted.length - 1] ?? null) : null;
  return { name, state: "read", versions: sorted, highest, dirty };
}

export function unreadable(name: string): DatabaseMigrations {
  return { name, state: "unreadable", versions: [], highest: null, dirty: false };
}

/** The read's result, or a rejection once `ms` have passed. */
export function withDeadline<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("database read timed out")), ms);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

/** `fn` over `items`, at most `limit` at once, results in input order. */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      const item = items[i];
      if (item !== undefined) out[i] = await fn(item);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return out;
}

/** Every database's migrations; one that fails or is late is `unreadable`, never an error. */
export async function readAll(
  databases: readonly { name: string; read: () => Promise<DatabaseRead> }[],
  timeoutMs = DB_TIMEOUT_MS,
): Promise<DatabaseMigrations[]> {
  return mapLimit(databases, DB_CONCURRENCY, async (d) => {
    try {
      return summarise(d.name, await withDeadline(Promise.resolve().then(d.read), timeoutMs));
    } catch {
      return unreadable(d.name);
    }
  });
}

export interface ServeDeps {
  /** The `X-Deploy-Guard-Token` header as Node gives it. */
  header: string | string[] | undefined;
  /** The configured secret (readAppSecret), undefined when unset. */
  configured: string | undefined;
  /** Counts one call against the caller's address; false when over the limit. */
  admit: () => Promise<boolean>;
  /** The databases to read (name + one read of its `schema_migrations`). */
  databases: readonly { name: string; read: () => Promise<DatabaseRead> }[];
  /** Writes the audit line (structured log). */
  audit: (line: AuditLine) => void;
  /** The running build's commit (appMeta), for the audit line. */
  revision: string;
  timeoutMs?: number;
}

const NOT_FOUND: DeployMigrationsAnswer = {
  status: 404,
  body: { code: "not_found", message: "not found" },
};

/**
 * The endpoint. Order: an unset secret answers 404 at once (nothing to compare with); then the
 * caller's address is counted (a guesser is slowed before any comparison); then the constant-time
 * comparison; only a match reads the databases. Every outcome writes exactly one audit line.
 */
export async function serveDeployMigrations(deps: ServeDeps): Promise<DeployMigrationsAnswer> {
  const refuse = (reason: RefusalReason): DeployMigrationsAnswer => {
    deps.audit({
      audit: AUDIT_EVENT,
      outcome: "refused",
      reason,
      databases: 0,
      unreadable: 0,
      revision: deps.revision,
    });
    return reason === "rate_limited"
      ? { status: 429, body: { code: "resource_exhausted", message: "too many requests" } }
      : NOT_FOUND;
  };
  const expected = usableToken(deps.configured);
  if (expected === undefined) return refuse("unset");
  if (!(await deps.admit())) return refuse("rate_limited");
  const presented = presentedToken(deps.header);
  if (presented === undefined) return refuse("missing");
  if (!tokenMatches(presented, expected)) return refuse("mismatch");
  const databases = await readAll(deps.databases, deps.timeoutMs);
  deps.audit({
    audit: AUDIT_EVENT,
    outcome: "served",
    reason: null,
    databases: databases.length,
    unreadable: databases.filter((d) => d.state === "unreadable").length,
    revision: deps.revision,
  });
  return { status: 200, body: { databases } };
}
