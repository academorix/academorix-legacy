import { OVERSIGHT_METHOD_DOMAINS, type CallOptions, type OversightApi } from "../contracts/api";
import { CancelledError, NotAvailableError } from "../core/errors";

export {
  OVERSIGHT_READ_EXCEPTIONS,
  OVERSIGHT_ROUTES,
  matchRoute,
  pathFor,
  routeFor,
  type OversightMethod,
  type RouteHeader,
  type RouteMatch,
  type RouteSession,
  type RouteSpec,
  type RouteVerb,
} from "./routes";

export interface HttpOversightOptions {
  /** The page's own origin path the Worker proxies to the API (`/api`). Unused until bound. */
  baseUrl?: string;
}

/**
 * The HTTP adapter. Today a stub: every call answers `unavailable`, because `services/oversight`
 * does not exist yet. Binding it later means giving each method a body that calls the generated
 * Encore client; the interface, the hooks and the screens stay as they are
 * (docs/specs/oversight-api.md lists the route of every method).
 */
export function createHttpOversightApi(_options: HttpOversightOptions = {}): OversightApi {
  const out: Record<string, unknown> = { demo: null };
  for (const method of Object.keys(OVERSIGHT_METHOD_DOMAINS))
    out[method] = (_input?: unknown, options?: CallOptions) =>
      Promise.reject(
        options?.signal?.aborted
          ? new CancelledError()
          : new NotAvailableError(`oversight.${method}`),
      );
  return out as unknown as OversightApi;
}
