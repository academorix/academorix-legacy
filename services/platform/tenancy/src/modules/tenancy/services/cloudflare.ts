import { secret } from "encore.dev/config";

import { envConfig } from "../../../../../../lib/env-config";
import { readAppSecret } from "../../../../../../lib/secrets";

/*
 * Cloudflare for SaaS custom hostnames (ADR 0014 §7): once an academy's domain is DNS-verified,
 * tenancy registers it on the academorix zone so Cloudflare issues its certificate and routes it
 * to the console. The certificate validates over HTTP through the customer's CNAME, so the
 * academy adds no record beyond the two it already has.
 *
 * `CloudflareApiToken` is scoped to SSL and Certificates / Custom Hostnames on the zone; a human
 * sets it. Without it (or without the zone id) `customHostnames()` answers null and domains stop
 * at "DNS verified".
 */

const apiToken = secret("CloudflareApiToken");

export interface CustomHostname {
  id: string;
  /** Hostname status: `active` once Cloudflare serves it. */
  status: string;
  /** Certificate status: `active` once issued. */
  sslStatus: string;
  /** Cloudflare's first validation / verification error, when stuck. */
  error: string | null;
  /** When the issued certificate ends (ISO), once there is one. */
  validUntil?: string | null;
}

/** The Cloudflare calls tenancy makes, injectable for tests. */
export interface CustomHostnames {
  create(hostname: string): Promise<CustomHostname>;
  get(id: string): Promise<CustomHostname | null>;
  remove(id: string): Promise<void>;
}

interface CfResult {
  id: string;
  status?: string;
  ssl?: {
    status?: string;
    validation_errors?: { message?: string }[];
    expires_on?: string;
    certificates?: { expires_on?: string }[];
  };
  verification_errors?: string[];
}

export const toCustomHostname = (r: CfResult): CustomHostname => ({
  id: r.id,
  status: r.status ?? "pending",
  sslStatus: r.ssl?.status ?? "pending",
  error: r.ssl?.validation_errors?.[0]?.message ?? r.verification_errors?.[0] ?? null,
  validUntil: validUntilOf(r.ssl?.expires_on ?? r.ssl?.certificates?.[0]?.expires_on),
});

/** An ISO instant from Cloudflare's date, or null when it is absent or unreadable. */
function validUntilOf(v: string | undefined): string | null {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

/** The live client, or null when Cloudflare for SaaS isn't configured in this environment. */
export function customHostnames(): CustomHostnames | null {
  const token = readAppSecret(apiToken);
  const zone = envConfig().cloudflareZoneId;
  if (!token || !zone) return null;
  const base = `https://api.cloudflare.com/client/v4/zones/${zone}/custom_hostnames`;
  const call = async (path: string, init: RequestInit = {}): Promise<Response> =>
    fetch(`${base}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
  const result = async (res: Response): Promise<CustomHostname> => {
    // Never echo Cloudflare's body into logs or errors: the status is enough to act on.
    if (!res.ok) throw new Error(`cloudflare custom_hostnames ${res.status}`);
    return toCustomHostname(((await res.json()) as { result: CfResult }).result);
  };
  return {
    create: async (hostname) =>
      result(
        await call("", {
          method: "POST",
          body: JSON.stringify({ hostname, ssl: { method: "http", type: "dv" } }),
        }),
      ),
    get: async (id) => {
      const res = await call(`/${encodeURIComponent(id)}`);
      return res.status === 404 ? null : result(res);
    },
    remove: async (id) => {
      const res = await call(`/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok && res.status !== 404)
        throw new Error(`cloudflare custom_hostnames ${res.status}`);
    },
  };
}
