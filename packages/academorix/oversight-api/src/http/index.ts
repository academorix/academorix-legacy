import { OVERSIGHT_METHOD_DOMAINS, type OversightApi } from "../contracts/api";
import { NotAvailableError } from "../core/errors";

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
    out[method] = () => Promise.reject(new NotAvailableError(`oversight.${method}`));
  return out as unknown as OversightApi;
}
