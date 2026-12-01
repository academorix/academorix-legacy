import type { TokenStore } from "./client";

/*
 * Rotating bearer credentials for an installed app (ACA-2783): the phone app today; the Electron
 * desktop app adopts it in its main process in the wave after w0d (ACA-2854, CTO ruling 29 Nov),
 * while the frozen Tauri console keeps its session token. Shell-neutral: no native module, the app
 * passes its secure storage in.
 *
 * After a sign-in the app holds Better Auth's session token. On first use it trades it
 * (`POST /identity/tokens/start`) for an access JWT (ten minutes, kept in memory only) and a
 * single-use refresh token (kept in secure storage in place of the session token, which is gone
 * from the device). Each refresh (`POST /identity/tokens/refresh`) spends the refresh token and
 * stores the next one BEFORE the new access token is used. Only one refresh is ever in flight: two
 * at once would present the same token twice, which the server treats as theft and ends the session.
 *
 * Back-compat both ways: a server without the routes (404), or one that refuses the trade (flag off,
 * not an app session), leaves the app on its session token, minting JWTs from it exactly as before
 * (`/auth/token`). A stored value is one or the other: `rt1:<refresh token>` or a session token. A
 * refusal (401) on either path means the session ended: storage is cleared and the app signs in.
 *
 * `store` is the identity client's `bearer`: `get` answers what Better Auth routes take (the access
 * JWT, which the server translates, or the session token), `set` takes a new session token from a
 * sign-in, `clear` signs out (the family is revoked). `auth` is the API client's `HttpAuth`.
 */

const REFRESH_PREFIX = "rt1:";

/** After a refused trade, the app asks again no sooner than this (one request per hour at most). */
export const TRADE_RETRY_MS = 60 * 60_000;

/** An access token is renewed this long before it expires. */
const EARLY_MS = 60_000;

type Credential = { kind: "refresh"; token: string } | { kind: "session"; token: string };

interface Pair {
  accessToken: string;
  accessExpiresAt: string;
  refreshToken: string;
}

const isPair = (v: unknown): v is Pair =>
  typeof v === "object" &&
  v !== null &&
  "accessToken" in v &&
  typeof v.accessToken === "string" &&
  "refreshToken" in v &&
  typeof v.refreshToken === "string" &&
  "accessExpiresAt" in v &&
  typeof v.accessExpiresAt === "string";

export interface RotatingBearerAuth {
  kind: "bearer";
  token(): Promise<string | null>;
  refresh(): Promise<string | null>;
  invalidate(): void;
  onToken(token: string): Promise<void>;
}

export interface RotatingBearer {
  /** The identity client's bearer store. */
  store: TokenStore;
  /** The API client's auth (`HttpAuth`, kind `bearer`). */
  auth: RotatingBearerAuth;
}

export function rotatingBearer(opts: {
  /** The Encore API origin (`/identity/tokens/*`). */
  apiBaseURL: string;
  /** Better Auth's mount, e.g. `https://api…/auth` (the session-token path's `/token`). */
  authBaseURL: string;
  /** Secure storage (SecureStore, the OS keychain). */
  storage: TokenStore;
  fetch?: typeof fetch;
  now?: () => number;
}): RotatingBearer {
  const doFetch = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const now = opts.now ?? Date.now;
  const api = opts.apiBaseURL.replace(/\/$/, "");
  const authBase = opts.authBaseURL.replace(/\/$/, "");
  let cached: { jwt: string; refreshAt: number } | null = null;
  let inflight: Promise<string | null> | null = null;
  // Bumped by invalidate() and sign-out: a fresh started before it never caches its JWT.
  let generation = 0;
  let tradeRefusedAt: number | null = null;

  async function read(): Promise<Credential | null> {
    const v = await opts.storage.get();
    if (!v) return null;
    return v.startsWith(REFRESH_PREFIX)
      ? { kind: "refresh", token: v.slice(REFRESH_PREFIX.length) }
      : { kind: "session", token: v };
  }

  const post = (path: string, init: { bearer?: string; body?: unknown }) =>
    doFetch(`${api}${path}`, {
      method: "POST",
      credentials: "omit",
      headers: {
        "content-type": "application/json",
        ...(init.bearer ? { authorization: `Bearer ${init.bearer}` } : {}),
      },
      body: JSON.stringify(init.body ?? {}),
    });

  async function keep(p: Pair, started: number): Promise<string> {
    // The next refresh token is stored first: the one just spent is worthless from now on.
    await opts.storage.set(`${REFRESH_PREFIX}${p.refreshToken}`);
    tradeRefusedAt = null;
    if (started === generation) {
      const exp = Date.parse(p.accessExpiresAt);
      cached = {
        jwt: p.accessToken,
        refreshAt: Number.isFinite(exp) ? exp - EARLY_MS : now() + 5 * 60_000,
      };
    }
    return p.accessToken;
  }

  async function refreshWith(token: string, started: number): Promise<string | null> {
    let res: Response;
    try {
      res = await post("/identity/tokens/refresh", { body: { refreshToken: token } });
    } catch {
      return cached?.jwt ?? null; // offline: keep the refresh token for the next try
    }
    if (res.status === 401) {
      await opts.storage.clear();
      cached = null;
      return null;
    }
    if (!res.ok) return cached?.jwt ?? null;
    const body: unknown = await res.json().catch(() => null);
    return isPair(body) ? keep(body, started) : (cached?.jwt ?? null);
  }

  /** The older path: a JWT minted from the session token (and an occasional try at the trade). */
  async function fromSession(token: string, started: number): Promise<string | null> {
    if (tradeRefusedAt === null || now() - tradeRefusedAt >= TRADE_RETRY_MS) {
      let res: Response | null = null;
      try {
        res = await post("/identity/tokens/start", { bearer: token });
      } catch {
        res = null;
      }
      if (res?.status === 401) {
        await opts.storage.clear();
        cached = null;
        return null;
      }
      if (res?.ok) {
        const body: unknown = await res.json().catch(() => null);
        if (isPair(body)) return keep(body, started);
      }
      tradeRefusedAt = now();
    }
    let res: Response;
    try {
      res = await doFetch(`${authBase}/token`, {
        headers: { authorization: `Bearer ${token}` },
        credentials: "omit",
      });
    } catch {
      return token; // offline token endpoint: the session token still authenticates
    }
    const rotated = res.headers.get("set-auth-token");
    if (rotated) await opts.storage.set(rotated);
    if (res.status === 401) {
      await opts.storage.clear();
      return null;
    }
    if (!res.ok) return rotated ?? token;
    const body: unknown = await res.json().catch(() => null);
    const jwt =
      typeof body === "object" && body !== null && "token" in body && typeof body.token === "string"
        ? body.token
        : null;
    if (!jwt) return rotated ?? token;
    if (started === generation) cached = { jwt, refreshAt: jwtRefreshAt(jwt, now()) };
    return jwt;
  }

  async function mint(): Promise<string | null> {
    const started = generation;
    const cred = await read();
    if (!cred) return null;
    return cred.kind === "refresh"
      ? refreshWith(cred.token, started)
      : fromSession(cred.token, started);
  }

  /** One mint at a time: a second caller joins the one in flight (never a second refresh). */
  const fresh = (): Promise<string | null> => {
    if (inflight) return inflight;
    const p: Promise<string | null> = mint().finally(() => {
      if (inflight === p) inflight = null;
    });
    inflight = p;
    return p;
  };

  /** Waits for a refresh in flight to store its token, so a sign-out never leaves one behind. */
  const settle = async () => {
    const p = inflight;
    if (p) await p.catch(() => null);
  };

  async function currentToken(): Promise<string | null> {
    if (cached && cached.refreshAt > now()) return cached.jwt;
    cached = null;
    return fresh();
  }

  /** A new session token from a sign-in: replaces whatever was there (an old family is revoked). */
  async function takeSessionToken(sessionToken: string): Promise<void> {
    // The same session again (Better Auth re-sends its token as it slides the session, signed or
    // bare: `<token>.<signature>` and `<token>` are one session): nothing new.
    const current = await read();
    if (current?.kind === "session" && sameSession(current.token, sessionToken)) return;
    generation += 1;
    cached = null;
    await settle();
    const prev = await read();
    if (prev?.kind === "refresh") await revoke(prev.token);
    tradeRefusedAt = null;
    await opts.storage.set(sessionToken);
  }

  async function revoke(refreshToken: string): Promise<void> {
    await post("/identity/tokens/revoke", { body: { refreshToken } }).catch(() => undefined);
  }

  const auth: RotatingBearerAuth = {
    kind: "bearer",
    token: currentToken,
    async refresh() {
      cached = null;
      return fresh();
    },
    invalidate() {
      generation += 1;
      cached = null;
    },
    onToken: takeSessionToken,
  };

  const store: TokenStore = {
    async get() {
      const t = await currentToken();
      const cred = await read();
      // A family: Better Auth routes take the access JWT (the server stands it in for the session).
      if (cred?.kind === "refresh") return t;
      return cred?.token ?? null;
    },
    set: takeSessionToken,
    async clear() {
      generation += 1;
      cached = null;
      await settle();
      const cred = await read();
      if (cred?.kind === "refresh") await revoke(cred.token);
      await opts.storage.clear();
    },
  };

  return { store, auth };
}

/** Whether two session-token values name one session (a signed value is `<token>.<signature>`). */
const sameSession = (a: string, b: string): boolean => a.split(".")[0] === b.split(".")[0];

function jwtRefreshAt(jwt: string, now: number): number {
  try {
    const part = jwt.split(".")[1];
    if (!part) return now + 5 * 60_000;
    const b64 = part
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(Math.ceil(part.length / 4) * 4, "=");
    const payload: unknown = JSON.parse(globalThis.atob(b64));
    const exp =
      typeof payload === "object" && payload !== null && "exp" in payload ? payload.exp : null;
    return typeof exp === "number" ? exp * 1000 - EARLY_MS : now + 5 * 60_000;
  } catch {
    return now + 5 * 60_000;
  }
}
