/**
 * The store's request route, pure parts (ACA-2607; board AppsStoreRequest; apps/academorix/docs/src/internal/standards/ui.md "Request
 * an app"). The dialog posts to `/api/apps-store/request`; the route checks the request with the shared
 * rule (`checkAppRequest`, @academorix/domain) and hands it to the support service:
 *
 *   signed in    `POST /support/app-requests` with the visitor's session cookie only (no other cookie),
 *                so the server takes the user and the academy from the session (AuthData). The body says
 *                only whether to attach the session's academy (`withAcademy`); it never names one.
 *                It carries our Worker's proof and the visitor's address too (`edgeForwardHeaders`), so
 *                the backend's per-network limit counts the visitor, not the Worker's one egress address.
 *   signed out  `POST /public/support/app-requests` with no cookie at all, and the visitor's address
 *                for the backend's per-network limit (forwarded only with our Worker's proof).
 *
 * The session's academy name for the dialog's academy row comes from `GET /identity/me` the same way
 * (`sessionContextOf`): a name to show, never an id the request carries. Nothing here is stored, and
 * nothing a visitor typed reaches analytics or a log.
 */
import {
  APP_REQUEST_SOURCES,
  checkAppRequest,
  type AppRequest,
  type AppRequestProblem,
  type AppRequestSource,
} from "@academorix/domain";

/** The route the dialog posts to (and reads the session's academy from). */
export const STORE_REQUEST_ROUTE = "/api/apps-store/request";

/** The address every "Request an app" link carries: the dialog opens on it. */
export const STORE_REQUEST_HREF = "#request";

/**
 * The event any part of a store page sends to open the dialog, its detail a `StoreRequestOpening`
 * (the empty search with the typed name, an app page's "Ask for it" with the app's name).
 */
export const STORE_REQUEST_EVENT = "as:request";

/**
 * How the dialog opens: the tool to fill in "Which tool?" and where the request says it came from.
 * Only the empty search is `search` (the support team's mail reads "an empty search in the Apps
 * store"); an app page's "Ask for it" fills the tool with the app's name but is the store's own way
 * in, `store`, so an Ask for a paid app is never filed as a search that found nothing (ACA-2605, r4).
 */
export interface StoreRequestOpening {
  tool: string;
  source: AppRequestSource;
}

const isRequestSource = (v: unknown): v is AppRequestSource =>
  APP_REQUEST_SOURCES.some((s) => s === v);

/**
 * The opening an event carries: `source` when given, else the empty search's `search` when a tool is
 * typed and `store` when nothing is (a `#request` link, the header, the footer, the slab).
 */
export function storeRequestOpening(tool?: string, source?: AppRequestSource): StoreRequestOpening {
  const typed = tool ?? "";
  return { tool: typed, source: source ?? (typed ? "search" : "store") };
}

/**
 * A request event's detail read back (any shape, never trusted): a tool that is not a string is "",
 * a source that is not one of the request's sources falls back as `storeRequestOpening` decides.
 */
export function storeRequestOpeningOf(detail: unknown): StoreRequestOpening {
  if (typeof detail !== "object" || detail === null) return storeRequestOpening();
  const tool = "tool" in detail && typeof detail.tool === "string" ? detail.tool : "";
  const source = "source" in detail && isRequestSource(detail.source) ? detail.source : undefined;
  return storeRequestOpening(tool, source);
}

/** The support service's two doors. */
export const MEMBER_PATH = "/support/app-requests";
export const PUBLIC_PATH = "/public/support/app-requests";

/** The edge proof header our Workers add (services/platform/service-kit/rate-limit.ts `EDGE_PROOF_HEADER`). */
export const EDGE_PROOF_HEADER = "X-Academorix-Edge-Proof";

const KEY = /^[A-Za-z0-9_.:-]{8,128}$/;

/** The session cookies Better Auth sets (with or without the `__Secure-` prefix); nothing else is sent. */
const SESSION_COOKIE = /^(?:__Secure-)?better-auth\.session_(?:token|data)$/;

/** What the dialog sends, checked. */
export type ParsedStoreRequest =
  | { kind: "request"; request: AppRequest; withAcademy: boolean; idempotencyKey: string }
  /** A filled honeypot: answered as sent, never forwarded. */
  | { kind: "trap" }
  | { kind: "invalid"; problems: AppRequestProblem[] };

/** Read the dialog's JSON (any shape): the five fields, whether to attach the academy, the key. */
export function parseStoreRequest(body: unknown): ParsedStoreRequest {
  const input = new Map<string, unknown>(
    typeof body === "object" && body !== null ? Object.entries(body) : [],
  );
  const field = (name: string): unknown => input.get(name);
  const trap = field("website");
  if (typeof trap === "string" && trap.trim() !== "") return { kind: "trap" };
  const check = checkAppRequest({
    tool: field("tool"),
    purpose: field("purpose"),
    email: field("email"),
    source: field("source"),
    locale: field("locale"),
  });
  if (!check.ok) return { kind: "invalid", problems: check.problems };
  const key = field("idempotencyKey");
  return {
    kind: "request",
    request: check.request,
    // Only an explicit false leaves the academy off; anything else keeps the session's.
    withAcademy: field("withAcademy") !== false,
    idempotencyKey: typeof key === "string" && KEY.test(key) ? key : crypto.randomUUID(),
  };
}

/** The session cookies of a Cookie header, as a Cookie header, or null when there is none. */
export function sessionCookies(header: string | null | undefined): string | null {
  if (!header) return null;
  const kept = header
    .split(";")
    .map((c) => c.trim())
    .filter((c) => SESSION_COOKIE.test(c.slice(0, Math.max(0, c.indexOf("=")))));
  return kept.length > 0 ? kept.join("; ") : null;
}

/** One request to the support service: where, which headers, which body. */
export interface BackendCall {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

/** The five words, exactly: nothing the client added travels on. */
const words = (r: AppRequest) => ({
  tool: r.tool,
  purpose: r.purpose,
  email: r.email,
  source: r.source,
  locale: r.locale,
});

/** The only headers a call takes from the edge: the visitor's address and our Worker's proof. */
const EDGE_HEADERS = ["X-Forwarded-For", EDGE_PROOF_HEADER];

/** The edge headers of `forward` (`lib/edge-headers.ts` `edgeForwardHeaders`), and nothing else. */
function edgeOnly(forward: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(
    EDGE_HEADERS.flatMap((name) => {
      const value = forward[name];
      return typeof value === "string" && value !== "" ? [[name, value]] : [];
    }),
  );
}

/**
 * A member's call: the session cookie, the idempotency key, the words and `withAcademy`; no tenant.
 * `forward` is what `edgeForwardHeaders()` gave (the proof plus the visitor's CF-Connecting-IP, or
 * nothing): without it every signed-in member would share the Worker's network bucket.
 */
export function memberCall(
  origin: string,
  parsed: { request: AppRequest; withAcademy: boolean; idempotencyKey: string },
  cookie: string,
  forward: Readonly<Record<string, string>>,
): BackendCall {
  return {
    url: `${origin}${MEMBER_PATH}`,
    headers: {
      ...edgeOnly(forward),
      "Content-Type": "application/json",
      Cookie: cookie,
      "Idempotency-Key": parsed.idempotencyKey,
    },
    body: { ...words(parsed.request), withAcademy: parsed.withAcademy },
  };
}

/**
 * A signed-out call: no cookie, the words only. The visitor's address goes along only with our
 * Worker's proof (the backend trusts a forwarded address only then).
 */
export function publicCall(
  origin: string,
  request: AppRequest,
  clientIp: string,
  proof: string | undefined,
): BackendCall {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (proof) {
    headers[EDGE_PROOF_HEADER] = proof;
    if (clientIp && clientIp !== "unknown") headers["X-Forwarded-For"] = clientIp;
  }
  return { url: `${origin}${PUBLIC_PATH}`, headers, body: words(request) };
}

/** What the dialog reads back (`lib/forms/post.ts` `FormBody`). */
export interface StoreRequestAnswer {
  status: number;
  body: { ok?: true; reference?: string; error?: string; errors?: Record<string, string> };
  retryAfter?: number;
}

/** The support service's answer, as the dialog reads it. */
export function answerOf(
  status: number,
  body: unknown,
  retryAfter: number | null,
): StoreRequestAnswer {
  const reference =
    typeof body === "object" &&
    body !== null &&
    "reference" in body &&
    typeof body.reference === "string"
      ? body.reference
      : undefined;
  if (status >= 200 && status < 300) return { status: 200, body: { ok: true, reference } };
  if (status === 429)
    return {
      status: 429,
      body: { error: "rate_limited" },
      retryAfter: retryAfter && retryAfter > 0 ? Math.ceil(retryAfter) : 60,
    };
  if (status === 400) return { status: 400, body: { errors: { form: "invalid" } } };
  if (status === 404) return { status: 404, body: { error: "unavailable" } };
  return { status: 502, body: { error: "delivery_failed" } };
}

/** The dialog's errors for the fields the rule refused (words chosen by the dialog). */
export function fieldErrors(problems: readonly AppRequestProblem[]): Record<string, string> {
  return Object.fromEntries(problems.map((p) => [p, p]));
}

/** What the dialog shows about the session: signed out, or the account's email and academy name. */
export type SessionContext =
  | { signedIn: false }
  | { signedIn: true; email: string; academy: string | null };

/**
 * The dialog's session facts from `GET /identity/me` (any shape): the account's email and the name of
 * the session's active academy. Names only: the request never carries the academy's id.
 */
export function sessionContextOf(me: unknown): SessionContext {
  if (typeof me !== "object" || me === null) return { signedIn: false };
  const user = "user" in me && typeof me.user === "object" && me.user !== null ? me.user : null;
  const email = user && "email" in user && typeof user.email === "string" ? user.email : "";
  if (!user) return { signedIn: false };
  const active =
    "activeTenantId" in me && typeof me.activeTenantId === "string" ? me.activeTenantId : null;
  const memberships = "memberships" in me && Array.isArray(me.memberships) ? me.memberships : [];
  let academy: string | null = null;
  for (const m of memberships) {
    const tenant: unknown = typeof m === "object" && m !== null && "tenant" in m ? m.tenant : null;
    if (
      active &&
      typeof tenant === "object" &&
      tenant !== null &&
      "id" in tenant &&
      tenant.id === active &&
      "name" in tenant &&
      typeof tenant.name === "string"
    )
      academy = tenant.name;
  }
  return { signedIn: true, email, academy };
}
