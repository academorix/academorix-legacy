/*
 * The HTTP face of the fixture: a pure request handler that answers what `services/oversight`
 * must answer, and a `fetch` that calls it. It is driven by the route table (`routes.ts`) and the
 * generated JSON Schemas (to read a query string back into a typed input), calls the fixture
 * runtime for the answer, and applies the wire protocol of apps/academorix/docs/src/internal/specs/oversight-api.md section 7:
 * the platform's error body (`errorToWire`, the inverse of `apiErrorFromWire`), `Idempotency-Key` (and
 * `Idempotency-Replayed`), `If-Match` as the revision, `Retry-After`, `202` for a held write,
 * the CSRF header and the session cookies.
 *
 * Wave 2's HTTP adapter is tested against it, and the handlers of `services/oversight` mirror it.
 * It holds no secret and contacts nothing; it is not part of the `./http` entry the app bundles.
 */
import type { OversightApi } from "../../contracts/api";
import { isPendingApproval } from "../approvals";
import { ApiError, CancelledError, errorToWire, isApiError } from "../errors";
import { createFixtureOversightApi, type FixtureOptions } from "../fixture/index";
import schemasJson from "./schemas.generated.json";
import {
  OFFICIAL_COOKIE,
  PORTAL_COOKIE,
  matchRoute,
  type OversightMethod,
  type RouteSpec,
} from "./routes";

export type MockQuery = Record<string, string | readonly string[] | undefined>;

export interface MockRequest {
  verb: string;
  /** A pathname; a query string in it is ignored (pass `query`). */
  path: string;
  query?: MockQuery;
  /** Names are case-insensitive. */
  headers?: Record<string, string | undefined>;
  /** The parsed JSON body. */
  body?: unknown;
  /** Cancels the call (the fixture rejects with `CancelledError`; no answer is made). */
  signal?: AbortSignal;
}

export interface MockResponse {
  status: number;
  /** `Content-Type`, `X-Request-Id`, `Retry-After`, `Idempotency-Replayed` and `Set-Cookie` when they apply. */
  headers: Record<string, string>;
  /** The parsed JSON body; `undefined` for a 204. */
  body: unknown;
}

export interface MockServerOptions {
  /** A ready adapter to answer from. Default: a fixture adapter with no latency. */
  api?: OversightApi;
  /** Options of the default fixture adapter (`latencyMs` is 0 unless given). */
  fixture?: FixtureOptions;
}

export interface MockServer {
  /** The adapter that answers: call it directly to compare with the HTTP answer, or `api.demo` to sign in. */
  readonly api: OversightApi;
  handleRequest(request: MockRequest): Promise<MockResponse>;
  /**
   * Opens a session at the HTTP layer and answers the `Cookie` header that carries it. A sign-in
   * made through `api.demo` has no HTTP step, so a test calls this after it; a sign-in made through
   * `startSignIn`, `completeSignIn`... sets the cookie itself (`Set-Cookie`).
   */
  issueSession(kind: "official" | "portal"): string;
  /** Makes the next `times` calls of a method fail with an error (a way to reach 429, 503 ...). */
  inject(method: OversightMethod, error: ApiError, times?: number): void;
}

/* ------------------------------------------------------------------ schemas */

type Schema = { [key: string]: unknown };
const SCHEMAS = schemasJson as unknown as {
  methods: Record<string, { input: Schema | null; inputOptional: boolean }>;
  $defs: Record<string, Schema>;
};

function deref(schema: Schema | undefined, depth = 0): Schema | undefined {
  if (!schema || depth > 8) return schema;
  const r = schema["$ref"];
  if (typeof r === "string") return deref(SCHEMAS.$defs[r.replace("#/$defs/", "")], depth + 1);
  return schema;
}

/** The schema of one field of a call's input. */
function fieldSchema(method: string, field: string): Schema | undefined {
  const input = deref(SCHEMAS.methods[method]?.input ?? undefined);
  const find = (s: Schema | undefined): Schema | undefined => {
    const d = deref(s);
    if (!d) return undefined;
    const props = d["properties"] as Record<string, Schema> | undefined;
    if (props && field in props) return props[field];
    for (const m of (d["anyOf"] as Schema[] | undefined) ?? []) {
      const hit = find(m);
      if (hit) return hit;
    }
    return undefined;
  };
  return find(input);
}

interface Kinds {
  types: Set<string>;
  items?: Schema;
}

function kindsOf(schema: Schema | undefined, depth = 0): Kinds {
  const out: Kinds = { types: new Set() };
  const d = deref(schema);
  if (!d || depth > 6) return out;
  const t = d["type"];
  for (const x of Array.isArray(t) ? t : t ? [t] : []) out.types.add(String(x));
  if ("const" in d) out.types.add(typeof d["const"]);
  if (d["type"] === "array") out.items = d["items"] as Schema | undefined;
  for (const m of (d["anyOf"] as Schema[] | undefined) ?? []) {
    const k = kindsOf(m, depth + 1);
    for (const x of k.types) out.types.add(x);
    out.items ??= k.items;
  }
  return out;
}

/** A query value (always text) read back into the type the input declares. */
function coerce(raw: string | readonly string[], schema: Schema | undefined): unknown {
  const kinds = kindsOf(schema);
  if (kinds.types.has("array")) {
    const list = Array.isArray(raw) ? raw : [raw as string];
    return list.map((v) => coerce(v, kinds.items));
  }
  const v = Array.isArray(raw) ? (raw[0] as string) : (raw as string);
  if (kinds.types.has("string")) return v;
  if (kinds.types.has("boolean") && (v === "true" || v === "false")) return v === "true";
  if (
    (kinds.types.has("number") || kinds.types.has("integer")) &&
    v.trim() !== "" &&
    !Number.isNaN(Number(v))
  )
    return Number(v);
  if (kinds.types.has("object") || kinds.types.has("array")) {
    try {
      return JSON.parse(v);
    } catch {
      return v;
    }
  }
  return v;
}

/* ------------------------------------------------------------------ the handler */

const lower = (h: Record<string, string | undefined> | undefined) => {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(h ?? {})) if (v !== undefined) out[k.toLowerCase()] = v;
  return out;
};

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

const COOKIE_ATTRIBUTES = "Path=/; Secure; HttpOnly; SameSite=Lax";
const SIGN_IN_METHODS = new Set([
  "startSignIn",
  "completeSignIn",
  "finishPasskeyAuthentication",
  "submitSecondFactor",
  "acceptInvitation",
  "completePortalSignIn",
]);
const SIGN_OUT_METHODS = new Set(["signOut", "signOutEverywhere", "signOutPortal"]);

const failure = (error: ApiError, requestId: string): MockResponse => {
  const wire = errorToWire(error, { requestId });
  return {
    status: wire.status,
    headers: { "Content-Type": "application/json", ...wire.headers },
    body: wire.body,
  };
};

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export function createMockServer(options: MockServerOptions = {}): MockServer {
  const api = options.api ?? createFixtureOversightApi({ latencyMs: 0, ...options.fixture });
  const sessions = new Map<string, "official" | "portal">();
  const injected = new Map<string, { error: ApiError; times: number }>();
  /** `(session, method, key)` -> a fingerprint of the first body, to tell a replay from a reuse. */
  const seenKeys = new Map<string, string>();
  let counter = 0;
  const next = (prefix: string) => `${prefix}_${(counter += 1).toString(36)}`;

  const sessionKind = (cookies: Record<string, string>): "official" | "portal" | null => {
    const official = cookies[OFFICIAL_COOKIE];
    if (official && sessions.get(official) === "official") return "official";
    const portal = cookies[PORTAL_COOKIE];
    if (portal && sessions.get(portal) === "portal") return "portal";
    return null;
  };

  function sessionAllows(route: RouteSpec, cookies: Record<string, string>): boolean {
    if (route.session === "none") return true;
    const official = sessions.get(cookies[OFFICIAL_COOKIE] ?? "") === "official";
    const portal = sessions.get(cookies[PORTAL_COOKIE] ?? "") === "portal";
    if (route.session === "official") return official;
    if (route.session === "portal") return portal;
    return official || portal;
  }

  async function handleRequest(request: MockRequest): Promise<MockResponse> {
    const headers = lower(request.headers);
    const requestId = headers["x-request-id"] || next("req_mock");
    const fail = (e: ApiError) => failure(e, requestId);

    const match = matchRoute(request.verb, request.path);
    if (!match) return fail(new ApiError("not_found", "Not found.", [], "no_route"));
    const { method, route, params } = match;

    if (route.verb !== "GET" && headers["x-oversight-request"] !== "1")
      return fail(
        new ApiError("permission_denied", "The X-Oversight-Request header is missing.", [], "csrf"),
      );

    const cookies = parseCookies(headers["cookie"]);
    if (!sessionAllows(route, cookies))
      return fail(new ApiError("unauthenticated", "Sign in to continue."));

    const hasIfMatch = route.headers.includes("If-Match") && headers["if-match"] !== undefined;

    // The input, assembled from the places the route says its fields travel in.
    const problems: { field: string; message: string }[] = [];
    let input: Record<string, unknown> = {};
    for (const p of route.pathParams) input[p] = params[p];
    const query = request.query ?? {};
    for (const [name, raw] of Object.entries(query)) {
      if (raw === undefined) continue;
      if (!route.query.includes(name)) {
        problems.push({ field: name, message: "Unknown query parameter." });
        continue;
      }
      input[name] = coerce(raw, fieldSchema(method, name));
    }
    if (route.body === "whole") {
      if (request.body !== undefined) {
        if (isObject(request.body)) input = { ...input, ...request.body };
        else problems.push({ field: "body", message: "Send a JSON object." });
      }
    } else if (request.body !== undefined && request.body !== null) {
      if (!isObject(request.body)) problems.push({ field: "body", message: "Send a JSON object." });
      else
        for (const [name, value] of Object.entries(request.body)) {
          if (!route.body.includes(name)) problems.push({ field: name, message: "Unknown field." });
          else input[name] = value;
        }
    }
    if (hasIfMatch && input["revision"] === undefined) input["revision"] = headers["if-match"];
    if (route.idempotent) {
      const key = headers["idempotency-key"];
      if (!key)
        problems.push({ field: "Idempotency-Key", message: "Send an Idempotency-Key header." });
      else input["idempotencyKey"] = key;
    }
    if (problems.length) {
      const refused = new ApiError("invalid_argument", "The request is not valid.", problems);
      // A missing Idempotency-Key is the platform's own refusal, with its own stable code.
      if (problems.some((p) => p.field === "Idempotency-Key") && problems.length === 1)
        refused.errorCode = "idempotency_key_required";
      return fail(refused);
    }

    // Idempotency-Key reuse with another body (spec 7.4).
    let replayed = false;
    if (route.idempotent) {
      const who = cookies[OFFICIAL_COOKIE] ?? cookies[PORTAL_COOKIE] ?? "";
      const mapKey = `${who}|${method}|${String(input["idempotencyKey"])}`;
      const { idempotencyKey: _k, ...rest } = input;
      const fingerprint = JSON.stringify(rest);
      const first = seenKeys.get(mapKey);
      if (first !== undefined && first !== fingerprint)
        return fail(
          new ApiError(
            "failed_precondition",
            "This Idempotency-Key was used for a different request.",
            [],
            "idempotency_key_reused",
          ),
        );
      replayed = first !== undefined;
      seenKeys.set(mapKey, fingerprint);
    }

    // A failure a test asked for.
    const planned = injected.get(method);
    if (planned) {
      planned.times -= 1;
      if (planned.times <= 0) injected.delete(method);
      return fail(planned.error);
    }

    const call = (api as unknown as Record<string, (i?: unknown, o?: unknown) => Promise<unknown>>)[
      method
    ]!;
    const info = SCHEMAS.methods[method]!;
    const arg =
      info.input === null || (info.inputOptional && Object.keys(input).length === 0)
        ? undefined
        : input;
    let result: unknown;
    try {
      result = await call.call(api, arg, request.signal ? { signal: request.signal } : undefined);
    } catch (error) {
      if (error instanceof CancelledError) throw error;
      if (isApiError(error)) {
        const out = fail(error);
        if (error.code === "unauthenticated" && sessionKind(cookies)) {
          const name = cookies[OFFICIAL_COOKIE] ? OFFICIAL_COOKIE : PORTAL_COOKIE;
          sessions.delete(cookies[name] ?? "");
          out.headers["Set-Cookie"] = `${name}=; Max-Age=0; ${COOKIE_ATTRIBUTES}`;
        }
        return out;
      }
      return fail(
        new ApiError("unavailable", error instanceof Error ? error.message : "The server failed."),
      );
    }

    const out: MockResponse = {
      status: isPendingApproval(result) ? 202 : route.success,
      headers: { "X-Request-Id": requestId },
      body: undefined,
    };
    if (out.status !== 204 && result !== undefined) {
      out.headers["Content-Type"] = "application/json";
      out.body = JSON.parse(JSON.stringify(result));
    } else if (out.status !== 204) {
      out.status = 204;
    }
    if (replayed) out.headers["Idempotency-Replayed"] = "true";

    // A polled job carries its `etag`: the answer is `304` while the caller already holds it (spec 8.2).
    if (method === "getExport" && isObject(out.body) && typeof out.body["etag"] === "string") {
      out.headers["ETag"] = out.body["etag"];
      if (headers["if-none-match"] === out.body["etag"]) {
        out.status = 304;
        out.body = undefined;
        delete out.headers["Content-Type"];
      }
    }

    // Sessions: a sign-in sets the cookie, a sign-out clears it.
    const signedIn =
      method === "startSignIn" ||
      (isObject(result) && result["step"] === "signed_in" && SIGN_IN_METHODS.has(method));
    if (signedIn) {
      const kind = method === "completePortalSignIn" ? "portal" : "official";
      const name = kind === "portal" ? PORTAL_COOKIE : OFFICIAL_COOKIE;
      const id = next("ses_mock");
      sessions.set(id, kind);
      out.headers["Set-Cookie"] = `${name}=${id}; ${COOKIE_ATTRIBUTES}`;
    } else if (SIGN_OUT_METHODS.has(method)) {
      const name = method === "signOutPortal" ? PORTAL_COOKIE : OFFICIAL_COOKIE;
      sessions.delete(cookies[name] ?? "");
      out.headers["Set-Cookie"] = `${name}=; Max-Age=0; ${COOKIE_ATTRIBUTES}`;
    }
    return out;
  }

  return {
    api,
    handleRequest,
    issueSession(kind) {
      const id = next("ses_mock");
      sessions.set(id, kind);
      return `${kind === "portal" ? PORTAL_COOKIE : OFFICIAL_COOKIE}=${id}`;
    },
    inject(method, error, times = 1) {
      injected.set(method, { error, times });
    },
  };
}

/* ------------------------------------------------------------------ fetch */

export interface MockFetchOptions extends MockServerOptions {
  /** Answer from this server instead of making one. */
  server?: MockServer;
  /** Keep a cookie jar like a browser does (default true): `Set-Cookie` is stored and sent back. */
  cookies?: boolean;
  /** Where relative URLs resolve to. */
  origin?: string;
  /**
   * The prefix the page's host puts before the API's paths (`/api`): a request path that starts
   * with it has it removed before the route is matched, as the Worker that proxies `/api` does.
   */
  basePath?: string;
}

export type MockFetch = ((
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>) & {
  readonly server: MockServer;
  /** The cookie jar: name to value. */
  readonly cookies: Map<string, string>;
};

/** A `fetch` that answers from the mock server, for the HTTP adapter's tests and for a browser journey. */
export function createMockFetch(options: MockFetchOptions = {}): MockFetch {
  const server = options.server ?? createMockServer(options);
  const jar = new Map<string, string>();
  const origin = options.origin ?? "http://oversight.mock";
  const useJar = options.cookies !== false;
  const basePath = (options.basePath ?? "").replace(/\/+$/, "");

  const impl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const isRequest = typeof input === "object" && "url" in input && !(input instanceof URL);
    const url = new URL(isRequest ? input.url : String(input), origin);
    const verb = (init?.method ?? (isRequest ? input.method : "GET")).toUpperCase();
    const requestHeaders = new Headers(init?.headers ?? (isRequest ? input.headers : undefined));
    const signal = init?.signal ?? (isRequest ? input.signal : undefined) ?? undefined;
    if (signal?.aborted) throw new DOMException("The call was aborted.", "AbortError");

    const query: Record<string, string[]> = {};
    for (const [k, v] of url.searchParams) (query[k] ??= []).push(v);

    let text: string | undefined;
    if (typeof init?.body === "string") text = init.body;
    else if (isRequest && verb !== "GET") text = await input.text();
    let body: unknown;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }

    const headers: Record<string, string> = {};
    requestHeaders.forEach((v, k) => (headers[k] = v));
    if (useJar && jar.size && !headers["cookie"])
      headers["cookie"] = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");

    const res = await server.handleRequest({
      verb,
      path:
        basePath && (url.pathname === basePath || url.pathname.startsWith(`${basePath}/`))
          ? url.pathname.slice(basePath.length) || "/"
          : url.pathname,
      query: Object.fromEntries(
        Object.entries(query).map(([k, v]) => [k, v.length === 1 ? v[0]! : v]),
      ),
      headers,
      body,
      signal,
    });
    if (signal?.aborted) throw new DOMException("The call was aborted.", "AbortError");

    const setCookie = res.headers["Set-Cookie"];
    if (useJar && setCookie) {
      const [pair = ""] = setCookie.split(";");
      const i = pair.indexOf("=");
      const name = pair.slice(0, i);
      const value = pair.slice(i + 1);
      if (!value || /Max-Age=0/i.test(setCookie)) jar.delete(name);
      else jar.set(name, value);
    }
    return new Response(
      res.status === 204 || res.status === 304 || res.body === undefined
        ? null
        : JSON.stringify(res.body),
      {
        status: res.status,
        headers: res.headers,
      },
    );
  };
  return Object.assign(impl, { server, cookies: jar });
}
