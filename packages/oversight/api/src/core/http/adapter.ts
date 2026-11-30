/*
 * The HTTP adapter: every call of the contract, built from its `RouteSpec` (`routes.ts`), sent by
 * the transport (`transport.ts`). There is no hand-written body per method: the route table says
 * where each field of the input travels (the path, the query string, the JSON body, a header), what
 * a success looks like and which calls the server does not implement, and this one function reads
 * it. Add a call, add its route, and the adapter has it.
 *
 * Switching the product from the fixture to the server is `createHttpOversightApi` in
 * `apps/oversight/oversight/src/functions/backend.function.ts`; screens and hooks do not change (apps/academorix/docs/src/internal/specs/oversight-api.md
 * 7.9). The adapter never reads a cookie or a token: the session is a host-only `HttpOnly` cookie
 * the browser sends with `credentials: "include"`.
 */
import { OVERSIGHT_METHOD_DOMAINS, type CallOptions, type OversightApi } from "../../contracts/api";
import type { SignInRedirectInput } from "../../contracts/auth";
import { isPendingApproval } from "../approvals";
import { SESSION_DEFAULTS } from "../../contracts/auth";
import { ApiError, NotAvailableError, isApiError } from "../errors";
import { WIRE_RESPONSES } from "./identity-wire";
import {
  OVERSIGHT_ROUTES,
  pathFor,
  type OversightMethod,
  type RouteService,
  type RouteSpec,
} from "./routes";
import { buildSignInRedirect, type SignInRedirectOptions } from "./signin-redirect";
import {
  DEFAULT_UNAUTHENTICATED_BURST_MS,
  createTransport,
  type Transport,
  type TransportOptions,
  type TransportRequest,
} from "./transport";

export interface HttpOversightOptions extends Omit<TransportOptions, "baseUrl"> {
  /** The API's base: the path the page's host proxies to the API, or an absolute URL. Default `/api`. */
  baseUrl?: string;
  /**
   * Refuse an input field the route has no place for (it would be dropped silently otherwise). On
   * in tests and in development; a production build leaves it off, so a field the server does not
   * know yet never breaks a call.
   */
  strict?: boolean;
  /** Use this transport (and ignore the transport options above). For tests. */
  transport?: Transport;
  /**
   * A `fetch` per service (the route table's `service`): the routes of `oversight` go to one, those of
   * `identity` and `tenancy` (the sign-in session's services) to another. The paths are the same (the
   * page's host proxies `/api/*` to the one API); this is for a page that answers the first from the
   * package's mock server and the second from a live backend (`VITE_OVERSIGHT_MOCK_SERVICES`). A
   * service with no entry uses `fetch`; `tenancy` falls back to `identity`.
   */
  services?: Partial<Record<RouteService, typeof globalThis.fetch>>;
  /**
   * The routes of `identity` and `tenancy` answer in the platform's own shapes, not the contract's
   * (`identity-wire.ts`): read them into the contract. Default `false`: the package's mock server
   * answers in the contract's shapes. The app turns it on for a real backend.
   */
  platformIdentity?: boolean;
  /**
   * `getSession` asks `GET /identity/authority/me` first, so an ended or missing session is known from
   * the one service that owns it (the same 401 reasons), before the Oversight service is asked for the
   * composite. Default `false`.
   */
  principalFirst?: boolean;
  /** The sign-in host's origin and the random source of `buildSignInRedirect`. */
  signIn?: SignInRedirectOptions;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Calls whose `401` is their own answer (a probe of the session), not a sign that it ended. */
const SESSION_PROBES: ReadonlySet<OversightMethod> = new Set(["getSession", "getPortalSession"]);

/** What a call sends, before the transport adds the headers every call has. */
export type BuiltRequest = Omit<TransportRequest, "signal" | "timeoutMs">;

/**
 * The request of a call, from its route and its input. The path takes the `pathParams`, the query
 * the `query` fields (undefined skipped, arrays repeated: `encodeQuery`), the body the `body` fields
 * (or the whole input for a union), `idempotencyKey` becomes the header and `revision` the
 * `If-Match` of a route that has it (it stays in the body as well).
 */
export function buildRequest(
  method: OversightMethod,
  input: unknown,
  options: { strict?: boolean } = {},
): BuiltRequest {
  const route: RouteSpec = OVERSIGHT_ROUTES[method];
  const data: Record<string, unknown> = isObject(input) ? input : {};

  if (options.strict && route.body !== "whole") {
    const known = new Set<string>([
      ...route.pathParams,
      ...route.query,
      ...route.body,
      "idempotencyKey",
    ]);
    const stray = Object.keys(data).filter((k) => data[k] !== undefined && !known.has(k));
    if (stray.length)
      throw new TypeError(
        `oversight.${method}: no place in ${route.verb} ${route.path} for ${stray.join(", ")}`,
      );
  }

  const query: Record<string, unknown> = {};
  for (const name of route.query) if (data[name] !== undefined) query[name] = data[name];

  let body: unknown;
  if (route.verb !== "GET") {
    if (route.body === "whole") {
      const { idempotencyKey: _key, ...rest } = data;
      body = rest;
    } else if (route.body.length) {
      const picked: Record<string, unknown> = {};
      for (const name of route.body) if (data[name] !== undefined) picked[name] = data[name];
      body = picked;
    }
  }

  const key = data["idempotencyKey"];
  const revision = data["revision"];
  return {
    method: route.verb,
    path: pathFor(method, data),
    query,
    body,
    idempotencyKey: route.idempotent && typeof key === "string" ? key : undefined,
    ifMatch:
      route.headers.includes("If-Match") && typeof revision === "string" ? revision : undefined,
    ignoreUnauthenticated: route.session === "none" || SESSION_PROBES.has(method),
  };
}

/** The most `getExport` answers kept for `If-None-Match`. */
const EXPORT_ETAGS = 64;

/**
 * The HTTP adapter. `api.demo` is `null`: the demo extension exists on the fixture adapter only
 * (the Demo menu and the academy viewers hide themselves). A call the server does not implement
 * (`demoOnly`: `extendSession`, `runProvisioningSync`) rejects with `NotAvailableError` and sends nothing.
 * So does a call of the sign-in conversation (`providerSide`: `beginSignIn`, `completeSignIn`, the
 * passkey and second-factor steps, `beginStepUp`, the portal's hand-off): the identity provider owns
 * it on the sign-in host, the page only redirects, and `buildSignInRedirect` is the address to go
 * to (spec 7.8.2). The rejection is `NotAvailableError("provider-side")`; nothing is sent.
 *
 * `getExport` is polled, so the adapter keeps the last answer and its `ETag` per export and sends
 * `If-None-Match`; a `304` answers the kept job again, nothing is parsed twice.
 */
export function createHttpOversightApi(options: HttpOversightOptions = {}): OversightApi {
  const {
    baseUrl = "/api",
    strict = false,
    transport: given,
    signIn: signInOptions,
    services,
    platformIdentity = false,
    principalFirst = false,
    ...rest
  } = options;
  // One 401 handler for every service's transport, so a burst of 401s from two of them is still one.
  const burstMs = rest.unauthenticatedBurstMs ?? DEFAULT_UNAUTHENTICATED_BURST_MS;
  const clock = rest.now ?? Date.now;
  let lastUnauthenticatedAt = Number.NEGATIVE_INFINITY;
  const onUnauthenticated = rest.onUnauthenticated
    ? (reason: Parameters<NonNullable<typeof rest.onUnauthenticated>>[0], error: ApiError) => {
        const at = clock();
        const first = at - lastUnauthenticatedAt >= burstMs;
        lastUnauthenticatedAt = at;
        if (first) rest.onUnauthenticated?.(reason, error);
      }
    : undefined;
  const transportFor = (service: RouteService): Transport =>
    given ??
    createTransport({
      baseUrl,
      ...rest,
      ...(onUnauthenticated ? { onUnauthenticated, unauthenticatedBurstMs: 0 } : {}),
      fetch:
        services?.[service] ??
        (service === "tenancy" ? services?.identity : undefined) ??
        rest.fetch,
    });
  const transports: Partial<Record<RouteService, Transport>> = {};
  const transport = (service: RouteService): Transport =>
    (transports[service] ??= transportFor(service));
  const exportAnswers = new Map<string, { etag: string; job: unknown }>();
  // The wrong codes of a step-up since the last right one: the API counts (5 in 15 minutes) and does not say.
  const stepUpMisses: number[] = [];
  const invokers: Record<
    string,
    (i?: unknown, c?: CallOptions, probe?: boolean) => Promise<unknown>
  > = {};

  const out: Record<string, unknown> = {
    demo: null,
    buildSignInRedirect: (input: SignInRedirectInput) => buildSignInRedirect(input, signInOptions),
  };
  for (const method of Object.keys(OVERSIGHT_METHOD_DOMAINS) as OversightMethod[]) {
    const route = OVERSIGHT_ROUTES[method];
    const mapBody =
      platformIdentity && route.service !== "oversight" ? WIRE_RESPONSES[method] : undefined;
    const invoke = async (input?: unknown, call?: CallOptions, probe = false): Promise<unknown> => {
      if (route.demoOnly) throw new NotAvailableError(`oversight.${method}`);
      if (route.providerSide) throw new NotAvailableError("provider-side");
      // The probe's 401 is its own answer: the burst handler is for the call that follows.
      const built: BuiltRequest = {
        ...buildRequest(method, input, { strict }),
        ...(probe ? { ignoreUnauthenticated: true } : {}),
        // The platform's step-up endpoint requires the header (400 without it), the contract's call has no key:
        // a fresh one per attempt, never a replay of a wrong code.
        ...(platformIdentity && method === "completeStepUp"
          ? { idempotencyKey: globalThis.crypto.randomUUID() }
          : {}),
      };

      let exportId: string | undefined;
      if (method === "getExport" && isObject(input) && typeof input["exportId"] === "string") {
        exportId = input["exportId"];
        const kept = exportAnswers.get(exportId);
        if (kept) built.ifNoneMatch = kept.etag;
      }

      const res = await transport(route.service).send({ ...built, signal: call?.signal });
      // What a session held (the polled jobs it was answered) goes with it.
      if (method === "signOut" || method === "signOutEverywhere" || method === "signOutPortal")
        exportAnswers.clear();

      if (res.status === 304) {
        const kept = exportId ? exportAnswers.get(exportId) : undefined;
        if (!kept)
          throw new ApiError(
            "unavailable",
            "The server answered 304 with nothing to reuse.",
            [],
            "bad_response",
            res.requestId,
          );
        return kept.job;
      }
      if (res.status === 204) return undefined;
      if (res.status === 202 && route.governed && !isPendingApproval(res.body))
        throw new ApiError(
          "unavailable",
          "The server held a write without saying which approval holds it.",
          [],
          "bad_response",
          res.requestId,
        );

      if (exportId) {
        const body = isObject(res.body) ? res.body : undefined;
        const etag =
          res.headers.get("ETag") ??
          (typeof body?.["etag"] === "string" ? body["etag"] : undefined);
        if (etag) {
          exportAnswers.delete(exportId);
          exportAnswers.set(exportId, { etag, job: res.body });
          if (exportAnswers.size > EXPORT_ETAGS)
            exportAnswers.delete(exportAnswers.keys().next().value!);
        }
      }
      return mapBody ? mapBody(res.body) : res.body;
    };
    invokers[method] = invoke;
    out[method] =
      method === "getSession" && principalFirst
        ? async (input?: unknown, call?: CallOptions) => {
            // Ended, revoked or never signed in: the identity service says so (and why) in one call.
            await invokers["getAuthorityPrincipal"]!(undefined, call, true);
            return invoke(input, call);
          }
        : method === "completeStepUp" && platformIdentity
          ? async (input?: unknown, call?: CallOptions) => {
              try {
                const done = await invoke(input, call);
                stepUpMisses.length = 0;
                return done;
              } catch (e) {
                // The platform answers a wrong code as an error and a lock as a 429; the contract's
                // result has them as outcomes, so a sheet shows words, not a failure.
                if (isApiError(e, "resource_exhausted")) {
                  const until = new Date(
                    clock() + (e.retryAfterSeconds ?? 900) * 1000,
                  ).toISOString();
                  return { outcome: "locked", until, reason: "too_many_attempts" };
                }
                if (isApiError(e, "permission_denied") && e.reason === "wrong_code") {
                  const now = clock();
                  stepUpMisses.push(now);
                  while (stepUpMisses.length && now - stepUpMisses[0]! > 15 * 60_000)
                    stepUpMisses.shift();
                  return {
                    outcome: "wrong_code",
                    attemptsLeft: Math.max(0, SESSION_DEFAULTS.codeAttempts - stepUpMisses.length),
                  };
                }
                throw e;
              }
            }
          : (input?: unknown, call?: CallOptions) => invoke(input, call);
  }
  return out as unknown as OversightApi;
}
