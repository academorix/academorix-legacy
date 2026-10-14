import { randomBytes } from "node:crypto";
import { promises as dns } from "node:dns";

import { fromPublicId, toPublicId, uuidv7, withTenant } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";
import log from "encore.dev/log";

import type { AuthData } from "../../lib/auth-data";
import { can, requirePermission, tenantCaller } from "../../lib/authz";
import { envConfig } from "../../lib/env-config";
import { guard } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { cloudflareApi, type TlsStatus } from "./cloudflare-hostnames";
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
  createdAt: string;
  tls: TlsStatus;
  tlsError: string | null;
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
  created_at: Date;
  tls_status: TlsStatus;
  cf_hostname_id: string | null;
  tls_error: string | null;
  tls_checked_at: Date | null;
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
  createdAt: new Date(r.created_at).toISOString(),
  tls: r.tls_status,
  tlsError: r.tls_error,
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
  verified_at, created_at, tls_status, cf_hostname_id, tls_error, tls_checked_at FROM custom_domains`;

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
      const orm = await getOrm();
      let rows = await withTenant(orm, a, (em) =>
        em.execute<Row[]>(`${SELECT} ORDER BY created_at`),
      );
      // Refresh pending_tls rows at most once per row per 30 seconds.
      const cf = cloudflareApi();
      const THIRTY = 30 * 1000;
      if (cf) {
        const toRefresh = rows.filter(
          (r) =>
            r.tls_status === "pending_tls" &&
            r.cf_hostname_id &&
            (!r.tls_checked_at || Date.now() - new Date(r.tls_checked_at).getTime() > THIRTY),
        );
        for (const r of toRefresh) {
          try {
            const s = await cf.status(r.cf_hostname_id!);
            await withTenant(orm, a, (em) =>
              em.execute(
                `UPDATE custom_domains SET tls_status = ?, tls_error = ?, tls_checked_at = now()
                 WHERE id = ?`,
                [s.status, s.error, r.id],
              ),
            );
          } catch (e) {
            log.warn("Cloudflare status check failed", { hostname: r.hostname });
          }
        }
        if (toRefresh.length > 0) {
          rows = await withTenant(orm, a, (em) =>
            em.execute<Row[]>(`${SELECT} ORDER BY created_at`),
          );
        }
      }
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
          const row = await withTenant(await getOrm(), a, async (em) => {
            const [count] = await em.execute<{ n: number }[]>(
              `SELECT count(*)::int AS n FROM custom_domains`,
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
            const [r] = await em.execute<Row[]>(`${SELECT} WHERE id = ?`, [id]);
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
      const orm = await getOrm();
      const current = await withTenant(orm, a, async (em) => {
        const [r] = await em.execute<Row[]>(`${SELECT} WHERE id = ?`, [uuid]);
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
      const row = await withTenant(orm, a, async (em) => {
        try {
          await em.execute(
            `UPDATE custom_domains SET status = ?, last_problem = ?, last_checked_at = now(),
               verified_at = CASE WHEN ? = 'verified' THEN coalesce(verified_at, now()) ELSE NULL END
             WHERE id = ?`,
            [status, problem, status, uuid],
          );
        } catch (e) {
          // Another workspace verified this hostname first (custom_domains_verified_host).
          if (String((e as { code?: string }).code) === "23505")
            throw APIError.failedPrecondition("This domain can't be verified for this workspace");
          throw e;
        }
        const [r] = await em.execute<Row[]>(`${SELECT} WHERE id = ?`, [uuid]);
        return r!;
      });

      // After verification, handle Cloudflare custom hostname.
      if (status === "verified" && current.status !== "verified") {
        const cf = cloudflareApi();
        if (!cf) {
          // Not configured: mark as not_configured.
          await withTenant(orm, a, (em) =>
            em.execute(`UPDATE custom_domains SET tls_status = 'not_configured' WHERE id = ?`, [
              uuid,
            ]),
          );
        } else if (!current.cf_hostname_id) {
          // Create the hostname.
          try {
            const created = await cf.create(current.hostname);
            await withTenant(orm, a, (em) =>
              em.execute(
                `UPDATE custom_domains SET cf_hostname_id = ?, tls_status = ?, tls_error = ?
                 WHERE id = ?`,
                [created.id, created.status, created.error, uuid],
              ),
            );
          } catch (e) {
            // A Cloudflare failure must not undo verification.
            const msg = e instanceof Error ? e.message : "Cloudflare error";
            log.warn("Cloudflare create failed", { hostname: current.hostname });
            await withTenant(orm, a, (em) =>
              em.execute(
                `UPDATE custom_domains SET tls_status = 'failed', tls_error = ? WHERE id = ?`,
                [msg.slice(0, 200), uuid],
              ),
            );
          }
        } else if (row.tls_status === "pending_tls") {
          // Poll status if pending.
          try {
            const s = await cf.status(current.cf_hostname_id);
            await withTenant(orm, a, (em) =>
              em.execute(`UPDATE custom_domains SET tls_status = ?, tls_error = ? WHERE id = ?`, [
                s.status,
                s.error,
                uuid,
              ]),
            );
          } catch (e) {
            log.warn("Cloudflare status check failed", { hostname: current.hostname });
          }
        }

        await recordAudit(a, a.tenantID, {
          action: "custom_domain.verified",
          scopePath: rootOf(a) ?? "root",
          target: { type: "custom_domain", id: req.domainId, label: current.hostname },
          changes: [{ field: "status", before: current.status, after: status, class: "public" }],
          idempotencyKey: req.idempotencyKey,
        });
      }

      // Fetch the final row.
      const [finalRow] = await withTenant(orm, a, (em) =>
        em.execute<Row[]>(`${SELECT} WHERE id = ?`, [uuid]),
      );
      return view(finalRow!);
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
      const orm = await getOrm();

      // Fetch the row first to get the Cloudflare hostname id.
      const [current] = await withTenant(orm, a, (em) =>
        em.execute<Row[]>(`${SELECT} WHERE id = ?`, [uuid]),
      );
      if (!current) return { removed: false };

      // Delete from Cloudflare best-effort before the database deletion.
      const cf = cloudflareApi();
      if (cf && current.cf_hostname_id) {
        try {
          await cf.remove(current.cf_hostname_id);
        } catch {
          // Ignore: best effort, and 404 is fine.
        }
      }

      const gone = await withTenant(orm, a, (em) =>
        em.execute<{ hostname: string }[]>(
          `DELETE FROM custom_domains WHERE id = ? RETURNING hostname`,
          [uuid],
        ),
      );
      if (!gone.length) return { removed: false };
      await recordAudit(a, a.tenantID, {
        action: "custom_domain.removed",
        scopePath: rootOf(a) ?? "root",
        target: { type: "custom_domain", id: req.domainId, label: gone[0]!.hostname },
        idempotencyKey: req.idempotencyKey,
      });
      return { removed: true };
    }),
);
