/**
 * Typed Footbar API client. Every JSON response is zod-parsed; paths are
 * checked against the generated OpenAPI `paths`. Retries 429/503 with
 * Retry-After, retries once after a 401 with a forced token refresh, and
 * meters database requests against the weekly budget.
 */
import { FootbarHttpError } from "./errors";
import type { paths } from "../generated/footbar-api";
import type { FetchLike } from "../auth/oauth";
import { FOOTBAR_BASE_URL } from "../auth/pkce";
import { parseRetryAfter, withRetry, type RetryOptions } from "./retry";
import {
  parseWith,
  profileSchema,
  sessionDetailSchema,
  sessionListPageSchema,
  type FootbarProfile,
  type FootbarSessionDetail,
  type FootbarSessionListPage,
} from "../epts/schemas";

export type FootbarPath = keyof paths;

export interface FootbarClientOptions {
  fetch: FetchLike;
  /** Returns a valid access token; with `{ stale }`, force a refresh past that token. */
  getAccessToken: (opts?: { stale?: string }) => Promise<string>;
  baseUrl?: string;
  retry?: RetryOptions;
  /** Called once per request that reaches Footbar (`database` counts toward the weekly cap). */
  onRequest?: (kind: "database" | "epts") => void | Promise<void>;
}

export interface FootbarClient {
  profile(userId: number): Promise<FootbarProfile>;
  /** One page (Django-style `page`, 1-based). */
  sessions(page?: number): Promise<FootbarSessionListPage>;
  session(id: number): Promise<FootbarSessionDetail>;
  /** EPTS metadata XML (free). */
  eptsMetadata(id: number): Promise<string>;
  /** EPTS tracking stream (billed; up to ~150 MB) — feed it to `readTrackingFrames`, never buffer it. */
  eptsTracking(id: number): Promise<ReadableStream<Uint8Array>>;
  /** EPTS events stream (billed with tracking as one unit per session). */
  eptsEvents(id: number): Promise<ReadableStream<Uint8Array>>;
}

const EPTS: readonly FootbarPath[] = [
  "/v1/session/epts-metadata/",
  "/v1/session/epts-tracking/",
  "/v1/session/epts-events/",
];

export function createFootbarClient(o: FootbarClientOptions): FootbarClient {
  const base = o.baseUrl ?? FOOTBAR_BASE_URL;

  async function request(
    path: FootbarPath,
    query: Record<string, string | number>,
    accept: string,
  ): Promise<Response> {
    const url = new URL(path, base);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
    const kind = EPTS.includes(path) ? "epts" : "database";
    return withRetry(async () => {
      let token = await o.getAccessToken();
      const go = () =>
        o.fetch(url.toString(), { headers: { Authorization: `Bearer ${token}`, Accept: accept } });
      await o.onRequest?.(kind);
      let res = await go();
      if (res.status === 401) {
        await res.body?.cancel();
        token = await o.getAccessToken({ stale: token });
        await o.onRequest?.(kind);
        res = await go();
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        throw new FootbarHttpError(
          res.status,
          `Footbar ${path} returned ${res.status}`,
          parseRetryAfter(res.headers.get("Retry-After")),
        );
      }
      return res;
    }, o.retry);
  }

  const json = async (path: FootbarPath, query: Record<string, string | number>) =>
    (await request(path, query, "application/json")).json() as Promise<unknown>;

  const stream = async (path: FootbarPath, id: number) => {
    const res = await request(path, { id }, "text/plain");
    if (!res.body) throw new FootbarHttpError(res.status, `Footbar ${path} returned no body`);
    return res.body;
  };

  return {
    profile: async (userId) =>
      parseWith(profileSchema, await json("/v1/profile/detail/", { user_id: userId }), "profile"),
    sessions: async (page = 1) =>
      parseWith(
        sessionListPageSchema,
        await json("/v1/session/list/", page > 1 ? { page } : {}),
        "session list",
      ),
    session: async (id) =>
      parseWith(sessionDetailSchema, await json("/v1/session/detail/", { id }), "session detail"),
    eptsMetadata: async (id) =>
      (await request("/v1/session/epts-metadata/", { id }, "application/xml")).text(),
    eptsTracking: (id) => stream("/v1/session/epts-tracking/", id),
    eptsEvents: (id) => stream("/v1/session/epts-events/", id),
  };
}
