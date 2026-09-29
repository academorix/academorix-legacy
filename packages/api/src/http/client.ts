import type { Me } from "@academorix/domain";

import type { AcademorixClient } from "../client";
import { ApiError, NotAvailableError } from "../errors";
import Client from "../generated/encore-client";
import type { TenancySnapshot } from "../tenancy";
import { toApiError } from "./errors";
import { retryingFetch, type RetryOptions, type UrlFetch } from "./retry";
import { DEFAULT_HTTP_SERVICES, HTTP_ROUTES, type HttpRoutes, type RouteContext } from "./routes";

/*
 * `createHttpClient` — `AcademorixClient` over the Encore API, per method:
 *
 *   - a method in `HTTP_ROUTES` calls its endpoint through the generated client
 *     (`src/generated/encore-client.ts`, `pnpm --filter @academorix/backend gen:client`);
 *   - every other method falls back to the fixture adapter, signed in as the same person
 *     (the "fixture shadow": `GET /auth/get-session` → email → `fixture.signIn`). The dev seed
 *     loads the fixture world into the backend, so the same demo accounts exist on both sides.
 *
 * Auth: `cookie` (console — Better Auth's HttpOnly session cookie, `credentials: "include"`) or
 * `bearer` (mobile — a session token or JWT from secure storage, refreshed once on a 401).
 * Every request carries `X-Scope-Path` from the active scope when there is one (the server keeps
 * it only inside a granted path). Writes carry the contract's `idempotencyKey` as the
 * `Idempotency-Key` header (the generated client maps it). 429 / 503 are retried with backoff.
 * Errors are `ApiError` with the contract's codes (`HttpApiError` keeps Encore's own).
 */

export type HttpAuth =
  | { kind: "cookie" }
  | {
      kind: "bearer";
      /** The current bearer (session token or JWT); null when signed out. */
      token(): Promise<string | null>;
      /** Called once after a 401: return a fresh token, or null to give up. */
      refresh?(): Promise<string | null>;
      /** The server rotated the session token (`set-auth-token`). */
      onToken?(token: string): void | Promise<void>;
      /** The tenant changed server-side: a cached JWT's `activeTenantId` claim is stale. */
      invalidate?(): void;
    };

export interface HttpClientOptions {
  /** The Encore API origin, e.g. `http://localhost:4000`. */
  baseURL: string;
  auth: HttpAuth;
  fetch?: typeof fetch;
  /** The active scope's ltree path, sent as `X-Scope-Path` (null / undefined = "All"). */
  scopePath?: () => string | null | undefined;
  /**
   * Serves every method without an endpoint yet. Usually `createFixtureClient(...)`. Omit it
   * with `strict` (staging / production builds, which then never bundle the fixture code).
   */
  fixture?: AcademorixClient;
  /**
   * No fixture fallback, ever: a method without an endpoint (or whose service is switched off)
   * rejects with `ApiError("unavailable")` — a clear error state, never demo data. Set for
   * staging and production (`resolveApiMode(...).strict`).
   */
  strict?: boolean;
  retry?: RetryOptions;
  /** Clock for date-relative reads (default `Date.now`); the contract test pins it. */
  now?: () => number;
  /** The method map (tests pass their own). Default `HTTP_ROUTES`. */
  routes?: HttpRoutes;
  /**
   * Encore services whose mapped methods go over http; the rest of the map stays on the
   * fixture. Default `DEFAULT_HTTP_SERVICES`; `"all"` switches on everything mapped.
   */
  services?: readonly string[] | "all";
}

export type HttpAcademorixClient = AcademorixClient & {
  /** `http` or `fixture`, per method — what this instance actually does. */
  readonly backing: Readonly<Record<string, "http" | "fixture">>;
};

/**
 * Contract methods every instance handles itself (session plumbing), whatever the map says.
 * `me` is a route (`GET /identity/me`) when identity is switched on; otherwise the fixture
 * shadow's, with the real tenancy snapshot's tenant and memberships.
 */
const SESSION_METHODS = new Set(["signIn", "signOut", "setToken", "demoAccounts"]);

/** Property reads a Proxy must pass through (promise / serializer probes), never as methods. */
const PROBES = new Set(["then", "toJSON", "constructor", "asymmetricMatch", "nodeType"]);

const notAvailable = (what: string) => new NotAvailableError(what);

export function createHttpClient(opts: HttpClientOptions): HttpAcademorixClient {
  const routes = opts.routes ?? HTTP_ROUTES;
  const services = opts.services ?? DEFAULT_HTTP_SERVICES;
  const enabled = (service: string) => services === "all" || services.includes(service);
  const strict = opts.strict === true;
  if (!strict && !opts.fixture)
    throw new Error("createHttpClient: `fixture` is required unless `strict` is set.");
  const fixture = strict ? undefined : opts.fixture;
  const baseFetch: UrlFetch = (url, init) => (opts.fetch ?? fetch)(url, init);
  const auth = opts.auth;
  let staticToken: string | null = null;

  const bearerToken = async (): Promise<string | null> =>
    auth.kind === "bearer" ? (staticToken ?? (await auth.token())) : null;

  /** 401 → refresh once (bearer), then retry with the new token; captures rotated tokens. */
  const authFetch: UrlFetch = async (input, init) => {
    let res = await baseFetch(input, init);
    if (auth.kind !== "bearer") return res;
    const rotated = res.headers.get("set-auth-token");
    if (rotated) await auth.onToken?.(rotated);
    if (res.status === 401 && auth.refresh && !staticToken) {
      const fresh = await auth.refresh().catch(() => null);
      if (fresh) {
        const headers = { ...(init?.headers as Record<string, string> | undefined) };
        for (const k of Object.keys(headers))
          if (k.toLowerCase() === "authorization") delete headers[k];
        headers["authorization"] = `Bearer ${fresh}`;
        res = await baseFetch(input, { ...init, headers });
      }
    }
    return res;
  };

  const enc = new Client(opts.baseURL.replace(/\/$/, ""), {
    fetcher: retryingFetch(authFetch, opts.retry) as unknown as typeof fetch,
    requestInit: { credentials: auth.kind === "cookie" ? "include" : "omit" },
    auth: async () => {
      const token = await bearerToken();
      const scopePath = opts.scopePath?.() ?? undefined;
      return {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(scopePath ? { scopePath } : {}),
      };
    },
  });

  // --- the fixture shadow -----------------------------------------------------------------
  let snapshot: TenancySnapshot | null = null;
  let shadow: Promise<void> | null = null;
  let alignedSlug: string | null = null;

  async function sessionEmail(): Promise<string | null> {
    const res = await enc.identity.betterAuth("GET", ["get-session"]);
    const body = (await res.json().catch(() => null)) as { user?: { email?: unknown } } | null;
    return typeof body?.user?.email === "string" ? body.user.email : null;
  }

  function ensureShadow(): Promise<void> {
    if (!fixture) return Promise.reject(notAvailable("This screen"));
    shadow ??= (async () => {
      const email = await sessionEmail().catch((e: unknown) => {
        throw toApiError(e);
      });
      if (!email) throw new ApiError("unauthenticated", "Not signed in");
      try {
        await fixture!.signIn({ email });
      } catch {
        throw new ApiError(
          "failed_precondition",
          "Signed in, but this screen still runs on fixture data and this account isn't in it.",
        );
      }
    })().catch((e: unknown) => {
      shadow = null;
      throw e;
    });
    return shadow.then(alignShadowTenant);
  }

  /** Keep the shadow in the tenant the real session is in (matched by slug; best effort). */
  async function alignShadowTenant(): Promise<void> {
    const slug = snapshot?.tenant.slug;
    if (!slug || slug === alignedSlug) return;
    try {
      const me = await fixture!.me();
      const target = me.memberships.find((m) => m.tenant.slug === slug);
      if (target && target.tenant.id !== me.activeTenantId)
        await fixture!.switchTenant({
          idempotencyKey: `shadow-${slug}`,
          tenantId: target.tenant.id,
        });
      alignedSlug = slug;
    } catch {
      /* the shadow keeps its tenant; fixture reads still answer */
    }
  }

  const ctx: RouteContext = {
    enc,
    now: opts.now ?? Date.now,
    tenancyChanged(s) {
      const changed = snapshot?.tenant.id !== s.tenant.id;
      snapshot = s;
      if (changed && auth.kind === "bearer") auth.invalidate?.();
    },
  };

  // --- assemble ----------------------------------------------------------------------------
  const out: Record<string, unknown> = {};
  const backing: Record<string, "http" | "fixture"> = {};
  const fx = (fixture ?? {}) as unknown as Record<string, unknown>;
  const names = new Set([...Object.keys(fx), ...Object.keys(routes)]);

  for (const name of names) {
    if (SESSION_METHODS.has(name)) continue;
    const route = routes[name as keyof AcademorixClient];
    if (route && enabled(route.service)) {
      const impl = (route.impl as (c: RouteContext) => (...a: unknown[]) => Promise<unknown>)(ctx);
      out[name] = async (...args: unknown[]) => {
        try {
          return await impl(...args);
        } catch (e) {
          throw toApiError(e);
        }
      };
      backing[name] = "http";
    } else if (typeof fx[name] === "function") {
      const method = fx[name] as (...a: unknown[]) => Promise<unknown>;
      out[name] = async (...args: unknown[]) => {
        await ensureShadow();
        return method.apply(fixture, args);
      };
      backing[name] = "fixture";
    }
  }

  // Session plumbing. Signing in happens in `@academorix/identity` (Better Auth); these keep
  // the fixture shadow in step and let a native caller pin a bearer token.
  out["setToken"] = (t: string | null) => {
    staticToken = t;
  };
  out["signIn"] = async (input: { email: string }) => {
    if (!fixture) throw notAvailable("Demo sign-in");
    shadow = null;
    alignedSlug = null;
    const r = await fixture.signIn(input);
    shadow = Promise.resolve();
    return r;
  };
  out["signOut"] = async () => {
    shadow = null;
    alignedSlug = null;
    snapshot = null;
    staticToken = null;
    await fixture?.signOut();
  };
  out["demoAccounts"] = async () => [];
  if (backing["me"] !== "http")
    out["me"] = async (): Promise<Me> => {
      await ensureShadow();
      const me = await fixture!.me();
      if (!snapshot) return me;
      return {
        ...me,
        activeTenantId: snapshot.tenant.id,
        memberships: snapshot.memberships,
      };
    };
  for (const n of SESSION_METHODS) backing[n] = "fixture";

  if (!strict) return Object.assign(out as unknown as AcademorixClient, { backing });

  // Strict: every method without an endpoint (the fixture would have named them) is a clear
  // "not available" rejection instead of demo data. A Proxy, because without the fixture the
  // contract's method names aren't known here.
  return new Proxy(Object.assign(out, { backing }), {
    get(target, prop, receiver) {
      if (prop in target || typeof prop !== "string" || PROBES.has(prop))
        return Reflect.get(target, prop, receiver);
      return async () => {
        throw notAvailable(prop);
      };
    },
  }) as unknown as HttpAcademorixClient;
}
