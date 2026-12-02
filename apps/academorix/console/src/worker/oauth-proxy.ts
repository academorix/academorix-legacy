// The OAuth authorization server's machine endpoints on the sign-in host (ACA-2714,
// services/id/identity/src/modules/identity/actions/oauth). The issuer is this host (`auth.academorix.com`), so the
// discovery document and the token endpoints must answer here; the API serves them, and this
// Worker forwards exactly these paths and nothing else:
//
//   GET  /.well-known/oauth-authorization-server   -> /oauth/metadata   (RFC 8414)
//   GET  /oauth/jwks                               -> /oauth/jwks
//   POST /oauth/register                           -> /oauth/register   (RFC 7591)
//   POST /oauth/token                              -> /oauth/token
//   POST /oauth/revoke                             -> /oauth/revoke     (RFC 7009)
//
// `/oauth/authorize` is the consent page (the SPA) and is never forwarded. No cookie travels
// either way: these endpoints authenticate the client by its own credentials, never a session,
// so the browser's cookies are dropped going up and any Set-Cookie is dropped coming back. The
// visitor's address is vouched for with the edge proof, as the custom-host proxy does, so the
// API's per-network limits count each visitor.

import { EDGE_PROOF_HEADER } from "./custom-host.ts";

/** Each forwarded path, with its method and the API path it goes to. */
export const OAUTH_PROXY_ROUTES: Readonly<Record<string, { method: "GET" | "POST"; to: string }>> =
  {
    "/.well-known/oauth-authorization-server": { method: "GET", to: "/oauth/metadata" },
    "/oauth/jwks": { method: "GET", to: "/oauth/jwks" },
    "/oauth/register": { method: "POST", to: "/oauth/register" },
    "/oauth/token": { method: "POST", to: "/oauth/token" },
    "/oauth/revoke": { method: "POST", to: "/oauth/revoke" },
  };

/** The largest body forwarded (a registration or a token request is a few hundred bytes). */
const MAX_BODY = 64 * 1024;

/** One of the forwarded paths → the API's answer; null for any other path (the SPA). */
export async function oauthProxy(
  req: Request,
  url: URL,
  apiOrigin: string | undefined,
  edgeProof?: string,
  f: typeof fetch = fetch,
): Promise<Response | null> {
  const route = Object.hasOwn(OAUTH_PROXY_ROUTES, url.pathname)
    ? OAUTH_PROXY_ROUTES[url.pathname]
    : undefined;
  if (!route) return null;
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: preflight() });
  if (req.method !== route.method && !(route.method === "GET" && req.method === "HEAD"))
    return new Response(null, { status: 405, headers: { allow: route.method } });
  if (!apiOrigin) return json(503, { error: "temporarily_unavailable" });
  const body = route.method === "POST" ? await req.arrayBuffer() : null;
  if (body && body.byteLength > MAX_BODY) return json(413, { error: "invalid_request" });
  const headers = new Headers();
  for (const name of ["content-type", "accept", "authorization", "user-agent"]) {
    const v = req.headers.get(name);
    if (v) headers.set(name, v);
  }
  const ip = req.headers.get("cf-connecting-ip")?.trim();
  if (ip && edgeProof) {
    headers.set("x-forwarded-for", ip);
    headers.set(EDGE_PROOF_HEADER, edgeProof);
  }
  const res = await f(`${apiOrigin.replace(/\/+$/, "")}${route.to}`, {
    method: req.method,
    headers,
    body,
    redirect: "manual",
  });
  const out = new Headers();
  for (const name of ["content-type", "cache-control", "pragma", "www-authenticate"]) {
    const v = res.headers.get(name);
    if (v) out.set(name, v);
  }
  for (const [k, v] of Object.entries(preflight())) out.set(k, v);
  return new Response(res.body, { status: res.status, headers: out });
}

/** Clients call these from anywhere (a desktop app, a web client's own server): no credentials. */
function preflight(): Record<string, string> {
  return {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "authorization, content-type, accept",
    "access-control-max-age": "600",
  };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
