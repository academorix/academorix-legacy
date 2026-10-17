import { randomBytes } from "node:crypto";
import { promises as dns } from "node:dns";

import { fromPublicId, toPublicId, uuidv7, withGlobal, withTenant } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";

import type { AuthData } from "../../lib/auth-data";
import { can, requirePermission, tenantCaller } from "../../lib/authz";
import { envConfig } from "../../lib/env-config";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { edgeHostnames, type EdgeHostnames, type EdgeStatus } from "./edge-hostnames";
import { getOrm } from "./orm";

/*
 * Custom domains (Settings → Domains, BL 3.1, S.12; TASKLIST 3.6 recommended option).
 *
 *   GET    /tenancy/domains                    the academy's domains + the CNAME target
 *   POST   /tenancy/domains                    add a hostname (pending, with a TXT token)
 *   PUT    /tenancy/domains/:domainId/verify   look the DNS records up now
 *   DELETE /tenancy/domains/:domainId          remove it
 *
 * Ownership is a TXT record `_academorix.<host>` = `academorix-verify=<token>`; routing is a
 * CNAME to `envConfig().customDomainTarget` (an apex flattened by the DNS host passes when its
 * addresses equal the target's). A domain is `verified` only when both hold. Managing domains
 * needs `settings.tenant.edit`; each add / verification / removal is audited. Any academy may
 * add a hostname (pending); only one can verify it, and the TXT token decides which. Errors
 * never say whether another workspace holds a name.
 *
 * Serving (row 15.23, ADR-0014 §7): a verified domain is registered as a Cloudflare for SaaS
 * custom hostname (`edge-hostnames.ts`) so the edge issues its certificate; each Verify refreshes
 * the certificate status, and removal deletes the custom hostname. `tenantOfHost` answers which
 * academy a verified host belongs to — the console's pre-sign-in branding hint, never authority.
 */

const MAX_DOMAINS = 5;
const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
/** Hosts that are ours: an academy can't claim them. */
const OWN_SUFFIXES = ["academorix.com", "academorix.app", "figentra.com"];

export type DomainProblem = "txt_missing" | "txt_mismatch" | "not_routed";

export interface CustomDomainView {
  /** cdo_… */
  id: string;
  hostname: string;
  status: "pending" | "verified";
  /** The TXT record to add: name and value. */
  txtName: string;
  txtValue: string;
  lastProblem: DomainProblem | null;
  lastCheckedAt: string | null;
  verifiedAt: string | null;
  /** The edge certificate: null until registered (or when the edge isn't configured here). */
  certificate: EdgeStatus | null;
  createdAt: string;
}

export interface CustomDomainList {
  domains: CustomDomainView[];
  /** The CNAME target every custom domain points at. */
  target: string;
  canManage: boolean;
}

interface Row {
  id: string;
  hostname: string;
  verification_token: string;
  status: "pending" | "verified";
  last_problem: DomainProblem | null;
  last_checked_at: Date | null;
  verified_at: Date | null;
  edge_hostname_id: string | null;
  edge_status: EdgeStatus | null;
  created_at: Date;
}

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);
export const txtNameOf = (host: string) => `_academorix.${host}`;
export const txtValueOf = (token: string) => `academorix-verify=${token}`;

const view = (r: Row): CustomDomainView => ({
  id: toPublicId("customDomain", r.id),
  hostname: r.hostname,
  status: r.status,
  txtName: txtNameOf(r.hostname),
  txtValue: txtValueOf(r.verification_token),
  lastProblem: r.last_problem,
  lastCheckedAt: iso(r.last_checked_at),
  verifiedAt: iso(r.verified_at),
  certificate: r.edge_status,
  createdAt: new Date(r.created_at).toISOString(),
});

/** A hostname as stored, or null when it isn't one an academy may add. */
export function normaliseHostname(input: string): string | null {
  const h = input.trim().toLowerCase().replace(/\.$/, "");
  if (!h || h.length > 253 || /^\d+(\.\d+){3}$/.test(h)) return null;
  const labels = h.split(".");
  if (labels.length < 2 || !labels.every((l) => LABEL.test(l))) return null;
  if (/^\d+$/.test(labels.at(-1)!)) return null;
  if (OWN_SUFFIXES.some((s) => h === s || h.endsWith(`.${s}`))) return null;
  return h;
}

/** DNS lookups, injectable for tests. Each answers [] when the name has no such record. */
export interface Resolver {
  txt(name: string): Promise<string[]>;
  cname(name: string): Promise<string[]>;
  addresses(name: string): Promise<string[]>;
}

const none = (e: unknown) => {
  const code = (e as { code?: string }).code;
  if (code === "ENODATA" || code === "ENOTFOUND" || code === "ESERVFAIL" || code === "ETIMEOUT")
    return [] as string[];
  throw e;
};

export const systemResolver: Resolver = {
  txt: (n) => dns.resolveTxt(n).then((rs) => rs.map((parts) => parts.join("")), none),
  cname: (n) => dns.resolveCname(n).catch(none),
  addresses: async (n) => [
    ...(await dns.resolve4(n).catch(none)),
    ...(await dns.resolve6(n).catch(none)),
  ],
};

/** What stops `host` from verifying (null = verified): ownership first, then routing. */
export async function checkDomain(
  host: string,
  token: string,
  target: string,
  resolver: Resolver,
): Promise<DomainProblem | null> {
  const txt = await resolver.txt(txtNameOf(host));
  if (!txt.length) return "txt_missing";
  if (!txt.some((v) => v.trim() === txtValueOf(token))) return "txt_mismatch";
  const strip = (n: string) => n.toLowerCase().replace(/\.$/, "");
  if ((await resolver.cname(host)).some((c) => strip(c) === strip(target))) return null;
  // An apex can't hold a CNAME; a flattened record answers the target's own addresses.
  const [mine, theirs] = await Promise.all([resolver.addresses(host), resolver.addresses(target)]);
  return mine.length && mine.every((ip) => theirs.includes(ip)) ? null : "not_routed";
}

const rootOf = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? null;

function manager() {
  const a = tenantCaller();
  requirePermission(a, "settings.tenant.edit", rootOf(a));
  return a;
}

const SELECT = `SELECT id, hostname, verification_token, status, last_problem, last_checked_at,
  verified_at, edge_hostname_id, edge_status, created_at FROM custom_domains`;

/**
 * Where a domain's edge registration should be after a check: registered when verified (created
 * on first verify, refreshed after), untouched when the edge isn't configured or the domain is
 * still pending. A Cloudflare failure keeps what we had — the next Verify tries again.
 */
export async function nextEdge(
  edge: EdgeHostnames | null,
  hostname: string,
  verified: boolean,
  current: { id: string | null; status: EdgeStatus | null },
): Promise<{ id: string | null; status: EdgeStatus | null }> {
  if (!edge || !verified) return current;
  try {
    const found = current.id ? await edge.get(current.id) : null;
    const h = found ?? (await edge.create(hostname));
    return { id: h.id, status: h.status };
  } catch (e) {
    warn("tenancy: custom hostname not synced", {
      error: e instanceof Error ? e.message : "unknown",
    });
    return current;
  }
}

/**
 * The tenant (uuid) a verified custom domain belongs to, or null. Reads across academies through
 * the read-only `custom_domains_host_lookup` policy (migration 15); a public hint only.
 */
export async function tenantOfHost(input: string): Promise<string | null> {
  const host = normaliseHostname(input);
  if (!host) return null;
  return withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    const [r] = await em.execute<{ tenant_id: string }[]>(
      `SELECT tenant_id FROM custom_domains WHERE hostname = ? AND status = 'verified'`,
      [host],
    );
    return r?.tenant_id ?? null;
  });
}

function domainUuid(id: string): string {
  try {
    return fromPublicId("customDomain", id);
  } catch {
    throw APIError.notFound("domain not found");
  }
}

/** `GET /tenancy/domains` */
export const customDomains = api(
  { expose: true, auth: true, method: "GET", path: "/tenancy/domains" },
  async (): Promise<CustomDomainList> =>
    guard(async () => {
      const a = tenantCaller();
      const canManage = can(a, "settings.tenant.edit", rootOf(a));
      const target = envConfig().customDomainTarget;
      if (!canManage) return { domains: [], target, canManage };
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<Row[]>(`${SELECT} WHERE tenant_id = ?::uuid ORDER BY created_at`, [
          fromPublicId("tenant", a.tenantID),
        ]),
      );
      return { domains: rows.map(view), target, canManage };
    }),
);

/** `POST /tenancy/domains` — add a hostname; it stays pending until its records check out. */
export const addCustomDomain = api(
  { expose: true, auth: true, method: "POST", path: "/tenancy/domains" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    hostname: string;
  }): Promise<CustomDomainView> =>
    guard(async () => {
      const a = manager();
      const hostname = normaliseHostname(req.hostname ?? "");
      if (!hostname)
        throw APIError.invalidArgument(
          "Enter a domain you own, like portal.youracademy.com",
        ).withDetails({ fields: [{ field: "hostname", message: "invalid" }] });
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "addCustomDomain", key: req.idempotencyKey },
        async () => {
          const id = uuidv7();
          const tenantUuid = fromPublicId("tenant", a.tenantID);
          const row = await withTenant(await getOrm(), a, async (em) => {
            const [count] = await em.execute<{ n: number }[]>(
              `SELECT count(*)::int AS n FROM custom_domains WHERE tenant_id = ?::uuid`,
              [tenantUuid],
            );
            if ((count?.n ?? 0) >= MAX_DOMAINS)
              throw APIError.failedPrecondition(
                `An academy can connect ${MAX_DOMAINS} domains. Remove one first.`,
              );
            try {
              await em.execute(
                `INSERT INTO custom_domains (id, tenant_id, hostname, verification_token, status,
                   created_by)
                 VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?,
                   'pending', ?)`,
                [id, hostname, randomBytes(16).toString("hex"), fromPublicId("user", a.userID)],
              );
            } catch (e) {
              if (String((e as { code?: string }).code) === "23505")
                throw APIError.alreadyExists("You've already added this domain").withDetails({
                  fields: [{ field: "hostname", message: "duplicate" }],
                });
              throw e;
            }
            const [r] = await em.execute<Row[]>(`${SELECT} WHERE id = ? AND tenant_id = ?::uuid`, [
              id,
              tenantUuid,
            ]);
            return r!;
          });
          await recordAudit(a, a.tenantID, {
            action: "custom_domain.added",
            scopePath: rootOf(a) ?? "root",
            target: { type: "custom_domain", id: toPublicId("customDomain", id), label: hostname },
            idempotencyKey: req.idempotencyKey,
          });
          return view(row);
        },
      );
    }),
);

/** `PUT /tenancy/domains/:domainId/verify` — check the DNS records now. */
export const verifyCustomDomain = api(
  { expose: true, auth: true, method: "PUT", path: "/tenancy/domains/:domainId/verify" },
  async (req: {
    domainId: string;
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<CustomDomainView> =>
    guard(async () => {
      const a = manager();
      const uuid = domainUuid(req.domainId);
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const orm = await getOrm();
      const current = await withTenant(orm, a, async (em) => {
        const [r] = await em.execute<Row[]>(`${SELECT} WHERE id = ? AND tenant_id = ?::uuid`, [
          uuid,
          tenantUuid,
        ]);
        return r;
      });
      if (!current) throw APIError.notFound("domain not found");
      const problem = await checkDomain(
        current.hostname,
        current.verification_token,
        envConfig().customDomainTarget,
        systemResolver,
      );
      const status = problem ? "pending" : "verified";
      const edge = await nextEdge(edgeHostnames(), current.hostname, status === "verified", {
        id: current.edge_hostname_id,
        status: current.edge_status,
      });
      const row = await withTenant(orm, a, async (em) => {
        try {
          await em.execute(
            `UPDATE custom_domains SET status = ?, last_problem = ?, last_checked_at = now(),
               verified_at = CASE WHEN ? = 'verified' THEN coalesce(verified_at, now()) ELSE NULL END,
               edge_hostname_id = ?, edge_status = ?
             WHERE id = ? AND tenant_id = ?::uuid`,
            [status, problem, status, edge.id, edge.status, uuid, tenantUuid],
          );
        } catch (e) {
          // Another workspace verified this hostname first (custom_domains_verified_host).
          if (String((e as { code?: string }).code) === "23505")
            throw APIError.failedPrecondition("This domain can't be verified for this workspace");
          throw e;
        }
        const [r] = await em.execute<Row[]>(`${SELECT} WHERE id = ? AND tenant_id = ?::uuid`, [
          uuid,
          tenantUuid,
        ]);
        return r!;
      });
      if (status === "verified" && current.status !== "verified")
        await recordAudit(a, a.tenantID, {
          action: "custom_domain.verified",
          scopePath: rootOf(a) ?? "root",
          target: { type: "custom_domain", id: req.domainId, label: current.hostname },
          changes: [{ field: "status", before: current.status, after: status, class: "public" }],
          idempotencyKey: req.idempotencyKey,
        });
      return view(row);
    }),
);

/** `DELETE /tenancy/domains/:domainId` — the hostname is free for its owner to add again. */
export const removeCustomDomain = api(
  { expose: true, auth: true, method: "DELETE", path: "/tenancy/domains/:domainId" },
  async (req: {
    domainId: string;
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<{ removed: boolean }> =>
    guard(async () => {
      const a = manager();
      const uuid = domainUuid(req.domainId);
      const gone = await withTenant(await getOrm(), a, (em) =>
        em.execute<{ hostname: string; edge_hostname_id: string | null }[]>(
          `DELETE FROM custom_domains WHERE id = ? AND tenant_id = ?::uuid
           RETURNING hostname, edge_hostname_id`,
          [uuid, fromPublicId("tenant", a.tenantID)],
        ),
      );
      if (!gone.length) return { removed: false };
      const edgeId = gone[0]!.edge_hostname_id;
      const edge = edgeHostnames();
      // The row is gone, so the host no longer resolves to the academy even if this fails.
      if (edgeId && edge)
        await edge.remove(edgeId).catch((e: unknown) =>
          warn("tenancy: custom hostname not removed at the edge", {
            edgeHostnameId: edgeId,
            error: e instanceof Error ? e.message : "unknown",
          }),
        );
      await recordAudit(a, a.tenantID, {
        action: "custom_domain.removed",
        scopePath: rootOf(a) ?? "root",
        target: { type: "custom_domain", id: req.domainId, label: gone[0]!.hostname },
        idempotencyKey: req.idempotencyKey,
      });
      return { removed: true };
    }),
);
