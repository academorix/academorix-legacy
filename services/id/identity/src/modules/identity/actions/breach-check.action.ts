import { createHash, createHmac, randomBytes } from "node:crypto";

import { uuidv7 } from "@academorix/db";
import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { db } from "../../../infra/database";
import { sendAuthEmail } from "../services/mailer.service";
import { authSecret } from "../services/secrets.service";

/*
 * Breached-Password Check (spec 044, Requirement 5.3–5.5).
 *
 *   k-anonymity: only the first FIVE hex characters of the password's SHA-1 leave the service
 *   (`GET https://api.pwnedpasswords.com/range/{prefix}`, `Add-Padding: true`, no key); the other
 *   35 are compared locally against the returned suffixes.
 *
 *   fail-open: the lookup has 1.5 s. Past that (or on any error) the password is accepted with
 *   `skipped`, and a re-check is queued (`breach_rechecks`, suffix stored only as an HMAC). The
 *   hourly cron asks again and emails the account if the password turns out to be breached.
 *
 *   cache: each answered prefix is kept in-process for 24 h (a range is ~35 KB padded, so it stays
 *   out of the shared cache cluster).
 *
 * `encore test` never reaches the network: the default fetcher there answers an empty range,
 * and tests install their own with `setBreachRangeFetcher`.
 */

export type BreachResult = "clean" | "breached" | "skipped";

/** Fetches the range body for a 5-character prefix. Throws (or aborts) when unavailable. */
export type BreachRangeFetcher = (prefix: string, signal: AbortSignal) => Promise<string>;

export const BREACH_DEADLINE_MS = 1_500;
const CACHE_TTL_MS = 24 * 3_600_000;
const CACHE_MAX = 2_000;

const hibpFetcher: BreachRangeFetcher = async (prefix, signal) => {
  const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
    headers: { "Add-Padding": "true", "User-Agent": "Academorix-Identity" },
    signal,
  });
  if (!res.ok) throw new Error(`range lookup answered ${res.status}`);
  return res.text();
};

const isTest = () => appMeta().environment.type === "test";

let fetcher: BreachRangeFetcher = (prefix, signal) =>
  isTest() ? Promise.resolve("") : hibpFetcher(prefix, signal);

/** Tests only: replace the range fetcher (returns the previous one). */
export function setBreachRangeFetcher(f: BreachRangeFetcher): BreachRangeFetcher {
  const prev = fetcher;
  fetcher = f;
  cache.clear();
  return prev;
}

const cache = new Map<string, { at: number; suffixes: ReadonlySet<string> }>();

/** The suffixes with a non-zero count (padding lines have count 0). */
export function parseRange(body: string): Set<string> {
  const out = new Set<string>();
  for (const line of body.split(/\r?\n/)) {
    const [suffix, count] = line.trim().split(":");
    if (suffix && suffix.length === 35 && Number(count) > 0) out.add(suffix.toUpperCase());
  }
  return out;
}

export function sha1Parts(password: string): { prefix: string; suffix: string } {
  const h = createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
  return { prefix: h.slice(0, 5), suffix: h.slice(5) };
}

async function lookupRange(prefix: string, deadlineMs: number): Promise<ReadonlySet<string>> {
  const hit = cache.get(prefix);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.suffixes;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), deadlineMs);
  try {
    const body = await Promise.race([
      fetcher(prefix, ctl.signal),
      new Promise<never>((_, reject) =>
        ctl.signal.addEventListener("abort", () => reject(new Error("deadline"))),
      ),
    ]);
    const suffixes = parseRange(body);
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
    cache.set(prefix, { at: Date.now(), suffixes });
    return suffixes;
  } finally {
    clearTimeout(timer);
  }
}

/** HMAC key for stored suffixes: the auth secret; locally / in tests a per-process key. */
let localKey: Buffer | null = null;
function hmacKey(): string | Buffer {
  const s = authSecret();
  if (s) return s;
  localKey ??= randomBytes(32);
  return localKey;
}
export const suffixHash = (suffix: string) =>
  createHmac("sha256", hmacKey()).update(suffix.toUpperCase()).digest("hex");

/**
 * Check one password. `breached` only on a positive match; any failure is `skipped`, and when
 * `recheckFor` (the account's address) is given a re-check is queued for it.
 */
export async function checkBreached(
  password: string,
  opts: { recheckFor?: string | null; deadlineMs?: number } = {},
): Promise<BreachResult> {
  const { prefix, suffix } = sha1Parts(password);
  try {
    const suffixes = await lookupRange(prefix, opts.deadlineMs ?? BREACH_DEADLINE_MS);
    return suffixes.has(suffix) ? "breached" : "clean";
  } catch (e) {
    warn("breach check skipped", {
      breach_check: "skipped",
      reason: e instanceof Error ? e.message.slice(0, 60) : "unknown",
    });
    if (opts.recheckFor) await queueRecheck(opts.recheckFor, prefix, suffix);
    return "skipped";
  }
}

async function queueRecheck(email: string, prefix: string, suffix: string): Promise<void> {
  try {
    // One pending re-check per (address, password): the sign-up wrapper and Better Auth's hook
    // may both have skipped the same password.
    const hash = suffixHash(suffix);
    await db.exec`
      INSERT INTO breach_rechecks (id, email, prefix, suffix_hash, due_at)
      SELECT ${uuidv7()}::text, ${email}::text, ${prefix}::text, ${hash}::text,
             now() + interval '15 minutes'
      WHERE NOT EXISTS (
        SELECT 1 FROM breach_rechecks
        WHERE email = ${email}::text AND suffix_hash = ${hash}::text AND status = 'pending')`;
  } catch (e) {
    warn("breach re-check not queued", { error: e instanceof Error ? e.message : String(e) });
  }
}

const MAX_ATTEMPTS = 24;

/** One pass over due re-checks (exported for tests). */
export async function runBreachRechecks(
  limit = 200,
): Promise<{ checked: number; breached: number }> {
  // queryAll, not a streaming query: the loop writes (UPDATE / DELETE) and sendAuthEmail reads the
  // member's locale, each on a pool connection of its own. A cursor kept open across them holds a
  // connection for the whole loop; with the pool otherwise busy that waited 30 s per row and failed
  // ("timeout establishing connection", CI run 43235902235, shard 2).
  const rows = await db.queryAll<{
    id: string;
    email: string;
    prefix: string;
    suffix_hash: string;
    attempts: number;
  }>`
    SELECT id, email, prefix, suffix_hash, attempts FROM breach_rechecks
    WHERE status = 'pending' AND due_at <= now()
    ORDER BY due_at LIMIT ${limit}`;
  let checked = 0;
  let breached = 0;
  for (const r of rows) {
    let suffixes: ReadonlySet<string>;
    try {
      suffixes = await lookupRange(r.prefix, 5_000);
    } catch {
      const attempts = r.attempts + 1;
      if (attempts >= MAX_ATTEMPTS)
        await db.exec`UPDATE breach_rechecks SET status = 'expired', attempts = ${attempts} WHERE id = ${r.id}`;
      else
        await db.exec`
          UPDATE breach_rechecks SET attempts = ${attempts}, due_at = now() + interval '1 hour'
          WHERE id = ${r.id}`;
      continue;
    }
    checked++;
    const found = [...suffixes].some((s) => suffixHash(s) === r.suffix_hash);
    if (found) {
      breached++;
      await sendAuthEmail({ kind: "password_breached", to: r.email, dedupe: r.id });
    }
    // Settled: nothing about the password is kept.
    await db.exec`DELETE FROM breach_rechecks WHERE id = ${r.id}`;
  }
  return { checked, breached };
}

/** Internal: the hourly cron's endpoint (jobs.ts). */
export const breachRecheck = api(
  { expose: false, method: "POST", path: "/internal/identity/breach-recheck" },
  async (): Promise<{ checked: number; breached: number }> => runBreachRechecks(),
);
