import type { BootstrapConfig, BootstrapInput, MemberConfig } from "../config";
import type { HttpRoutes, RouteContext } from "./routes";

/*
 * Remote config (spec 042) over `services/platform/config`. Both endpoints are `api.raw` (exact 304s), so
 * the generated client hands back a `Response`: this file keeps the last ETag + payload per
 * request and re-validates with `If-None-Match`; a 304 (which the generated client raises as an
 * error with `status: 304`) resolves to the payload already held. The ETag is a hash of the
 * content, so a 304 can only ever confirm the payload this instance holds.
 *
 * The `config` service is always on (like `me`): an app needs it before anything else, and it
 * keeps working while maintenance blocks every other call (client.ts `blocked`).
 */

interface Held<T> {
  etag: string;
  payload: T;
}

const isNotModified = (e: unknown) =>
  typeof e === "object" && e !== null && (e as { status?: unknown }).status === 304;

function conditional<T, A>(
  call: (args: A, headers: Record<string, string>) => Promise<Response>,
): (key: string, args: A) => Promise<T> {
  const held = new Map<string, Held<T>>();
  return async (key, args) => {
    const last = held.get(key);
    let res: Response;
    try {
      res = await call(args, last ? { "If-None-Match": last.etag } : {});
    } catch (e) {
      if (last && isNotModified(e)) return last.payload;
      throw e;
    }
    if (res.status === 304 && last) return last.payload;
    const payload = (await res.json()) as T;
    const etag = res.headers.get("etag");
    if (etag) held.set(key, { etag, payload });
    return payload;
  };
}

function bootstrapQuery(i: BootstrapInput): Record<string, string> {
  const q: Record<string, string> = { platform: i.platform, version: i.version };
  // One hint at most. ACA-2952 (gap G3): an invite token is never put in this public, cacheable
  // URL's query (the server ignores it too); the console exchanges its invite for a cookie instead.
  if (i.hint?.workspace) q["workspace"] = i.hint.workspace;
  else if (i.hint?.host) q["host"] = i.hint.host;
  return q;
}

export const CONFIG_ROUTES: HttpRoutes = {
  bootstrap: {
    service: "config",
    endpoint: "GET /config/bootstrap",
    impl: (c: RouteContext) => {
      const fetchOne = conditional<BootstrapConfig, Record<string, string>>((query, headers) =>
        c.enc.config.bootstrap("GET", undefined, { query, headers, credentials: "omit" }),
      );
      return (input: BootstrapInput) => {
        const query = bootstrapQuery(input);
        return fetchOne(new URLSearchParams(query).toString(), query);
      };
    },
  },
  myConfig: {
    service: "config",
    endpoint: "GET /me/config",
    impl: (c: RouteContext) => {
      const fetchOne = conditional<MemberConfig, null>((_none, headers) =>
        c.enc.config.myConfig("GET", undefined, { headers }),
      );
      return () => fetchOne("me", null);
    },
  },
};
