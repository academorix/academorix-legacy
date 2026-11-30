/*
 * The revoked-before rule (ACA-2919, shared with ACA-2773): an ended session stops working at once.
 *
 * Every way of ending a member's sessions moves a stamp forward: "This wasn't me", "Sign out
 * everywhere", a password reset, an operator or staff factor reset or an approved recovery, an
 * account claimed by its domain's single sign-on or purged as unproven, an account deletion, a
 * recovery cancelled, a guardian's login help, an address change undone, an account merged away
 * (every academy), and a removal from one academy, leaving it or a directory deprovisioning (that
 * academy only). The authHandler
 * (auth.ts) compares every credential it is shown with the stamps that cover it:
 *
 *   everywhere   a stamp for every academy refuses each session, bearer token and JWT issued
 *                before it (an API key belongs to its academy, not to a sign-in: only an
 *                academy's stamp reaches it)
 *   academy      a stamp for one academy refuses each credential issued before it while the
 *                request would act in that academy (the session's own academy, a tab's hint or an
 *                API key's academy); the member's other academies are never touched
 *   unknown      a credential whose issue time is unknown is refused under any stamp that covers it
 *   cache        the stamps are read from identity's database and kept in memory for at most five
 *                seconds (`REVOCATION_TTL_MS`); a read that fails is never cached. While reads fail,
 *                an instance may answer from its last good read for at most five minutes
 *                (`STALE_MAX_MS`, stale-while-error, CTO FIG-88), logging and counting each time;
 *                after that, or with no good read, it refuses the request (fails closed)
 *
 * This file is pure (no Encore import): the rule, the stamps' shape and the short-lived cache, so
 * the unit tests run without the runtime. Reading and writing the stamps is token-revocation.ts.
 */

/** The longest a member's stamps (or a session's liveness) may be served from memory: 5 s. */
export const REVOCATION_TTL_MS = 5_000;

/**
 * Stale-while-error (CTO FIG-88, 30 Nov): while the stamps can't be read, the last good read may
 * answer for at most 5 minutes from when it was read; then the check fails closed.
 */
export const STALE_MAX_MS = 5 * 60_000;

/** Why a stamp moved. Ids and these words are all the security event records. */
export const REVOCATION_CAUSES = [
  // Every academy.
  "wasnt_me",
  "sign_out_everywhere",
  "password_reset",
  "factor_reset",
  "account_claimed",
  "unproven_access",
  "account_deleted",
  // Every academy, on the identity stack: a member recovery cancelled from its link, a guardian
  // helping a minor back into their login (ACA-2776), an address change undone (ACA-2771), the
  // account merged into another (ACA-2777).
  "recovery_cancelled",
  "login_help",
  "email_change_undone",
  "account_merged",
  // One academy (ACA-2773).
  "removed",
  "left",
  "deprovisioned",
] as const;
export type RevocationCause = (typeof REVOCATION_CAUSES)[number];

/** The causes that end access in one academy only; every other cause covers every academy. */
export const ACADEMY_CAUSES: ReadonlySet<RevocationCause> = new Set([
  "removed",
  "left",
  "deprovisioned",
]);

/** The scope column's value for a stamp that covers every academy (any other value is a tenant uuid). */
export const EVERY_ACADEMY = "*";

/** A member's revoked-before stamps, in epoch milliseconds. */
export interface RevocationStamps {
  /** The stamp that covers every academy, or null. */
  all: number | null;
  /** One stamp per academy (tenant uuid). */
  tenants: ReadonlyMap<string, number>;
}

export const NO_STAMPS: RevocationStamps = Object.freeze({ all: null, tenants: new Map() });

const msOf = (v: Date | string | number | null | undefined): number | null => {
  if (v === null || v === undefined) return null;
  const t = typeof v === "number" ? v : new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
};

/**
 * The stamps from identity's `token_revocations` rows. A row whose time can't be read covers its
 * scope from the beginning of time (it refuses rather than lets through).
 */
export function stampsFromRows(
  rows: readonly { scope: string; revokedBefore: Date | string | number | null }[],
): RevocationStamps {
  let all: number | null = null;
  const tenants = new Map<string, number>();
  for (const r of rows) {
    const at = msOf(r.revokedBefore) ?? Number.MAX_SAFE_INTEGER;
    if (r.scope === EVERY_ACADEMY) all = Math.max(all ?? at, at);
    else tenants.set(r.scope, Math.max(tenants.get(r.scope) ?? at, at));
  }
  return { all, tenants };
}

/** Whether a credential issued at `issuedAt` (null = unknown) is dead under `stamp` (null = none). */
export function issuedBefore(stamp: number | null, issuedAt: number | null): boolean {
  if (stamp === null) return false;
  if (issuedAt === null || !Number.isFinite(issuedAt)) return true;
  return issuedAt < stamp;
}

/** Whether a credential is dead in every academy (the member's every-academy stamp). */
export function revokedEverywhere(stamps: RevocationStamps, issuedAt: number | null): boolean {
  return issuedBefore(stamps.all, issuedAt);
}

/**
 * Whether a credential is dead in the academy the request acts in (`tenantUuid`): that academy's
 * own stamp. Null academy = nothing to check. Another academy's stamp never decides.
 */
export function revokedInAcademy(
  stamps: RevocationStamps,
  issuedAt: number | null,
  tenantUuid: string | null,
): boolean {
  if (!tenantUuid) return false;
  return issuedBefore(stamps.tenants.get(tenantUuid) ?? null, issuedAt);
}

/**
 * When a credential was issued, in epoch ms: a JWT's `iat` (seconds), a session row's or an API
 * key's creation time. A JWT's `iat` is whole seconds, so a JWT minted in the same second as a
 * stamp but after it reads as before it and is refused once; the app mints the next one a second
 * later (rounded against the token, never for it).
 */
export function issuedAtOf(v: {
  iatSeconds?: unknown;
  createdAt?: Date | string | null;
}): number | null {
  if (typeof v.iatSeconds === "number" && Number.isFinite(v.iatSeconds)) return v.iatSeconds * 1000;
  return msOf(v.createdAt ?? null);
}

/**
 * A small in-memory cache whose entries live at most `ttlMs` (never more than five seconds). A
 * load that throws is not cached. With `staleMs` (at most `STALE_MAX_MS`), a load that throws is
 * answered from the key's last good read while that read is at most `staleMs` old, and `onStale`
 * is told (the caller logs a line and counts a metric each time); otherwise, or with no good read,
 * the error reaches the caller, which refuses the request: a read that can't be made never lets a
 * credential through past the stale window. An entry is timed from when its load STARTED, so a
 * stamp written while it loaded is seen within the TTL either way.
 */
export class RevocationCache<V> {
  readonly #entries = new Map<string, { at: number; value: V }>();
  readonly #load: (key: string) => Promise<V>;
  readonly #ttlMs: number;
  readonly #clock: () => number;
  readonly #max: number;
  readonly #staleMs: number;
  readonly #onStale: ((key: string, ageMs: number) => void) | null;

  constructor(
    load: (key: string) => Promise<V>,
    options: {
      ttlMs?: number;
      clock?: () => number;
      max?: number;
      /** Stale-while-error window, 0 (none, the default) to `STALE_MAX_MS`. */
      staleMs?: number;
      /** Told each time a failed read is answered from the last good one. */
      onStale?: (key: string, ageMs: number) => void;
    } = {},
  ) {
    const ttlMs = options.ttlMs ?? REVOCATION_TTL_MS;
    if (!(ttlMs > 0 && ttlMs <= REVOCATION_TTL_MS))
      throw new RangeError(`a revocation cache lives at most ${REVOCATION_TTL_MS} ms`);
    const staleMs = options.staleMs ?? 0;
    if (!(staleMs >= 0 && staleMs <= STALE_MAX_MS))
      throw new RangeError(`a revocation cache answers stale for at most ${STALE_MAX_MS} ms`);
    this.#load = load;
    this.#ttlMs = ttlMs;
    this.#clock = options.clock ?? (() => Date.now());
    this.#max = options.max ?? 20_000;
    this.#staleMs = staleMs;
    this.#onStale = options.onStale ?? null;
  }

  async get(key: string): Promise<V> {
    const now = this.#clock();
    const hit = this.#entries.get(key);
    // A clock that went back reads as expired, never as fresh (and never as stale-usable).
    if (hit && now >= hit.at && now - hit.at < this.#ttlMs) return hit.value;
    let value: V;
    try {
      value = await this.#load(key);
    } catch (e) {
      // Stale-while-error: the last good read, while it is at most `staleMs` old; then closed.
      if (hit && now >= hit.at && now - hit.at <= this.#staleMs) {
        this.#onStale?.(key, now - hit.at);
        return hit.value;
      }
      this.#entries.delete(key);
      throw e;
    }
    this.#entries.delete(key);
    if (this.#entries.size >= this.#max) {
      const oldest = this.#entries.keys().next();
      if (!oldest.done) this.#entries.delete(oldest.value);
    }
    this.#entries.set(key, { at: now, value });
    return value;
  }

  /** Drop one entry (a stamp this instance just wrote), or every entry. */
  forget(key?: string): void {
    if (key === undefined) this.#entries.clear();
    else this.#entries.delete(key);
  }
}
