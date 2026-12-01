/*
 * The context.dev (formerly Brand.dev) client behind brand import, the pure part
 * (cbc6fc6270:docs/plans/ai-assistant-phases-2026-11-11.md item 12). No Encore import here, so it is unit
 * tested with an injected `fetch` (brand-context-dev.test.ts); brand-provider.ts picks the
 * provider and reads the key.
 *
 * - Endpoints (checked against docs.context.dev on 2026-11-12; re-check before the
 *   `branding.import.contextDev` flag turns on): `POST /v1/brand/retrieve` with
 *   `{ type: "by_domain", domain }`, and `GET /v1/web/styleguide?domain=` for fonts. Bearer auth.
 * - Only the bare domain is sent (never a path, query, academy id or person).
 * - Each call has a 10 s timeout; the styleguide is optional (a failure there keeps the rest).
 * - Errors carry the HTTP status only, never the body or the key.
 */

export const CONTEXT_DEV_BASE = "https://api.context.dev/v1";

/** The provider's raw answers (checked field by field in brand-import-rule.ts). */
export interface BrandLookup {
  retrieve: unknown;
  styleguide: unknown;
}

export interface BrandProvider {
  readonly name: string;
  lookup(domain: string): Promise<BrandLookup>;
}

/** The provider failed (network, status, body): the endpoint answers `unavailable`. */
export class BrandProviderError extends Error {
  constructor(readonly status: number | null) {
    super(`brand provider failed${status ? ` (${status})` : ""}`);
    this.name = "BrandProviderError";
  }
}

/** The live context.dev client for `key`. `fetchImpl` is injectable for a unit test. */
export function contextDevProvider(key: string, fetchImpl: typeof fetch = fetch): BrandProvider {
  const headers = { authorization: `Bearer ${key}`, "content-type": "application/json" };
  const json = async (res: Response): Promise<unknown> => {
    if (!res.ok) throw new BrandProviderError(res.status);
    try {
      return await res.json();
    } catch {
      throw new BrandProviderError(res.status);
    }
  };
  return {
    name: "context.dev",
    async lookup(domain) {
      const retrieve = await fetchImpl(`${CONTEXT_DEV_BASE}/brand/retrieve`, {
        method: "POST",
        headers,
        body: JSON.stringify({ type: "by_domain", domain }),
        signal: AbortSignal.timeout(10_000),
      })
        .then(json)
        .catch((e: unknown) => {
          throw e instanceof BrandProviderError ? e : new BrandProviderError(null);
        });
      const styleguide = await fetchImpl(
        `${CONTEXT_DEV_BASE}/web/styleguide?domain=${encodeURIComponent(domain)}`,
        { method: "GET", headers, signal: AbortSignal.timeout(10_000) },
      )
        .then(json)
        .catch(() => null);
      return { retrieve, styleguide };
    },
  };
}
