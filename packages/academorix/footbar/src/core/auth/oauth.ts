/**
 * Token endpoint calls. The client secret is passed in by the caller — in the
 * backend it comes from `secret("FootbarClientSecret")` (value set by a human);
 * this package never reads configuration or the environment.
 */
import { FootbarHttpError, FootbarOAuthError } from "../client/errors";
import { FOOTBAR_BASE_URL } from "./pkce";
import {
  oauthErrorSchema,
  parseWith,
  tokenResponseSchema,
  type TokenResponse,
} from "../epts/schemas";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

interface TokenCallBase {
  fetch: FetchLike;
  clientId: string;
  baseUrl?: string;
}

async function postToken(
  base: TokenCallBase,
  form: Record<string, string>,
): Promise<TokenResponse> {
  const res = await base.fetch(
    new URL("/oauth/token/", base.baseUrl ?? FOOTBAR_BASE_URL).toString(),
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Cache-Control": "no-cache",
        Accept: "application/json",
      },
      body: new URLSearchParams({ client_id: base.clientId, ...form }).toString(),
    },
  );
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!res.ok) {
    const err = oauthErrorSchema.safeParse(body);
    if (err.success)
      throw new FootbarOAuthError(err.data.error, err.data.error_description ?? err.data.error);
    throw new FootbarHttpError(res.status, `Footbar token endpoint returned ${res.status}`);
  }
  return parseWith(tokenResponseSchema, body, "token response");
}

/**
 * Exchange an authorization code (valid 60 s, single use) for tokens. The
 * `redirectUri` must match the registered one exactly (trailing slash included).
 */
export function exchangeCode(
  i: TokenCallBase & {
    clientSecret: string;
    code: string;
    codeVerifier: string;
    redirectUri: string;
    scope?: string;
  },
): Promise<TokenResponse> {
  return postToken(i, {
    grant_type: "authorization_code",
    client_secret: i.clientSecret,
    code: i.code,
    code_verifier: i.codeVerifier,
    redirect_uri: i.redirectUri,
    ...(i.scope ? { scope: i.scope } : {}),
  });
}

/**
 * Rotate tokens. The refresh token is **single-use**: persist the returned
 * `refresh_token` before using the new access token. Call only through the
 * token manager, which serialises refreshes per connection.
 */
export function refreshTokens(
  i: TokenCallBase & { refreshToken: string; clientSecret?: string },
): Promise<TokenResponse> {
  return postToken(i, {
    grant_type: "refresh_token",
    refresh_token: i.refreshToken,
    ...(i.clientSecret ? { client_secret: i.clientSecret } : {}),
  });
}
