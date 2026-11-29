/**
 * Per-connection access tokens with **single-flight refresh**.
 *
 * Footbar refresh tokens rotate and are one-time: two concurrent refreshes
 * with the same token burn it and force the player to re-consent. So every
 * refresh for a connection runs (1) behind an in-process promise map and
 * (2) inside an injected cross-instance lock (a Postgres advisory lock in the
 * backend), and re-reads the store inside the lock in case another worker
 * already rotated. `invalid_grant` → the connection is marked `needs_reconnect`
 * and the stored refresh token is discarded.
 */
import { FootbarOAuthError, FootbarReconnectRequired } from "../client/errors";
import type { TokenResponse } from "../epts/schemas";

export interface StoredTokens {
  accessToken: string;
  refreshToken: string;
  /** Epoch ms when the access token expires. */
  expiresAt: number;
  scope: string;
  externalUserId: string;
}

/** Backed by an encrypted-at-rest table in the backend; an in-memory map in tests. */
export interface TokenStore {
  get(connectionId: string): Promise<StoredTokens | null>;
  /** Must be durable before it resolves — the old refresh token is already dead. */
  save(connectionId: string, tokens: StoredTokens): Promise<void>;
  /** Discard tokens and flag the connection; notify the guardian / athlete. */
  markNeedsReconnect(connectionId: string, reason: string): Promise<void>;
}

/** Mutual exclusion across processes for one key. */
export interface ConnectionLock {
  withLock<T>(key: string, fn: () => Promise<T>): Promise<T>;
}

export interface TokenManagerOptions {
  store: TokenStore;
  refresh: (refreshToken: string) => Promise<TokenResponse>;
  lock?: ConnectionLock;
  now?: () => number;
  /** Refresh this long before expiry. Default 5 min. */
  skewMs?: number;
}

export interface TokenManager {
  /** A valid access token, refreshing (once, for everyone waiting) when near expiry. */
  getAccessToken(connectionId: string): Promise<string>;
  /** Force a refresh after a 401 — unless someone already replaced `staleAccessToken`. */
  invalidate(connectionId: string, staleAccessToken: string): Promise<string>;
}

export function toStoredTokens(t: TokenResponse, now: number): StoredTokens {
  return {
    accessToken: t.access_token,
    refreshToken: t.refresh_token,
    expiresAt: now + t.expires_in * 1000,
    scope: t.scope,
    externalUserId: String(t.user.id),
  };
}

/** Process-local lock — fine for one instance and for tests. */
export function createInMemoryLock(): ConnectionLock {
  const tails = new Map<string, Promise<unknown>>();
  return {
    async withLock(key, fn) {
      const prev = tails.get(key) ?? Promise.resolve();
      let release!: () => void;
      const mine = new Promise<void>((r) => (release = r));
      const tail = prev.then(() => mine);
      tails.set(key, tail);
      await prev;
      try {
        return await fn();
      } finally {
        release();
        if (tails.get(key) === tail) tails.delete(key);
      }
    },
  };
}

export function createTokenManager(o: TokenManagerOptions): TokenManager {
  const now = o.now ?? Date.now;
  const skew = o.skewMs ?? 5 * 60_000;
  const lock = o.lock ?? createInMemoryLock();
  const inflight = new Map<string, Promise<string>>();

  const fresh = (t: StoredTokens) => t.expiresAt - skew > now();

  /** `stale`: refresh unless the stored access token already differs from it. */
  const refreshOnce = (connectionId: string, stale: string | null): Promise<string> => {
    const running = inflight.get(connectionId);
    if (running) return running;
    const p = lock
      .withLock(`footbar:${connectionId}`, async () => {
        const current = await o.store.get(connectionId);
        if (!current) throw new FootbarReconnectRequired(connectionId);
        // Another worker rotated while we waited for the lock.
        if (stale === null ? fresh(current) : current.accessToken !== stale && fresh(current))
          return current.accessToken;
        let next: TokenResponse;
        try {
          next = await o.refresh(current.refreshToken);
        } catch (e) {
          if (e instanceof FootbarOAuthError && e.error === "invalid_grant") {
            await o.store.markNeedsReconnect(connectionId, "Footbar access was revoked or expired");
            throw new FootbarReconnectRequired(connectionId);
          }
          throw e;
        }
        const stored = toStoredTokens(next, now());
        await o.store.save(connectionId, stored);
        return stored.accessToken;
      })
      .finally(() => inflight.delete(connectionId));
    inflight.set(connectionId, p);
    return p;
  };

  return {
    async getAccessToken(connectionId) {
      const running = inflight.get(connectionId);
      if (running) return running;
      const t = await o.store.get(connectionId);
      if (!t) throw new FootbarReconnectRequired(connectionId);
      if (fresh(t)) return t.accessToken;
      return refreshOnce(connectionId, null);
    },
    invalidate: (connectionId, staleAccessToken) => refreshOnce(connectionId, staleAccessToken),
  };
}
