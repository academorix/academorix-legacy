import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { settings } from "~encore/clients";

import { requirePermission, tenantCaller } from "#lib/authz";
import { envConfig } from "#lib/env-config";
import { coded, guard } from "#lib/errors";
import {
  isApexHostname,
  normaliseHostname,
  systemResolver,
  txtValueOf,
  type DomainPurpose,
  type Resolver,
} from "../../tenancy/actions/domains.action";
import { getOrm } from "../../../database/orm";

/*
 * One-click DNS setup through Domain Connect (E15; https://www.domainconnect.org, synchronous
 * flow). For a pending domain we
 *   1. look up the TXT record `_domainconnect.<domain>` (the provider's API host),
 *   2. offer setup only when that host is in the platform allow-list `domains.connect.providers`
 *      (EMPTY by default: each provider must accept our template first, apps/academorix/docs/src/internal/domain-connect),
 *   3. read the provider's settings from `https://<host>/v2/<domain>/settings`,
 *   4. build the unsigned apply URL for our template; the member approves at the provider and
 *      comes back to press "Check DNS". We never hold a provider token or the member's secret.
 * DNS lookups and the settings fetch are injectable; tests use fakes.
 */

export const DC_PROVIDER_ID = "academorix.com";
export const DC_SERVICE_ID = "custom-domain";
const FETCH_TIMEOUT_MS = 4000;
const HOST = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;

export interface DomainConnectOffer {
  /** True when the member can set the records up at their provider with one click. */
  offered: boolean;
  /** The provider's own name (from its settings), when offered. */
  providerName: string | null;
  /** Where to send the member to approve the records; null when not offered. */
  applyUrl: string | null;
}

export const NOT_OFFERED: DomainConnectOffer = {
  offered: false,
  providerName: null,
  applyUrl: null,
};

export interface DomainConnectDeps {
  resolver: Resolver;
  /** The parsed JSON of an https URL, or null when it can't be read. */
  fetchJson(url: string): Promise<unknown>;
  /** Lower-case provider API hosts that accepted our template. */
  allowList: readonly string[];
}

export const fetchJson = async (url: string): Promise<unknown> => {
  try {
    const res = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { accept: "application/json" },
    });
    return res.ok ? ((await res.json()) as unknown) : null;
  } catch {
    return null;
  }
};

/**
 * Pure: the registrable domain and the subdomain part.
 * shortcut: last two labels = registrable domain, as `isApexHostname`; multi-part TLDs
 * (`example.co.uk`) find no provider and keep the manual records.
 */
export function splitHost(hostname: string): { domain: string; host: string } | null {
  const h = normaliseHostname(hostname);
  if (!h || isApexHostname(h)) return null;
  const labels = h.split(".");
  return { domain: labels.slice(-2).join("."), host: labels.slice(0, -2).join(".") };
}

/** Pure: the provider API host from a `_domainconnect` TXT value (a bare host name). */
export function providerHostOf(txt: string): string | null {
  const v = txt.trim().toLowerCase();
  return HOST.test(v) ? v : null;
}

const parentOf = (host: string) => host.split(".").slice(-2).join(".");

/** Pure: the unsigned apply URL for our template. */
export function applyUrlFor(input: {
  syncUx: string;
  domain: string;
  host: string;
  txtValue: string;
  target: string;
}): string {
  const base = input.syncUx.replace(/\/+$/, "");
  const u = new URL(
    `${base}/v2/domainTemplates/providers/${DC_PROVIDER_ID}/services/${DC_SERVICE_ID}/apply`,
  );
  u.searchParams.set("domain", input.domain);
  u.searchParams.set("host", input.host);
  u.searchParams.set("txtValue", input.txtValue);
  u.searchParams.set("target", input.target);
  return u.toString();
}

/** Discover the provider for `hostname` and, when it is allowed, build the apply URL. */
export async function discoverDomainConnect(
  hostname: string,
  token: string,
  target: string,
  deps: DomainConnectDeps,
): Promise<DomainConnectOffer> {
  const parts = splitHost(hostname);
  if (!parts || deps.allowList.length === 0) return NOT_OFFERED;
  const records = await deps.resolver.txt(`_domainconnect.${parts.domain}`).catch(() => []);
  const allowed = deps.allowList.map((a) => a.toLowerCase());
  const providerHost = records
    .map(providerHostOf)
    .find((h): h is string => h !== null && allowed.includes(h));
  if (!providerHost) return NOT_OFFERED;
  const raw = await deps.fetchJson(`https://${providerHost}/v2/${parts.domain}/settings`);
  const s = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  if (typeof s.urlSyncUX !== "string") return NOT_OFFERED;
  let syncUx: URL;
  try {
    syncUx = new URL(s.urlSyncUX);
  } catch {
    return NOT_OFFERED;
  }
  // https only, and on the same registrable domain as the allow-listed API host.
  if (syncUx.protocol !== "https:" || parentOf(syncUx.hostname) !== parentOf(providerHost))
    return NOT_OFFERED;
  return {
    offered: true,
    providerName: typeof s.providerName === "string" ? s.providerName.slice(0, 80) : null,
    applyUrl: applyUrlFor({
      syncUx: syncUx.origin + syncUx.pathname,
      domain: parts.domain,
      host: parts.host,
      txtValue: txtValueOf(token),
      target,
    }),
  };
}

/** Pure: the allow-list setting value → hosts (a mistyped value allows nothing). */
export function allowListOf(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string" && HOST.test(v.toLowerCase()))
    : [];
}

async function liveDeps(tenantId: string): Promise<DomainConnectDeps> {
  let allowList: string[] = [];
  try {
    const { entries } = await settings.tenantValuesInternal({ tenantId, prefix: "domains." });
    allowList = allowListOf(entries.find((e) => e.key === "domains.connect.providers")?.value);
  } catch {
    allowList = []; // Settings unreachable: no offer, the manual records stay.
  }
  return { resolver: systemResolver, fetchJson, allowList };
}

/**
 * `GET /tenancy/domains/:domainId/connect` — can this domain's records be set up at its DNS
 * provider in one click? Never an error for "no": the manual records are always shown.
 */
export const domainConnectOffer = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/tenancy/domains/:domainId/connect",
  },
  async (req: { domainId: string }): Promise<DomainConnectOffer> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "settings.tenant.edit", a.grantedPaths[0]?.split(".")[0] ?? null);
      let uuid: string;
      try {
        uuid = fromPublicId("customDomain", req.domainId);
      } catch {
        throw coded.notFound("tenancy_domain_not_found", "domain not found");
      }
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<
          { hostname: string; purpose: DomainPurpose; verification_token: string; status: string }[]
        >(
          `SELECT hostname, purpose, verification_token, status FROM custom_domains
           WHERE id = ? AND tenant_id = ?::uuid`,
          [uuid, fromPublicId("tenant", a.tenantID)],
        ),
      );
      const row = rows[0];
      if (!row) throw coded.notFound("tenancy_domain_not_found", "domain not found");
      if (row.status === "verified") return NOT_OFFERED;
      const target =
        row.purpose === "website" ? envConfig().sites.domainTarget : envConfig().customDomainTarget;
      return discoverDomainConnect(
        row.hostname,
        row.verification_token,
        target,
        await liveDeps(a.tenantID),
      );
    }),
);
