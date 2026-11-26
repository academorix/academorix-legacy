import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

import type { CfAccessConfig } from "./env-config";

/*
 * Cloudflare Access application tokens (`Cf-Access-Jwt-Assertion`), verified the way Cloudflare
 * documents it: an RS256 signature by one of the team's keys at
 * `https://<team>.cloudflareaccess.com/cdn-cgi/access/certs`, the issuer that same origin, an
 * `aud` naming one of the configured Access applications, and an unexpired `exp`.
 *
 * FAIL CLOSED: no team, no audience, a team that is not a plain DNS label, a missing, malformed,
 * expired or foreign token, an unreachable key endpoint — each answers null. Nothing here logs or
 * returns the token.
 */

/** What a verified Access token says about the person (or service token) behind it. */
export interface CfAccessIdentity {
  /** The signed-in person's email; null for a service token. */
  email: string | null;
  /** Access's stable subject id (empty for a service token). */
  sub: string;
  /** A service token's client id (`common_name`), else null. */
  commonName: string | null;
}

const TEAM_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const ACCESS_SUFFIX = ".cloudflareaccess.com";
/** A real Access token is ~1 KB; anything far larger is refused unread. */
const MAX_TOKEN_LENGTH = 8192;

/**
 * `https://<team>.cloudflareaccess.com` for `cfAccess.teamDomain` (`<team>`, or the full host,
 * with or without `https://`), or null when unset or not a single DNS label: the key URL is built
 * from config only, never from a request, and can't be pointed anywhere else.
 */
export function cfAccessIssuer(teamDomain: string): string | null {
  let team = teamDomain.trim().toLowerCase();
  if (team.startsWith("https://")) team = team.slice("https://".length);
  team = team.replace(/\/+$/, "");
  if (team.endsWith(ACCESS_SUFFIX)) team = team.slice(0, -ACCESS_SUFFIX.length);
  return TEAM_LABEL.test(team) ? `https://${team}${ACCESS_SUFFIX}` : null;
}

const remoteKeys = new Map<string, JWTVerifyGetKey>();

/** The team's published keys, fetched and cached by jose (rotated keys are refetched). */
function teamKeys(issuer: string): JWTVerifyGetKey {
  let keys = remoteKeys.get(issuer);
  if (!keys) {
    keys = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`), {
      timeoutDuration: 5_000,
      cooldownDuration: 30_000,
      cacheMaxAge: 10 * 60_000,
    });
    remoteKeys.set(issuer, keys);
  }
  return keys;
}

export interface CfAccessVerifyOptions {
  /** Tests: the key set to verify against instead of the team's published one. */
  keys?: JWTVerifyGetKey;
  /** Tests: the clock. */
  now?: Date;
}

/** The identity in a valid Access token for `config`, or null (see the header: fail closed). */
export async function verifyCfAccessJwt(
  token: string | null | undefined,
  config: CfAccessConfig,
  opts: CfAccessVerifyOptions = {},
): Promise<CfAccessIdentity | null> {
  const jwt = token?.trim() ?? "";
  if (!jwt || jwt.length > MAX_TOKEN_LENGTH) return null;
  const issuer = cfAccessIssuer(config.teamDomain);
  const audiences = config.audiences.map((a) => a.trim()).filter((a) => a !== "");
  if (!issuer || audiences.length === 0) return null;
  try {
    const { payload } = await jwtVerify(jwt, opts.keys ?? teamKeys(issuer), {
      issuer,
      audience: audiences,
      algorithms: ["RS256"],
      requiredClaims: ["exp", "aud", "iss"],
      ...(opts.now ? { currentDate: opts.now } : {}),
    });
    const email = typeof payload.email === "string" && payload.email ? payload.email : null;
    const commonName =
      typeof payload.common_name === "string" && payload.common_name ? payload.common_name : null;
    if (!email && !commonName) return null;
    return { email, sub: typeof payload.sub === "string" ? payload.sub : "", commonName };
  } catch {
    return null;
  }
}
