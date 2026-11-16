/*
 * The HTTP adapter: every call of the contract, built from its `RouteSpec` (`routes.ts`), sent by
 * the transport (`transport.ts`). There is no hand-written body per method: the route table says
 * where each field of the input travels (the path, the query string, the JSON body, a header), what
 * a success looks like and which calls the server does not implement, and this one function reads
 * it. Add a call, add its route, and the adapter has it.
 *
 * Switching the product from the fixture to the server is `createHttpOversightApi` in
 * `apps/oversight/src/lib/backend.ts`; screens and hooks do not change (docs/specs/oversight-api.md
 * 7.9). The adapter never reads a cookie or a token: the session is a host-only `HttpOnly` cookie
 * the browser sends with `credentials: "include"`.
 */
import { OVERSIGHT_METHOD_DOMAINS, type CallOptions, type OversightApi } from "../contracts/api";
import type { SignInRedirectInput } from "../contracts/auth";
import { isPendingApproval } from "../core/approvals";
import { ApiError, NotAvailableError } from "../core/errors";
import { OVERSIGHT_ROUTES, pathFor, type OversightMethod, type RouteSpec } from "./routes";
import { buildSignInRedirect, type SignInRedirectOptions } from "./signin-redirect";
import {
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
 * (`demoOnly`: `setInspectorDeviceOffline`) rejects with `NotAvailableError` and sends nothing.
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
    ...rest
  } = options;
  const transport = given ?? createTransport({ baseUrl, ...rest });
  const exportAnswers = new Map<string, { etag: string; job: unknown }>();

  const out: Record<string, unknown> = {
    demo: null,
    buildSignInRedirect: (input: SignInRedirectInput) => buildSignInRedirect(input, signInOptions),
  };
  for (const method of Object.keys(OVERSIGHT_METHOD_DOMAINS) as OversightMethod[]) {
    const route = OVERSIGHT_ROUTES[method];
    out[method] = async (input?: unknown, call?: CallOptions): Promise<unknown> => {
      if (route.demoOnly) throw new NotAvailableError(`oversight.${method}`);
      if (route.providerSide) throw new NotAvailableError("provider-side");
      const built = buildRequest(method, input, { strict });

      let exportId: string | undefined;
      if (method === "getExport" && isObject(input) && typeof input["exportId"] === "string") {
        exportId = input["exportId"];
        const kept = exportAnswers.get(exportId);
        if (kept) built.ifNoneMatch = kept.etag;
      }

      const res = await transport.send({ ...built, signal: call?.signal });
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
      return res.body;
    };
  }
  return out as unknown as OversightApi;
}
