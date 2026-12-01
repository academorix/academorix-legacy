import type { Persona, Role } from "@academorix/domain";

import type { AcademorixClient, DemoAccount } from "../client";
import { ApiError, MaintenanceError, NotAvailableError, type ApiErrorCode } from "../errors";
import { SESSION_METHODS } from "../generated/academorix-client";
import type Client from "../generated/encore-client";
import type { ClientOptions } from "../generated/encore/base";
import type { TenancySnapshot } from "../platform/tenancy";
import { toApiError } from "./errors";
import { retryingFetch, type RetryOptions, type UrlFetch } from "./retry";
import { refusalCode, stepUpFetch, type StepUpOptions } from "./step-up";

import { DEFAULT_HTTP_SERVICES, HTTP_ROUTES, type HttpRoutes, type RouteContext } from "./routes";
import { lazyEncoreClient } from "./service-client";

/** ACA-2769: a role changed since this session's token was issued (lib/principal-guard.ts). */
export const SESSION_ROTATION_DUE_CODE = "session_rotation_due";

/** The path of a request URL, or null when it is not one. */
function pathOf(url: string): string | null {
  try {
    return new URL(url, "http://local.invalid").pathname;
  } catch {
    return null;
  }
}

/** Whether a request URL is one of the step-up endpoints that stamp the session (ACA-2769). */
export function isStepUpUrl(url: string): boolean {
  return /\/identity\/me\/step-up(\/passkey\/verify)?$/.test(pathOf(url) ?? "");
}

/**
 * Whether a request URL is one of the academy-founding endpoints (`POST /signup/academy`,
 * `POST /academies`, `POST /organizations/:id/academies`): the founder's session enters the new
 * academy, which replaces its token like a switch does (ACA-2769).
 */
export function isFoundingUrl(url: string): boolean {
  // Not anchored at the start: an API base URL may carry a path prefix (`/api`).
  return /\/(signup\/academy|academies|organizations\/[^/]+\/academies)$/.test(pathOf(url) ?? "");
}

/** Whether a request URL is one whose answer may carry the session's new token (ACA-2769). */
export function isRotatingUrl(url: string): boolean {
  return (
    isStepUpUrl(url) ||
    isFoundingUrl(url) ||
    /\/identity\/(switch-tenant|me\/session\/rotate)$/.test(pathOf(url) ?? "")
  );
}

/** A bearer app's new session token in a successful answer's body (`sessionToken`), if any. */
export async function rotatedTokenIn(res: Response): Promise<string | null> {
  if (!res.ok) return null;
  try {
    const body: unknown = await res.clone().json();
    const token =
      body !== null && typeof body === "object" ? Reflect.get(body, "sessionToken") : null;
    return typeof token === "string" && token.length > 0 ? token : null;
  } catch {
    return null;
  }
}

/*
 * `createHttpClient` — `AcademorixClient` over the Encore API, and nothing else:
 *
 *   - a method in `HTTP_ROUTES` whose service is switched on calls its endpoint through the
 *     generated client (`src/core/generated/encore/`, `pnpm --filter @academorix/backend gen:client`),
 *     each service's code loaded on its first call (`service-client.ts`);
 *   - every other method — unmapped, or mapped to a service that is switched off (the person
 *     registry until the data-residency decision) — rejects with `NotAvailableError`, without
 *     making a request. There is no fixture fallback: screens show "not available".
 *
 * Session plumbing is real or absent: signing in is Better Auth through `@academorix/identity`
 * (the console's HttpOnly cookie, the mobile app's bearer token); `me` is `GET /identity/me`;
 * `setToken` pins a bearer; `demoAccounts` lists the seed's accounts for Dev tools
 * (`GET /dev/demo-accounts`, a local or test-environment build only) and is `[]` everywhere else;
 * `devSeedSignIn` is Dev tools' "Sign in now" (`POST /auth/dev/seed-sign-in`, the same builds).
 *
 * Auth: `cookie` (console — `credentials: "include"`) or `bearer` (mobile — a session token or
 * JWT from secure storage, refreshed once on a 401). Every request carries `X-Scope-Path` from
 * the active scope when there is one (the server keeps it only inside a granted path). Writes
 * carry the contract's `idempotencyKey` as the `Idempotency-Key` header (the generated client
 * maps it). 429 / 503 are retried with backoff. Errors are `ApiError` with the contract's codes
 * (`HttpApiError` keeps Encore's own).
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
   * This tab's academy (`ten_…`, from its host), sent as `X-Tenant-Hint` (ADR 0014 §5). The
   * server uses it only for an academy the caller belongs to; otherwise the session default.
   */
  tenantHint?: () => string | null | undefined;
  retry?: RetryOptions;
  /** Clock for date-relative reads (default `Date.now`); the contract test pins it. */
  now?: () => number;
  /** The method map (tests pass their own). Default `HTTP_ROUTES`. */
  routes?: HttpRoutes;
  /**
   * Encore services whose mapped methods are switched on; a mapped method of any other service
   * is not available. Default `DEFAULT_HTTP_SERVICES`; `"all"` switches on everything mapped.
   */
  services?: readonly string[] | "all";
  /**
   * A development build against a local backend: `demoAccounts` asks the backend for the dev
   * seed's accounts (the endpoint itself answers only on Encore's local cloud). Off = `[]`.
   */
  localDevelopment?: boolean;
  /**
   * A test-environment build (local, dev, previews, staging; never production, where the console
   * compiles Dev tools out): `demoAccounts` asks the backend for the seed accounts and
   * `devSeedSignIn` may sign one in. The backend answers only on a test environment, behind
   * Cloudflare Access outside a local run. Off (with `localDevelopment` off) = no seed list and no
   * seed sign-in, without a request.
   */
  devTools?: boolean;
  /**
   * Where Dev tools' two calls go when that is not `baseURL` (the staging console: its own origin,
   * whose Worker forwards only `/api/dev/*` and `/api/auth/dev/*` to the API with the Cloudflare
   * Access token, apps/academorix/console/src/worker/dev-tools-proxy.ts). There "Sign in now" asks for a one-time
   * console hand-off and redeems it at `baseURL` (`POST /auth/console-handoff/redeem`), so the
   * session cookie is set by the API's own host. Absent = `baseURL`, signed in directly.
   */
  devToolsBaseURL?: string;
  /**
   * Maintenance gate (spec 042, Requirement 1.3): while this returns a message (or "" for the
   * default one), every method except the `config` service's rejects with `MaintenanceError`
   * without making a request. The app wires it to its Bootstrap Config's platform status.
   */
  blocked?: () => string | null;
  /**
   * Step-up (the Ops app): when a request is refused for want of a fresh second factor
   * (`operator_step_up_required`) or because the operator session is locked, `confirm` asks the
   * person to prove one, and the same request is sent again with the same Idempotency-Key
   * (http/step-up.ts). Absent = the refusal reaches the caller as it came.
   */
  stepUp?: StepUpOptions;
}

/**
 * What an instance does per method: `http` (an endpoint), `session` (local session plumbing),
 * `off` (mapped, but its service is switched off — rejects with `NotAvailableError`). Methods
 * with no endpoint at all are absent and reject the same way.
 */
export type MethodBacking = "http" | "session" | "off";

export type HttpAcademorixClient = AcademorixClient & {
  readonly backing: Readonly<Record<string, MethodBacking>>;
};

/** The remote-config service: always on, and the one service maintenance never blocks. */
const CONFIG_SERVICE = "config";

/** Contract methods every instance handles itself, whatever the map says (generated list). */
const isSessionMethod = (name: string) => SESSION_METHODS.some((m) => m === name);

/** Property reads a Proxy must pass through (promise / serializer probes), never as methods. */
const PROBES = new Set(["then", "toJSON", "constructor", "asymmetricMatch", "nodeType"]);

const PERSONAS = ["coach", "family", "athlete", "staff"] as const satisfies readonly Persona[];
const ROLES = [
  "owner",
  "admin",
  "branch_manager",
  "head_coach",
  "coach",
  "parent_guardian",
  "athlete",
  "front_desk",
  "finance",
  "medical",
  "viewer",
] as const satisfies readonly Role[];
const asPersona = (x: string): Persona | undefined => PERSONAS.find((p) => p === x);
const asRole = (x: string | null): Role | undefined => ROLES.find((r) => r === x);

/**
 * The contract code of a refused hand-off redeem: expired or used (403) means "try again"; a
 * browser signed in as someone else (409) must sign out first.
 */
function handoffRefusal(status: number): ApiErrorCode {
  if (status === 403) return "aborted";
  if (status === 409) return "failed_precondition";
  return seedSignInRefusal(status);
}

/** The contract code of a refused seed sign-in, from the Better Auth route's status. */
function seedSignInRefusal(status: number): ApiErrorCode {
  if (status === 403) return "permission_denied";
  if (status === 404) return "not_found";
  if (status === 401) return "unauthenticated";
  if (status === 429) return "resource_exhausted";
  if (status === 400 || status === 422) return "invalid_argument";
  return "unavailable";
}

export function createHttpClient(opts: HttpClientOptions): HttpAcademorixClient {
  const routes = opts.routes ?? HTTP_ROUTES;
  const services = opts.services ?? DEFAULT_HTTP_SERVICES;
  const enabled = (service: string) => services === "all" || services.includes(service);
  const baseFetch: UrlFetch = (url, init) => (opts.fetch ?? fetch)(url, init);
  const auth = opts.auth;
  let staticToken: string | null = null;

  const bearerToken = async (): Promise<string | null> =>
    auth.kind === "bearer" ? (staticToken ?? (await auth.token())) : null;

  /**
   * ACA-2769: a request refused with `session_rotation_due` (a role changed since this session's
   * token was issued): swap the token (`POST /identity/me/session/rotate`, the one endpoint such a
   * session may call; a cookie session gets a new cookie, a bearer app the `set-auth-token` header),
   * then send the request once more with the new credential. Nothing ran the first time.
   */
  const rotateAndRetry: UrlFetch = async (input, init) => {
    const res = await baseFetch(input, init);
    if ((await refusalCode(res)) !== SESSION_ROTATION_DUE_CODE) return res;
    const sent = new Headers(init?.headers);
    const rotate = await baseFetch(
      `${opts.baseURL.replace(/\/$/, "")}/identity/me/session/rotate`,
      {
        method: "POST",
        credentials: init?.credentials,
        headers: {
          "content-type": "application/json",
          ...(sent.get("authorization") ? { authorization: sent.get("authorization") ?? "" } : {}),
        },
        body: "{}",
      },
    ).catch(() => null);
    if (!rotate?.ok) return res;
    await res.body?.cancel().catch(() => undefined);
    const token = await rotatedTokenIn(rotate);
    if (auth.kind === "bearer" && token) {
      await auth.onToken?.(token);
      sent.set("authorization", `Bearer ${(await auth.token()) ?? token}`);
    }
    return baseFetch(input, { ...init, headers: Object.fromEntries(sent) });
  };

  /** 401 → refresh once (bearer), then retry with the new token; captures rotated tokens. */
  const authFetch: UrlFetch = async (input, init) => {
    let res = await rotateAndRetry(input, init);
    if (auth.kind !== "bearer") return res;
    // Better Auth's own rotation (a header), or ACA-2769's: a step-up, an academy switch or a
    // rotation answers a bearer app with its session's new token in the body.
    const rotated =
      res.headers.get("set-auth-token") ??
      (isRotatingUrl(input) ? await rotatedTokenIn(res) : null);
    if (rotated) await auth.onToken?.(rotated);
    // A step-up stamped the session; the app's access JWT carries the proof only once it is minted
    // again (its `secondFactorAt` claim), so the cached one is dropped now.
    else if (res.ok && isStepUpUrl(input)) auth.invalidate?.();
    if (res.status === 401 && auth.refresh && !staticToken) {
      const fresh = await auth.refresh().catch(() => null);
      if (fresh) {
        const headers = new Headers(init?.headers);
        headers.set("authorization", `Bearer ${fresh}`);
        res = await baseFetch(input, { ...init, headers: Object.fromEntries(headers) });
      }
    }
    return res;
  };

  const retrying = stepUpFetch(retryingFetch(authFetch, opts.retry), opts.stepUp);
  /** The generated client calls `fetcher(url, init)`; any other input shape is normalised. */
  const fetcher: typeof fetch = (input, init) => {
    const hint = opts.tenantHint?.();
    // Added here, not as an auth param: it travels on every call, signed in or not.
    const sent = hint
      ? {
          ...init,
          headers: { ...Object.fromEntries(new Headers(init?.headers)), "x-tenant-hint": hint },
        }
      : init;
    return retrying(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
      sent,
    );
  };

  const encOptions: ClientOptions = {
    fetcher,
    requestInit: { credentials: auth.kind === "cookie" ? "include" : "omit" },
    auth: async () => {
      const token = await bearerToken();
      const scopePath = opts.scopePath?.() ?? undefined;
      return {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(scopePath ? { scopePath } : {}),
      };
    },
  };
  const apiBase = opts.baseURL.replace(/\/$/, "");
  const enc = lazyEncoreClient(apiBase, encOptions);

  let snapshot: TenancySnapshot | null = null;
  /** Route state held per person or academy (e.g. the settings sets), dropped on a reset. */
  const resets: (() => void)[] = [];
  const resetSession = () => {
    for (const forget of resets) forget();
  };
  const ctx: RouteContext = {
    enc,
    now: opts.now ?? Date.now,
    tenancyChanged(s) {
      const changed = snapshot?.tenant.id !== s.tenant.id;
      snapshot = s;
      if (!changed) return;
      if (auth.kind === "bearer") auth.invalidate?.();
      resetSession();
    },
    scopePath: () => opts.scopePath?.() ?? null,
    onSessionReset(forget) {
      resets.push(forget);
    },
  };

  // --- the method map ----------------------------------------------------------------------
  const out: Record<string, unknown> = {};
  const backing: Record<string, MethodBacking> = {};
  /** The switched-off service behind each `off` method, so its refusal can say why. */
  const offService: Record<string, string> = {};

  for (const name of Object.keys(routes)) {
    if (isSessionMethod(name)) continue;
    const route = routes[name as keyof AcademorixClient];
    if (!route) continue;
    // `me` is the session's own identity: always `GET /identity/me`, whatever is switched on.
    // `config` (remote config) is what an app reads first: always on as well.
    const alwaysOn = name === "me" || route.service === CONFIG_SERVICE;
    if (!enabled(route.service) && !alwaysOn) {
      backing[name] = "off";
      offService[name] = route.service;
      continue;
    }
    const impl = (route.impl as (c: RouteContext) => (...a: unknown[]) => Promise<unknown>)(ctx);
    const gated = route.service !== CONFIG_SERVICE;
    out[name] = async (...args: unknown[]) => {
      const block = gated ? (opts.blocked?.() ?? null) : null;
      if (block !== null) throw new MaintenanceError(block || null);
      try {
        return await impl(...args);
      } catch (e) {
        throw toApiError(e);
      }
    };
    backing[name] = "http";
  }

  // --- session plumbing ----------------------------------------------------------------------
  out["setToken"] = (t: string | null) => {
    staticToken = t;
    // Whoever the pinned (or unpinned) token names, a JWT minted for someone else must not follow.
    if (auth.kind === "bearer") auth.invalidate?.();
    resetSession();
  };
  out["signIn"] = async () => {
    // Signing in is Better Auth's (`@academorix/identity`): password, magic link, passkey.
    throw new NotAvailableError("Demo sign-in");
  };
  out["signOut"] = async () => {
    // The session itself is ended by `@academorix/identity`; this forgets the client's state —
    // including the cached JWT, which names the previous person (and their active tenant).
    snapshot = null;
    staticToken = null;
    if (auth.kind === "bearer") auth.invalidate?.();
    resetSession();
  };
  const devTools = !!(opts.localDevelopment || opts.devTools);
  // Dev tools through another origin (the staging console's Worker): its own generated client.
  const devBase = (opts.devToolsBaseURL ?? opts.baseURL).replace(/\/$/, "");
  const viaEdge = devBase !== apiBase;
  let devEnc: Client | null = null;
  const devClient = () => (viaEdge ? (devEnc ??= lazyEncoreClient(devBase, encOptions)) : enc);
  out["demoAccounts"] = async (): Promise<readonly DemoAccount[]> => {
    if (!devTools) return [];
    try {
      const { accounts } = await devClient().identity.demoAccounts();
      return accounts.map((a): DemoAccount => {
        const consoleRole = asRole(a.consoleRole);
        return {
          email: a.email,
          name: a.name,
          description: a.description,
          personas: a.personas.flatMap((p) => asPersona(p) ?? []),
          ...(consoleRole ? { consoleRole } : {}),
        };
      });
    } catch (e) {
      const err = toApiError(e);
      // Not a test environment, or no valid Access token (the endpoint answers 404): no list.
      if (err instanceof ApiError && err.code === "not_found") return [];
      throw err;
    }
  };
  out["devSeedSignIn"] = async (input: { email: string }): Promise<void> => {
    if (!devTools) throw new NotAvailableError("devSeedSignIn");
    let res: Response;
    try {
      // A Better Auth route (identity dev-seed-sign-in.ts): not in the generated Encore client.
      res = await baseFetch(`${devBase}/auth/dev/seed-sign-in`, {
        method: "POST",
        credentials: auth.kind === "cookie" ? "include" : "omit",
        headers: { "content-type": "application/json" },
        // Through another origin, a one-time hand-off instead of a cookie on that origin.
        body: JSON.stringify(
          viaEdge ? { email: input.email, handoff: true } : { email: input.email },
        ),
      });
    } catch (e) {
      throw toApiError(e);
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: unknown };
      throw new ApiError(
        seedSignInRefusal(res.status),
        typeof body.message === "string" && body.message
          ? body.message
          : `Seed sign-in refused (${res.status}).`,
      );
    }
    if (viaEdge) {
      const { handoff } = (await res.json().catch(() => ({}))) as { handoff?: unknown };
      if (typeof handoff !== "string" || !handoff)
        throw new ApiError("unavailable", "Seed sign-in did not hand over a session.");
      res = await redeemHandoff(handoff);
    }
    // A bearer client (the mobile app) keeps the session token the server minted.
    const minted = res.headers.get("set-auth-token");
    if (minted && auth.kind === "bearer") await auth.onToken?.(minted);
  };
  /** The hand-off redeemed at the API's own host: its answer sets the session cookie there. */
  const redeemHandoff = async (token: string): Promise<Response> => {
    let res: Response;
    try {
      res = await baseFetch(`${apiBase}/auth/console-handoff/redeem`, {
        method: "POST",
        credentials: auth.kind === "cookie" ? "include" : "omit",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
      });
    } catch (e) {
      throw toApiError(e);
    }
    if (res.ok) return res;
    const body = (await res.json().catch(() => ({}))) as { message?: unknown };
    throw new ApiError(
      handoffRefusal(res.status),
      typeof body.message === "string" && body.message
        ? body.message
        : `Seed sign-in hand-off refused (${res.status}).`,
    );
  };
  for (const n of SESSION_METHODS) backing[n] = "session";

  // Anything without an endpoint is a clear "not available", never demo data. A Proxy, because
  // the contract's method names aren't known at runtime beyond the map.
  const target: object = Object.assign(out, { backing });
  return new Proxy(target, {
    get(t, prop, receiver) {
      if (prop in t || typeof prop !== "string" || PROBES.has(prop))
        return Reflect.get(t, prop, receiver);
      return async () => {
        throw new NotAvailableError(prop, offService[prop]);
      };
    },
  }) as HttpAcademorixClient;
}
