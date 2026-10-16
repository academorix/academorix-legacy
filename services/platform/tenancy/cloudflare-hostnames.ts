import { appMeta } from "encore.dev";
import { secret } from "encore.dev/config";

import { envConfig } from "../../lib/env-config";

/*
 * Cloudflare for SaaS custom hostnames (spec 049, S.12).
 *
 * A verified custom domain gets a Cloudflare custom hostname in the zone we own. The TLS
 * certificate is provisioned automatically (HTTP DCV: the customer's CNAME to our target is all it needs). The API polls and refreshes
 * pending_tls rows in the domains list and stores the hostname id for deletion.
 *
 * Application secrets — names only; a human sets each value per environment
 * (`encore secret set --type <env> CloudflareCustomHostnameToken`), never in a file, test or log.
 */

const token = secret("CloudflareCustomHostnameToken");

export type TlsStatus = "none" | "pending_tls" | "active" | "failed" | "not_configured";

function read(s: () => string): string | undefined {
  try {
    const v = s();
    return v ? v : undefined;
  } catch {
    return undefined;
  }
}

const isTest = () => appMeta().environment.type === "test";

export interface CloudflareApi {
  /**
   * Create a custom hostname; returns id, TLS status and error (null on success).
   * Throws on network / auth errors (caller catches and stores 'failed').
   */
  create(hostname: string): Promise<{ id: string; status: TlsStatus; error: string | null }>;
  /**
   * Poll the TLS status of an existing hostname.
   * Throws on network / auth errors.
   */
  status(id: string): Promise<{ status: TlsStatus; error: string | null }>;
  /**
   * Delete a custom hostname (best effort; ignore 404).
   */
  remove(id: string): Promise<void>;
}

export type CloudflareFetch = (input: string, init?: RequestInit) => Promise<Response>;
let fetchOverride: CloudflareFetch | null = null;

/** Tests only: route every Cloudflare call to recorded payloads. */
export function setCloudflareFetchForTests(f: CloudflareFetch | null): void {
  if (!isTest()) throw new Error("setCloudflareFetchForTests is for tests only");
  fetchOverride = f;
}

const cloudflareFetch: CloudflareFetch = (input, init) =>
  fetchOverride ? fetchOverride(input, init) : fetch(input, init);

function mapSslStatus(ssl: string): TlsStatus {
  // Cloudflare ssl.status values we map from.
  if (ssl === "active") return "active";
  if (
    ssl.startsWith("pending_") ||
    ssl === "initializing" ||
    ssl === "pending_validation" ||
    ssl === "pending_issuance"
  )
    return "pending_tls";
  // *_failed, deleted, blocked, etc.
  return "failed";
}

/**
 * Returns the Cloudflare API client, or null when the token or zone id is not configured.
 */
export function cloudflareApi(): CloudflareApi | null {
  const t = read(token);
  const zone = envConfig().cloudflareZoneId;
  if (!t || !zone) return null;
  return makeCloudflareApi(t, zone);
}

/** The API client for one zone (exported for tests, which pass a throwaway token). */
export function makeCloudflareApi(t: string, zone: string): CloudflareApi {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${t}`,
    "Content-Type": "application/json",
  };
  const base = `https://api.cloudflare.com/client/v4/zones/${zone}/custom_hostnames`;

  return {
    create: async (hostname) => {
      const res = await cloudflareFetch(base, {
        method: "POST",
        headers,
        body: JSON.stringify({
          hostname,
          ssl: { method: "http", type: "dv" },
        }),
      });
      if (!res.ok) throw new Error(`Cloudflare create ${hostname} failed`);
      const json = (await res.json()) as {
        result: { id: string; ssl: { status: string; validation_errors?: { message: string }[] } };
      };
      const result = json.result;
      const status = mapSslStatus(result.ssl.status);
      const error = result.ssl.validation_errors?.[0]?.message ?? null;
      return { id: result.id, status, error };
    },

    status: async (id) => {
      const res = await cloudflareFetch(`${base}/${id}`, { headers });
      if (!res.ok) throw new Error(`Cloudflare status ${id} failed`);
      const json = (await res.json()) as {
        result: { ssl: { status: string; validation_errors?: { message: string }[] } };
      };
      const result = json.result;
      const status = mapSslStatus(result.ssl.status);
      const error = result.ssl.validation_errors?.[0]?.message ?? null;
      return { status, error };
    },

    remove: async (id) => {
      const res = await cloudflareFetch(`${base}/${id}`, { method: "DELETE", headers });
      // 404 = already gone. Any other failure throws; the caller treats removal as best effort.
      if (!res.ok && res.status !== 404) throw new Error(`Cloudflare remove ${id} failed`);
    },
  };
}
