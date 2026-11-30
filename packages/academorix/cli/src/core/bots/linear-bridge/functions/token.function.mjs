// linear-bridge token: one Linear app token per bot, grant_type=client_credentials, held in memory only.
// The client id and secret are read from the given env (the run-injection wrapper puts them there:
// box-secrets -- <cmd> or infisical run) and never from a file. Nothing here prints or stores a value.
import { BOTS } from "./roles.function.mjs";

export const TOKEN_URL = "https://api.linear.app/oauth/token";

/**
 * Scopes asked for. read + write cover issues, states and attachments; issues:create and comments:create
 * are the two creation scopes Linear lists for client-credentials apps. app:assignable and app:mentionable
 * are left out on purpose: they are properties of the installed app (the owner set them at install, the
 * bots are already assignable and mentionable) and the bridge never needs to ask for them again.
 */
export const SCOPES = ["read", "write", "issues:create", "comments:create"];

const SKEW_MS = 60_000; // renew a minute before Linear's expiry

export class MissingCredentialsError extends Error {}
export class TokenError extends Error {}

export function envNames(bot) {
  const key = String(bot).toUpperCase();
  return { id: `LINEAR_BOT_${key}_CLIENT_ID`, secret: `LINEAR_BOT_${key}_SECRET` };
}

/** True when both env values for `bot` are present (values are never returned). */
export function hasCredentials(bot, env) {
  const n = envNames(bot);
  return Boolean(env[n.id]) && Boolean(env[n.secret]);
}

const cache = new Map(); // `${bot}:${clientId}` -> { token, expiresAt }

/** Test hook: forget every cached token. */
export function clearTokenCache() {
  cache.clear();
}

/** Drop one bot's cached token (the API said 401): the next call fetches a fresh one. */
export function forgetToken(bot, env) {
  cache.delete(`${bot}:${env[envNames(bot).id]}`);
}

/** The exact secret strings known for `bot` (client id, secret, cached token): for redaction only. */
export function knownSecrets(bot, env) {
  const n = envNames(bot);
  const out = [env[n.id], env[n.secret]].filter(Boolean);
  const hit = cache.get(`${bot}:${env[n.id]}`);
  if (hit) out.push(hit.token);
  return out;
}

/**
 * getAppToken(bot, { env, fetch, now }) -> access token string (memory only, cached until near expiry).
 * Errors carry the HTTP status and Linear's short error code, never a response body or a credential.
 */
export async function getAppToken(
  bot,
  { env = process.env, fetch: doFetch = globalThis.fetch, now = Date.now } = {},
) {
  if (!BOTS[bot]) throw new TokenError(`unknown bot '${bot}'`);
  const n = envNames(bot);
  const clientId = env[n.id];
  const clientSecret = env[n.secret];
  if (!clientId || !clientSecret)
    throw new MissingCredentialsError(`${n.id} / ${n.secret} are not set`);

  const key = `${bot}:${clientId}`;
  const hit = cache.get(key);
  if (hit && hit.expiresAt - SKEW_MS > now()) return hit.token;

  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: clientId,
    client_secret: clientSecret,
    scope: SCOPES.join(","),
  });
  const res = await doFetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: body.toString(),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || typeof json.access_token !== "string" || !json.access_token) {
    const code =
      typeof json.error === "string" && /^[a-z_]{1,40}$/.test(json.error) ? ` (${json.error})` : "";
    throw new TokenError(`Linear refused the token request for ${bot}: HTTP ${res.status}${code}`);
  }
  const ttl = Number.isFinite(json.expires_in) ? json.expires_in * 1000 : 3_600_000;
  cache.set(key, { token: json.access_token, expiresAt: now() + ttl });
  return json.access_token;
}
