// The sign-in round trip of an authority host (the Oversight twin of apps/academorix/console/src/worker/custom-host.ts;
// the API half is services/id/identity/src/modules/identity/actions/custom-host-sign-in.action.ts, `/identity/realm-host/*`).
//
//   GET /auth/start?next=/x[&method=sso|passkey&provider=key]
//        the host must be an authority's (the API's sign-in context says so); PKCE verifier, state and the
//        page to land on go into a short-lived host-only cookie, then 302 to
//        <AUTH_ORIGIN>/custom-host?return=<host>&state&code_challenge  (the sign-in host's page)
//   GET /auth/callback?code&state
//        the sign-in host sends the browser back here after the person signed in there. The state must be
//        the cookie's; the one-time code and the verifier are exchanged at the API for this host's own
//        session token, set as `__Host-amx_session`; then 302 to the page.
//
// Every refusal ends on `/signed-out?why=state|link` with the cookie cleared: never on a page that starts
// the round trip again by itself (that could loop).

import {
  clearCookie,
  cookie,
  PKCE_COOKIE,
  PKCE_TTL_S,
  readCookie,
  sessionCookie,
} from "./cookies.ts";
import { cleanHost, resolveAuthorityHost } from "./hosts.ts";
import { packPkce, pkceChallenge, randomUrl, safePath, unpackPkce } from "./pkce.ts";

export interface AuthEnv {
  API_ORIGIN: string;
  AUTH_ORIGIN: string;
  /** Worker secret: proves to the API that a forwarded client address is ours (optional). */
  EDGE_WORKER_SHARED_SECRET?: string;
}

/** The page of the sign-in host that takes `return`, `state` and `code_challenge` (apps/academorix/console `/custom-host`). */
export const AUTH_HOST_PAGE = "/custom-host";
/**
 * Where a new official accepts an invitation: the sign-in host's page (apps/academorix/console
 * `routes/authority-invite.tsx`, ACA-2998 F22). It gets the token in its FRAGMENT (`#token=…`, ACA-2952 u5), never the query. `POST /authority/invitations/accept` is a *personal* endpoint: it needs the
 * account's own sign-in on the sign-in host (the invited address, verified), because the invitee has no
 * session on an authority host until the invitation is accepted. That page accepts, then sends the
 * browser to `https://<return>/auth/start`.
 */
export const AUTH_HOST_INVITATION_PAGE = "/authority-invitation";
export const EDGE_PROOF_HEADER = "x-academorix-edge-proof";

const SSO_PROVIDER = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export const redirect = (location: string, cookies: string[] = []): Response => {
  const headers = new Headers({ location, "cache-control": "no-store" });
  for (const c of cookies) headers.append("set-cookie", c);
  return new Response(null, { status: 302, headers });
};

/** The visitor's address for the API's per-address limits, only when the Worker can prove it is ours. */
export function clientIpHeaders(req: Request, edgeProof?: string): Record<string, string> {
  const ip = req.headers.get("cf-connecting-ip")?.trim();
  return ip && edgeProof ? { "x-forwarded-for": ip, [EDGE_PROOF_HEADER]: edgeProof } : {};
}

/** `/auth/start`: begin the PKCE round trip through the sign-in host. */
export async function startSignIn(
  req: Request,
  url: URL,
  env: AuthEnv,
  f: typeof fetch = fetch,
): Promise<Response> {
  const host = cleanHost(url.hostname);
  // Not an authority's host: nothing to sign in to. The page shows its own "unknown host" state.
  if (!host || !(await resolveAuthorityHost(host, env.API_ORIGIN, f)))
    return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  const verifier = randomUrl(32);
  const state = randomUrl(24);
  const next = safePath(url.searchParams.get("next"));
  const q = new URLSearchParams({
    return: host,
    state,
    code_challenge: await pkceChallenge(verifier),
    code_challenge_method: "S256",
  });
  // Hints for the sign-in host's page, which decides what it offers: never trusted, never required.
  const method = url.searchParams.get("method");
  if (method === "sso" || method === "passkey") q.set("method", method);
  const provider = url.searchParams.get("provider");
  if (provider && SSO_PROVIDER.test(provider)) q.set("provider", provider);
  return redirect(`${env.AUTH_ORIGIN}${AUTH_HOST_PAGE}?${q}`, [
    cookie(PKCE_COOKIE, packPkce({ state, verifier, next }), PKCE_TTL_S),
  ]);
}

/** `/auth/callback`: exchange the one-time code for this host's session cookie. */
export async function finishSignIn(
  req: Request,
  url: URL,
  env: AuthEnv,
  f: typeof fetch = fetch,
  now: number = Date.now(),
): Promise<Response> {
  const clear = clearCookie(PKCE_COOKIE);
  const host = cleanHost(url.hostname);
  const refused = (why: "state" | "link") => redirect(`/signed-out?why=${why}`, [clear]);
  const pkce = unpackPkce(readCookie(req, PKCE_COOKIE));
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  // A bad host, no cookie (another browser, expired), no code or a different state: nothing is sent to the API.
  if (!host || !pkce || !code || code.length > 256 || !state || state !== pkce.state)
    return refused("state");
  let res: Response;
  try {
    res = await f(`${env.API_ORIGIN}/identity/realm-host/exchange`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...clientIpHeaders(req, env.EDGE_WORKER_SHARED_SECRET),
      },
      body: JSON.stringify({ host, code, codeVerifier: pkce.verifier }),
    });
  } catch {
    return refused("link");
  }
  // Any refusal is the same 403 (`identity_sign_in_link_expired_sign`): expired, used, wrong verifier, wrong host.
  if (!res.ok) return refused("link");
  const body = (await res.json().catch(() => ({}))) as { token?: string; expiresAt?: string };
  const session =
    typeof body.token === "string" ? sessionCookie(body.token, body.expiresAt, now) : null;
  if (!session) return refused("link");
  return redirect(pkce.next, [clear, session]);
}

/** An invitation token's shape (32 random bytes, base64url; a little room either side). */
const INVITATION_TOKEN = /^[\w-]{16,256}$/;

/**
 * `POST /auth/invitation` (a form post of this host's own invitation page, the token in the BODY):
 * hand a new official to the sign-in host to accept the invitation there. ACA-2952 u5: the token
 * never rides a URL of ours or the sign-in host's: this answers ONE 303 to the sign-in host's page
 * with the token in the FRAGMENT (`/authority-invitation?return=<host>#token=…`), no-store and
 * no-referrer. A post from another origin, a malformed token or a host that is no authority's is a
 * 404, the same for each.
 */
export async function startInvitation(
  req: Request,
  url: URL,
  env: AuthEnv,
  f: typeof fetch = fetch,
): Promise<Response> {
  const host = cleanHost(url.hostname);
  const notFound = () =>
    new Response("Not found", {
      status: 404,
      headers: { "cache-control": "no-store", "referrer-policy": "no-referrer" },
    });
  const origin = req.headers.get("origin");
  if (origin !== null && origin !== url.origin) return notFound();
  const form = await req.formData().catch(() => null);
  const raw = form?.get("token");
  const token = typeof raw === "string" ? raw : "";
  if (
    !host ||
    !INVITATION_TOKEN.test(token) ||
    !(await resolveAuthorityHost(host, env.API_ORIGIN, f))
  )
    return notFound();
  const q = new URLSearchParams({ return: host });
  // 303: the browser follows a form post with a GET; the page reads the token from the fragment.
  return new Response(null, {
    status: 303,
    headers: {
      location: `${env.AUTH_ORIGIN}${AUTH_HOST_INVITATION_PAGE}?${q}#${new URLSearchParams({ token })}`,
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
    },
  });
}

/**
 * An older invitation link's page (`/invitation/<token>`): ONE redirect to the fragment form
 * (`/invitation#token=…`), no-store and no-referrer, before the app (or anything it loads) sees the
 * address. Null for any other path. ACA-2952 u5. In any letter case (v2): the app's router matches
 * `/Invitation/<token>` too, so the Worker must not let that form reach the page with its token.
 */
export function legacyInvitationRedirect(pathname: string): Response | null {
  const m = /^\/invitation\/([^/]+)\/?$/i.exec(pathname);
  if (!m) return null;
  let token = m[1]!;
  try {
    token = decodeURIComponent(token);
  } catch {
    // a broken escape: the page says the link is not known
  }
  return new Response(null, {
    status: 302,
    headers: {
      location: `/invitation#${new URLSearchParams({ token })}`,
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
    },
  });
}
