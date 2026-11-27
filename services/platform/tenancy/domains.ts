import { randomBytes } from "node:crypto";
import { promises as dns } from "node:dns";

import { fromPublicId, toPublicId, uuidv7, withGlobal, withTenant } from "@academorix/db";
import {
  ACADEMY_PLANS,
  PLAN_FEATURE_FIELD,
  planHasFeature,
  plansWithFeature,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";

import type { AuthData } from "../../lib/auth-data";
import { can, requirePermission, tenantCaller } from "../../lib/authz";
import { envConfig } from "../../lib/env-config";
import { coded, guard, withCode } from "../../lib/errors";
import { idempotent, idempotencyActor } from "../../lib/idempotency";
import { hasAddOn } from "./add-ons";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { customHostnames, type CustomHostnames } from "./cloudflare";
import { customDomainRemoved } from "./events";
import { getOrm } from "./orm";
import { planOf } from "./plans";

/*
 * Custom domains (Settings → Domains, BL 3.1, S.12; rows 20.15 / 20.27, ADR 0014 §7).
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
 * Once DNS is verified the hostname is registered with Cloudflare for SaaS (cloudflare.ts), which
 * issues the certificate: Added → DNS verified → Certificate issued → Live. A cron re-checks
 * every domain that isn't live yet every 10 minutes for its first 72 hours. New apex domains
 * (`example.com`) are refused in v1 — they need CNAME flattening at the customer's DNS host.
 */

const MAX_DOMAINS = 5;
const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
/** Hosts that are ours: an academy can't claim them (figentra.com is not served by us). */
const OWN_SUFFIXES = ["academorix.com", "academorix.app", "academorix.dev"];
/** How long a domain that isn't live yet is re-checked in the background. */
const RECHECK_HOURS = 72;

/**
 * Connecting an own domain (ACA-750, owner 15 Nov item 7: a priced add-on on every plan, Business
 * and Enterprise included). Allowed on a plan with `customDomains` (Business, Enterprise, or no
 * plan record) or while the `own_domain` add-on runs (`tenant_add_ons`: a purchase, an Ops grant,
 * a contract or a trial). Otherwise the upgrade prompt every surface knows: `failed_precondition`,
 * code `plan_feature_not_included`, field `plan_feature` = `customDomains`, with a message naming
 * the add-on and the plan that includes it. Domains already connected are never cut off.
 */
export function ownDomainRefusal(plan: string | null, addOnRunning: boolean): APIError | null {
  if (addOnRunning || planHasFeature(plan, "customDomains")) return null;
  const from = plansWithFeature("customDomains")[0];
  const included = from ? ` ${ACADEMY_PLANS[from].name} and up include it.` : "";
  return withCode(
    APIError.failedPrecondition(
      `Your own domain is an add-on on your plan: add the Own domain add-on to connect one.${included}`,
    ).withDetails({ fields: [{ field: PLAN_FEATURE_FIELD, message: "customDomains" }] }),
    "plan_feature_not_included",
  );
}

/** `taken`: an organization or authority holds the host (sign-in by realm, realms.ts). */
export type DomainProblem = "txt_missing" | "txt_mismatch" | "not_routed" | "taken";
/** What a domain serves: the academy's console (ADR-0014) or its public website (ADR-0021). */
export type DomainPurpose = "console" | "website";

export type DomainStage = "added" | "dns_verified" | "certificate_issued" | "live";

/** One DNS record the academy adds, with what the last check found for it. */
export interface DomainRecordView {
  purpose: "ownership" | "routing";
  type: "TXT" | "CNAME";
  name: string;
  value: string;
  status: "pending" | "verified";
}

export interface CustomDomainView {
  /** cdo_… */
  id: string;
  hostname: string;
  purpose: DomainPurpose;
  status: "pending" | "verified";
  /** The TXT record to add: name and value. */
  txtName: string;
  txtValue: string;
  lastProblem: DomainProblem | null;
  lastCheckedAt: string | null;
  verifiedAt: string | null;
  createdAt: string;
  /** Where the domain is on Added → DNS verified → Certificate issued → Live. */
  stage: DomainStage;
  /** The records to add (TXT ownership, CNAME routing), each with its status. */
  records: DomainRecordView[];
  certificateIssuedAt: string | null;
  liveAt: string | null;
  /** Cloudflare's reason when the certificate is stuck; null otherwise. */
  certificateProblem: string | null;
}

export interface CustomDomainList {
  domains: CustomDomainView[];
  /** The CNAME target every console domain points at. */
  target: string;
  /** The CNAME target website domains point at ("" = website domains not offered here). */
  siteTarget: string;
  /** False when Cloudflare for SaaS isn't set up here: domains stop at "DNS verified". */
  certificatesConfigured: boolean;
  canManage: boolean;
}

interface Row {
  id: string;
  hostname: string;
  purpose: DomainPurpose;
  verification_token: string;
  status: "pending" | "verified";
  last_problem: DomainProblem | null;
  last_checked_at: Date | null;
  verified_at: Date | null;
  created_at: Date;
  cf_hostname_id: string | null;
  cf_error: string | null;
  certificate_issued_at: Date | null;
  live_at: Date | null;
}

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);
export const txtNameOf = (host: string) => `_academorix.${host}`;
export const txtValueOf = (token: string) => `academorix-verify=${token}`;

export function stageOf(r: Pick<Row, "status" | "certificate_issued_at" | "live_at">): DomainStage {
  if (r.status !== "verified") return "added";
  if (r.live_at) return "live";
  return r.certificate_issued_at ? "certificate_issued" : "dns_verified";
}

/** The two records, each verified once the check got past it (ownership first, then routing). */
export function recordsOf(
  r: Pick<Row, "hostname" | "verification_token" | "status" | "last_problem">,
  target: string,
): DomainRecordView[] {
  const ownershipOk = r.status === "verified" || r.last_problem === "not_routed";
  return [
    {
      purpose: "ownership",
      type: "TXT",
      name: txtNameOf(r.hostname),
      value: txtValueOf(r.verification_token),
      status: ownershipOk ? "verified" : "pending",
    },
    {
      purpose: "routing",
      type: "CNAME",
      name: r.hostname,
      value: target,
      status: r.status === "verified" ? "verified" : "pending",
    },
  ];
}

const view = (r: Row, target = envConfig().customDomainTarget): CustomDomainView => ({
  id: toPublicId("customDomain", r.id),
  hostname: r.hostname,
  purpose: r.purpose,
  status: r.status,
  txtName: txtNameOf(r.hostname),
  txtValue: txtValueOf(r.verification_token),
  lastProblem: r.last_problem,
  lastCheckedAt: iso(r.last_checked_at),
  verifiedAt: iso(r.verified_at),
  createdAt: new Date(r.created_at).toISOString(),
  stage: stageOf(r),
  records: recordsOf(r, target),
  certificateIssuedAt: iso(r.certificate_issued_at),
  liveAt: iso(r.live_at),
  certificateProblem: r.status === "verified" && !r.live_at ? r.cf_error : null,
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

/**
 * True for a registrable apex (`example.com`), which can't hold a CNAME.
 * shortcut: two labels = apex, so `example.co.uk` passes as a subdomain; use the public suffix
 * list if academies on multi-part TLDs report a failed check.
 */
export const isApexHostname = (host: string) => host.split(".").length === 2;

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

/** The CNAME a domain of this purpose must point at. */
const targetOf = (purpose: DomainPurpose) =>
  purpose === "website" ? envConfig().sites.domainTarget : envConfig().customDomainTarget;

const SELECT = `SELECT id, hostname, purpose, verification_token, status, last_problem, last_checked_at,
  verified_at, created_at, cf_hostname_id, cf_error, certificate_issued_at, live_at
  FROM custom_domains`;

function domainUuid(id: string): string {
  try {
    return fromPublicId("customDomain", id);
  } catch {
    throw coded.notFound("tenancy_domain_not_found", "domain not found");
  }
}

/** What Cloudflare says about a DNS-verified host; null = unknown (not configured, or failed). */
interface Certificate {
  cfHostnameId: string | null;
  issued: boolean | null;
  live: boolean | null;
  error: string | null;
}

async function certificateOf(row: Row, cf: CustomHostnames | null): Promise<Certificate> {
  const keep = {
    cfHostnameId: row.cf_hostname_id,
    issued: null,
    live: null,
    error: row.cf_error,
  };
  if (!cf) return keep;
  try {
    const h =
      (row.cf_hostname_id ? await cf.get(row.cf_hostname_id) : null) ??
      (await cf.create(row.hostname));
    const issued = h.sslStatus === "active";
    return { cfHostnameId: h.id, issued, live: issued && h.status === "active", error: h.error };
  } catch (e) {
    warn("tenancy: cloudflare custom hostname not refreshed", {
      error: e instanceof Error ? e.message : "unknown",
    });
    return keep;
  }
}

export interface RefreshDeps {
  resolver: Resolver;
  cloudflare: CustomHostnames | null;
  target: string;
}

const liveDeps = (): RefreshDeps => ({
  resolver: systemResolver,
  cloudflare: customHostnames(),
  target: envConfig().customDomainTarget,
});

/**
 * Check one domain's DNS and, once verified, its Cloudflare certificate; store what was found.
 * Answers the row before and after, or null when the tenant holds no such domain. A unique
 * violation (another workspace verified the host first) propagates as Postgres 23505.
 */
export async function refreshDomain(
  tenant: { tenantID: string },
  uuid: string,
  deps: RefreshDeps = liveDeps(),
): Promise<{ before: Row; after: Row } | null> {
  const orm = await getOrm();
  const tenantUuid = fromPublicId("tenant", tenant.tenantID);
  const one = (em: EntityManager) =>
    em.execute<Row[]>(`${SELECT} WHERE id = ? AND tenant_id = ?::uuid`, [uuid, tenantUuid]);
  const [before] = await withTenant(orm, tenant, one);
  if (!before) return null;
  let problem: DomainProblem | null = await checkDomain(
    before.hostname,
    before.verification_token,
    before.purpose === "website" ? targetOf("website") : deps.target,
    deps.resolver,
  );
  // A console domain an organization or authority already holds stays pending (`taken`): read
  // first, before any certificate is ordered, and again under the host's lock below.
  if (!problem && before.purpose === "console") {
    const [held] = await withTenant(orm, tenant, (em) =>
      em.execute<{ x: number }[]>(
        `SELECT 1 AS x FROM realm_hosts WHERE host = ? AND status = 'verified' LIMIT 1`,
        [before.hostname],
      ),
    );
    if (held) problem = "taken";
  }
  let status: "pending" | "verified" = problem ? "pending" : "verified";
  const cert = problem
    ? { cfHostnameId: before.cf_hostname_id, issued: null, live: false, error: before.cf_error }
    : await certificateOf(before, deps.cloudflare);
  const stamp = (flag: boolean | null, at: Date | null) =>
    flag === null ? at : flag ? (at ?? new Date()) : null;
  const [after] = await withTenant(orm, tenant, async (em) => {
    // A console domain an organization or authority already verified stays pending (`taken`),
    // checked under the host's lock shared with realms.ts verifyRealmHost.
    if (status === "verified" && before.purpose === "console") {
      await em.execute(`SELECT pg_advisory_xact_lock(hashtext(?))`, [
        `tenancy:host:${before.hostname}`,
      ]);
      const [held] = await em.execute<{ x: number }[]>(
        `SELECT 1 AS x FROM realm_hosts WHERE host = ? AND status = 'verified' LIMIT 1`,
        [before.hostname],
      );
      if (held) {
        status = "pending";
        problem = "taken";
      }
    }
    await em.execute(
      `UPDATE custom_domains SET status = ?, last_problem = ?, last_checked_at = now(),
         verified_at = CASE WHEN ? = 'verified' THEN coalesce(verified_at, now()) ELSE NULL END,
         cf_hostname_id = ?, cf_error = ?, certificate_issued_at = ?, live_at = ?
       WHERE id = ? AND tenant_id = ?::uuid`,
      [
        status,
        problem,
        status,
        cert.cfHostnameId,
        cert.error,
        stamp(cert.issued, before.certificate_issued_at),
        stamp(cert.live, before.live_at),
        uuid,
        tenantUuid,
      ],
    );
    return one(em);
  });
  return { before, after: after! };
}

/** `GET /tenancy/domains` */
export const customDomains = api(
  { expose: true, auth: true, method: "GET", path: "/tenancy/domains" },
  async (): Promise<CustomDomainList> =>
    guard(async () => {
      const a = tenantCaller();
      const canManage = can(a, "settings.tenant.edit", rootOf(a));
      const target = envConfig().customDomainTarget;
      const siteTarget = envConfig().sites.domainTarget;
      const certificatesConfigured = customHostnames() !== null;
      if (!canManage) return { domains: [], target, siteTarget, certificatesConfigured, canManage };
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<Row[]>(`${SELECT} WHERE tenant_id = ?::uuid ORDER BY created_at`, [
          fromPublicId("tenant", a.tenantID),
        ]),
      );
      return {
        domains: rows.map((r) => view(r, r.purpose === "website" ? siteTarget : target)),
        target,
        siteTarget,
        certificatesConfigured,
        canManage,
      };
    }),
);

/** `POST /tenancy/domains` — add a hostname; it stays pending until its records check out. */
export const addCustomDomain = api(
  { expose: true, auth: true, method: "POST", path: "/tenancy/domains" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    hostname: string;
    /** Defaults to `console`. */
    purpose?: DomainPurpose;
  }): Promise<CustomDomainView> =>
    guard(async () => {
      const a = manager();
      const purpose: DomainPurpose = req.purpose ?? "console";
      if (purpose !== "console" && purpose !== "website")
        throw coded.invalidArgument(
          "tenancy_purpose_must_be_console_or_website",
          "purpose must be console or website",
        );
      if (purpose === "website" && !targetOf("website"))
        throw coded.failedPrecondition(
          "tenancy_website_domains_are_not_available_yet",
          "Website domains aren't available yet",
        );
      const hostname = normaliseHostname(req.hostname ?? "");
      if (!hostname)
        throw withCode(
          APIError.invalidArgument(
            "Enter a domain you own, like portal.youracademy.com",
          ).withDetails({ fields: [{ field: "hostname", message: "invalid" }] }),
          "tenancy_enter_domain_you_own_like_portal",
        );
      if (isApexHostname(hostname))
        throw withCode(
          APIError.invalidArgument(
            "Use a subdomain, like portal.youracademy.com — a bare domain can't point to Academorix",
          ).withDetails({ fields: [{ field: "hostname", message: "apex" }] }),
          "tenancy_use_subdomain_like_portal_youracademy_com",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "addCustomDomain",
          key: req.idempotencyKey,
        },
        async () => {
          const id = uuidv7();
          const tenantUuid = fromPublicId("tenant", a.tenantID);
          // Read before the plan's transaction; any doubt reads as not running (fails closed).
          const ownDomainAddOn = await hasAddOn(a.tenantID, "own_domain");
          const row = await withTenant(await getOrm(), a, async (em) => {
            const state = await planOf(em);
            // A trial has no card on file yet: the academy works on its academorix.com address
            // until it chooses a plan (pricing review 2026-11-14), then own domains open up.
            if (state?.status === "trialing")
              throw coded.failedPrecondition(
                "tenancy_custom_domain_after_trial",
                "Your own domain can be connected once you choose a plan. During the free trial your academy uses its academorix.com address.",
              );
            const refusal = ownDomainRefusal(state?.plan ?? null, ownDomainAddOn);
            if (refusal) throw refusal;
            const [count] = await em.execute<{ n: number }[]>(
              `SELECT count(*)::int AS n FROM custom_domains WHERE tenant_id = ?::uuid`,
              [tenantUuid],
            );
            if ((count?.n ?? 0) >= MAX_DOMAINS)
              throw coded.failedPrecondition(
                "tenancy_academy_can_connect_domains_remove",
                `An academy can connect ${MAX_DOMAINS} domains. Remove one first.`,
              );
            try {
              await em.execute(
                `INSERT INTO custom_domains (id, tenant_id, hostname, purpose, verification_token,
                   status, created_by)
                 VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?,
                   'pending', ?)`,
                [
                  id,
                  hostname,
                  purpose,
                  randomBytes(16).toString("hex"),
                  fromPublicId("user", a.userID),
                ],
              );
            } catch (e) {
              if (String((e as { code?: string }).code) === "23505")
                throw withCode(
                  APIError.alreadyExists("You've already added this domain").withDetails({
                    fields: [{ field: "hostname", message: "duplicate" }],
                  }),
                  "tenancy_you_already_added_this_domain",
                );
              throw e;
            }
            await em.execute(
              `INSERT INTO custom_domain_index (domain_id, tenant_id, hostname) VALUES (?, ?, ?)`,
              [id, tenantUuid, hostname],
            );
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

/** `PUT /tenancy/domains/:domainId/verify` — check the DNS records (and certificate) now. */
export const verifyCustomDomain = api(
  { expose: true, auth: true, method: "PUT", path: "/tenancy/domains/:domainId/verify" },
  async (req: {
    domainId: string;
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<CustomDomainView> =>
    guard(async () => {
      const a = manager();
      const uuid = domainUuid(req.domainId);
      let result: Awaited<ReturnType<typeof refreshDomain>>;
      try {
        result = await refreshDomain(a, uuid);
      } catch (e) {
        // Another workspace verified this hostname first (custom_domains_verified_host).
        if (String((e as { code?: string }).code) === "23505")
          throw coded.failedPrecondition(
            "tenancy_this_domain_cannot_be_verified",
            "This domain can't be verified for this workspace",
          );
        throw e;
      }
      if (!result) throw coded.notFound("tenancy_domain_not_found", "domain not found");
      const { before, after } = result;
      if (after.status === "verified" && before.status !== "verified")
        await recordAudit(a, a.tenantID, {
          action: "custom_domain.verified",
          scopePath: rootOf(a) ?? "root",
          target: { type: "custom_domain", id: req.domainId, label: before.hostname },
          changes: [
            { field: "status", before: before.status, after: after.status, class: "public" },
          ],
          idempotencyKey: req.idempotencyKey,
        });
      return view(after);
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
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const orm = await getOrm();
      const [current] = await withTenant(orm, a, (em) =>
        em.execute<Pick<Row, "cf_hostname_id">[]>(
          `SELECT cf_hostname_id FROM custom_domains WHERE id = ? AND tenant_id = ?::uuid`,
          [uuid, tenantUuid],
        ),
      );
      if (!current) return { removed: false };
      // Cloudflare first: a failure leaves the row, so the owner can retry the removal.
      if (current.cf_hostname_id) {
        const cf = customHostnames();
        if (!cf) throw APIError.unavailable("Domains can't be removed right now. Try again later.");
        await cf.remove(current.cf_hostname_id);
      }
      const gone = await withTenant(orm, a, async (em) => {
        await em.execute(`DELETE FROM custom_domain_index WHERE domain_id = ?`, [uuid]);
        return em.execute<{ hostname: string }[]>(
          `DELETE FROM custom_domains WHERE id = ? AND tenant_id = ?::uuid RETURNING hostname`,
          [uuid, tenantUuid],
        );
      });
      if (!gone.length) return { removed: false };
      await recordAudit(a, a.tenantID, {
        action: "custom_domain.removed",
        scopePath: rootOf(a) ?? "root",
        target: { type: "custom_domain", id: req.domainId, label: gone[0]!.hostname },
        idempotencyKey: req.idempotencyKey,
      });
      // identity revokes the sessions signed in on this host.
      await customDomainRemoved.publish({
        version: 1,
        tenantId: a.tenantID,
        hostname: gone[0]!.hostname,
        occurredAt: new Date().toISOString(),
      });
      return { removed: true };
    }),
);

/**
 * The academy (`ten_…`) a verified custom domain belongs to, or null. Signed-out branding by
 * host (rows 20.15 / 20.27): the global index only names candidates; the tenant-owned row,
 * read under that tenant's RLS, decides.
 */
export async function tenantByCustomHost(input: string): Promise<string | null> {
  const host = normaliseHostname(input);
  if (!host) return null;
  const orm = await getOrm();
  const candidates = await withGlobal(orm, (em) =>
    em.execute<{ domain_id: string; tenant_id: string }[]>(
      `SELECT domain_id, tenant_id FROM custom_domain_index WHERE hostname = ? LIMIT 20`,
      [host],
    ),
  );
  for (const c of candidates) {
    const tenantID = toPublicId("tenant", c.tenant_id);
    const [hit] = await withTenant(orm, { tenantID }, (em) =>
      em.execute<{ id: string }[]>(
        `SELECT id FROM custom_domains WHERE id = ? AND status = 'verified' AND purpose = 'console'`,
        [c.domain_id],
      ),
    );
    if (hit) return tenantID;
  }
  return null;
}

/**
 * The academy a verified console custom domain belongs to, for identity's custom-domain sign-in
 * (ADR-0014 §4). Null when the host isn't one.
 */
export const customHostTenant = api(
  { expose: false, method: "POST", path: "/internal/tenancy/custom-host-tenant" },
  async (req: { host: string }): Promise<{ tenantId: string | null }> =>
    guard(async () => ({ tenantId: await tenantByCustomHost(req.host) })),
);

/**
 * Background re-check (cron, every 10 min): each domain added in the last 72 hours that isn't
 * live yet. System runs are not audited per check — the owner's own "Check DNS" is.
 */
export const sweepCustomDomains = api(
  { expose: false, method: "POST", path: "/internal/tenancy/custom-domains/sweep" },
  async (): Promise<{ checked: number }> =>
    guard(async () => {
      const orm = await getOrm();
      const due = await withGlobal(orm, (em) =>
        em.execute<{ domain_id: string; tenant_id: string }[]>(
          `SELECT domain_id, tenant_id FROM custom_domain_index
            WHERE created_at > now() - make_interval(hours => ?) ORDER BY created_at LIMIT 500`,
          [RECHECK_HOURS],
        ),
      );
      const deps = liveDeps();
      let checked = 0;
      for (const d of due) {
        const tenant = { tenantID: toPublicId("tenant", d.tenant_id) };
        try {
          const [row] = await withTenant(orm, tenant, (em) =>
            em.execute<{ live_at: Date | null }[]>(
              `SELECT live_at FROM custom_domains WHERE id = ?`,
              [d.domain_id],
            ),
          );
          if (!row || row.live_at) continue;
          await refreshDomain(tenant, d.domain_id, deps);
          checked++;
        } catch (e) {
          // One stuck domain (or a host another workspace verified) never stops the sweep.
          warn("tenancy: custom domain re-check failed", {
            error: e instanceof Error ? e.name : "unknown",
          });
        }
      }
      return { checked };
    }),
);
