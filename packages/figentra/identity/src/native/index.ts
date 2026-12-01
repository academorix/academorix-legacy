import type { BiometricGate, BiometricKind, BiometricResult } from "../core/biometric";
import type { TokenStore } from "../core/client";

export {
  rotatingBearer,
  TRADE_RETRY_MS,
  type RotatingBearer,
  type RotatingBearerAuth,
} from "../core/rotating-bearer";

/*
 * @academorix/identity/native — the Expo app.
 *
 * Bearer tokens (server `bearer()` plugin) kept in pluggable secure storage. The package does
 * not import `expo-secure-store` itself — the app passes it in — so this entry stays free of
 * native modules and the package keeps no copy of react-native / expo.
 *
 *   import * as SecureStore from "expo-secure-store";
 *   const store = secureTokenStore(SecureStore, "academorix.session");
 *   // live (Better Auth, bearer) — a separate subpath so fixture builds don't bundle better-auth:
 *   import { createNativeIdentityClient } from "@academorix/identity/native/live";
 *   const credentials = rotatingBearer({ apiBaseURL, authBaseURL, storage: store });
 *   const identity = createNativeIdentityClient({ baseURL, storage: credentials.store });
 *   // the API client: createHttpClient({ baseURL, auth: credentials.auth })
 *
 * Face ID unlock / payment re-auth: `localAuthBiometricGate(LocalAuthentication)` — the app
 * passes `expo-local-authentication` in, the same way it passes SecureStore.
 */

/** The subset of `expo-secure-store` this needs — any secure key/value store with this shape. */
export interface SecureStorage {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

/** A `TokenStore` over secure storage. Storage failures read as "no token". */
export function secureTokenStore(storage: SecureStorage, key: string): TokenStore {
  return {
    get: () => storage.getItemAsync(key).catch(() => null),
    set: (t) => storage.setItemAsync(key, t).catch(() => undefined),
    clear: () => storage.deleteItemAsync(key).catch(() => undefined),
  };
}

/** The subset of `expo-local-authentication` the gate needs. Enum values are the module's. */
export interface LocalAuthenticationLike {
  hasHardwareAsync(): Promise<boolean>;
  isEnrolledAsync(): Promise<boolean>;
  /** 1 fingerprint · 2 facial recognition · 3 iris (expo `AuthenticationType`). */
  supportedAuthenticationTypesAsync(): Promise<number[]>;
  /** 0 none · 1 secret (passcode) · 2/3 biometric (expo `SecurityLevel`). */
  getEnrolledLevelAsync(): Promise<number>;
  authenticateAsync(options: {
    promptMessage: string;
    cancelLabel?: string;
    fallbackLabel?: string;
    disableDeviceFallback?: boolean;
  }): Promise<{ success: true } | { success: false; error: string }>;
}

const FAILURE: Record<string, Extract<BiometricResult, { ok: false }>["reason"]> = {
  user_cancel: "cancelled",
  system_cancel: "cancelled",
  app_cancel: "cancelled",
  user_fallback: "cancelled",
  not_enrolled: "not_enrolled",
  passcode_not_set: "not_enrolled",
  not_available: "unavailable",
  lockout: "lockout",
};

/**
 * `BiometricGate` over expo-local-authentication. Face ID / Touch ID first; the device passcode
 * is allowed as the fallback (so a person whose face isn't read can still pay), which is why
 * `available()` reports `device_credential` when only a passcode is set.
 */
export function localAuthBiometricGate(
  la: LocalAuthenticationLike,
  copy: { cancel: string; fallback: string } = { cancel: "Cancel", fallback: "Use passcode" },
): BiometricGate {
  return {
    async available(): Promise<BiometricKind> {
      try {
        if ((await la.hasHardwareAsync()) && (await la.isEnrolledAsync())) {
          const types = await la.supportedAuthenticationTypesAsync();
          if (types.includes(2)) return "face";
          if (types.includes(1)) return "fingerprint";
          if (types.includes(3)) return "iris";
        }
        return (await la.getEnrolledLevelAsync()) >= 1 ? "device_credential" : "none";
      } catch {
        return "none";
      }
    },
    async authenticate({ prompt, allowPasscode }): Promise<BiometricResult> {
      try {
        const noPasscode = allowPasscode === false;
        const r = await la.authenticateAsync({
          promptMessage: prompt,
          cancelLabel: copy.cancel,
          ...(noPasscode ? { disableDeviceFallback: true } : { fallbackLabel: copy.fallback }),
        });
        if (r.success) return { ok: true };
        return { ok: false, reason: FAILURE[r.error] ?? "failed" };
      } catch {
        return { ok: false, reason: "unavailable" };
      }
    },
  };
}

/**
 * Bearer auth for the Encore API from the session token in secure storage (`secureTokenStore`).
 * The phone app now uses `rotatingBearer` (ACA-2783), which falls back to exactly this path when the
 * server does not rotate; this stays for a caller that only ever holds a session token.
 *
 * Requests carry a short-lived JWT (`GET /auth/token`, Better Auth's jwt plugin — verified by the
 * backend against JWKS, no DB call), minted from the session token and cached until a minute
 * before it expires. `refresh()` (the http client calls it once after a 401) mints a new one;
 * `invalidate()` drops it when the tenant changes (the JWT carries `activeTenantId`). If the
 * token endpoint can't be reached, the session token itself is sent as the bearer. A rotated
 * session token (`set-auth-token`) is written back to storage.
 *
 * The shape matches `HttpAuth` (`kind: "bearer"`) from `@academorix/api/http`.
 */
export function jwtBearerAuth(opts: {
  /** Better Auth's mount point, e.g. `http://localhost:4000/auth`. */
  authBaseURL: string;
  session: TokenStore;
  fetch?: typeof fetch;
  now?: () => number;
}) {
  const doFetch = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const now = opts.now ?? Date.now;
  let cached: { jwt: string; refreshAt: number } | null = null;
  let inflight: Promise<string | null> | null = null;
  // Bumped by `invalidate()`: a mint that started before it (e.g. for the person who just signed
  // out) never caches its JWT, and nobody waiting after it joins that stale mint.
  let generation = 0;

  async function mint(): Promise<string | null> {
    const started = generation;
    const session = await opts.session.get();
    if (!session) return null;
    let res: Response;
    try {
      res = await doFetch(`${opts.authBaseURL.replace(/\/$/, "")}/token`, {
        headers: { authorization: `Bearer ${session}` },
        credentials: "omit",
      });
    } catch {
      return session; // offline token endpoint: the session token still authenticates
    }
    const rotated = res.headers.get("set-auth-token");
    if (rotated) await opts.session.set(rotated);
    if (res.status === 401) {
      await opts.session.clear();
      return null;
    }
    if (!res.ok) return rotated ?? session;
    const body = (await res.json().catch(() => null)) as { token?: unknown } | null;
    if (typeof body?.token !== "string") return rotated ?? session;
    if (started !== generation) return null;
    const exp = jwtExpiry(body.token);
    cached = { jwt: body.token, refreshAt: exp ? exp - 60_000 : now() + 5 * 60_000 };
    return body.token;
  }

  const fresh = () => {
    if (inflight) return inflight;
    const p: Promise<string | null> = mint().finally(() => {
      if (inflight === p) inflight = null;
    });
    inflight = p;
    return p;
  };

  return {
    kind: "bearer" as const,
    async token(): Promise<string | null> {
      if (cached && cached.refreshAt > now()) return cached.jwt;
      cached = null;
      return fresh();
    },
    async refresh(): Promise<string | null> {
      cached = null;
      return fresh();
    },
    /**
     * Drops the cached JWT (and detaches any mint in flight). Called when the tenant changes and
     * on every sign-out / sign-in: the JWT names a person, so it must never outlive the session.
     */
    invalidate(): void {
      generation += 1;
      cached = null;
      inflight = null;
    },
    async onToken(token: string): Promise<void> {
      await opts.session.set(token);
    },
  };
}

/** `exp` (ms) from a JWT's payload, or null. No verification — the server verifies. */
export function jwtExpiry(jwt: string): number | null {
  try {
    const part = jwt.split(".")[1];
    if (!part) return null;
    const b64 = part
      .replace(/-/g, "+")
      .replace(/_/g, "/")
      .padEnd(Math.ceil(part.length / 4) * 4, "=");
    const payload = JSON.parse(globalThis.atob(b64)) as { exp?: unknown };
    return typeof payload.exp === "number" ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}
