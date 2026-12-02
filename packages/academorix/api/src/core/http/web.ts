import {
  createHttpClient,
  type HttpAcademorixClient,
  type HttpAuth,
  type HttpClientOptions,
} from "./client";
import { readSupportToken } from "./support-session";

/*
 * The browser client factory every Academorix web app shares (ACA-2653 R1, moved from the console's
 * `lib/live.ts`): the cookie session or an operator's support bearer, `X-Tenant-Hint` (the host's academy,
 * ADR 0014 §5), `X-Scope-Path`, the same-origin `/api` of a custom domain or a workers.dev build, the
 * maintenance block and the session-lock step-up. What only one app has (the desktop keychain bearer, Dev
 * tools, the live streams) stays in that app and reaches the factory as a parameter.
 */

/** The same-origin prefix a Worker proxies the API under (a custom domain, a workers.dev build). */
export const SAME_ORIGIN_API_PREFIX = "/api";

/**
 * Whether the page calls the API on its own origin. On an academy's custom domain the Worker proxies `/api`
 * with that host's own session (ADR 0014 §4): the academorix.com cookie can't reach the page. On workers.dev
 * (dev and pull-request previews, `VITE_API_SAME_ORIGIN=1`) the Worker serves the API on the origin too, so
 * the session cookie is first-party. The desktop app has no cookie and never uses it.
 */
export function usesSameOriginApi(o: {
  customDomain: boolean;
  desktop: boolean;
  /** The build's `VITE_API_SAME_ORIGIN`. */
  flag: string | undefined;
}): boolean {
  return o.customDomain || (!o.desktop && o.flag === "1");
}

/** The API base the page calls: its own origin's `/api` when `sameOrigin`, else the configured one. */
export function webApiBaseURL(o: {
  configured: string;
  origin: string;
  sameOrigin: boolean;
}): string {
  return o.sameOrigin ? `${o.origin}${SAME_ORIGIN_API_PREFIX}` : o.configured;
}

export interface WebHttpClientOptions extends Omit<HttpClientOptions, "auth"> {
  /**
   * The credential when no support session is held (default: the Better Auth cookie). The desktop app passes
   * its keychain bearer.
   */
  auth?: HttpAuth;
  /** The held support credential (default: this tab's, from `support-session.ts`). */
  supportToken?: () => string | null;
}

/**
 * The HTTP client of a web app. While this tab holds an operator's support credential it is the bearer, and
 * the operator's cookie is not sent, so every request runs as the member under the server's acting-for guard.
 */
export function createWebHttpClient(options: WebHttpClientOptions): HttpAcademorixClient {
  const { auth, supportToken = readSupportToken, ...rest } = options;
  return createHttpClient({
    ...rest,
    auth: supportToken()
      ? { kind: "bearer", token: () => Promise.resolve(supportToken()) }
      : (auth ?? { kind: "cookie" }),
  });
}

export * from "./support-session";
