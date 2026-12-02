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
import { iam, identity } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, requirePermission, tenantCaller } from "#lib/authz";
import { envConfig } from "#lib/env-config";
import { coded, guard, withCode } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { hit, type RateLimitRule } from "#lib/rate-limit";
import { hasAddOn } from "../../add/actions/add-ons.action";
import { authAs } from "#lib/synthetic-auth";
import { recordAudit } from "../functions/audit-publish.function";
import { platformInteger } from "../functions/platform-settings.function";
import { idempotencyStore, signupCounters } from "../../../infra/cache";
import { customHostnames, type CustomHostnames } from "../services/cloudflare.service";
import { customDomainRemoved } from "../../../infra/topics";
import { getOrm } from "../../../database/orm";
import { mailDomainNotice, maskAddress } from "../../domain/services/domain-notices.service";
import { planOf } from "./plans.action";
import { callerName } from "./caller-name";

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
 * every domain that isn't live yet every 5 minutes for 14 days, then pauses until the owner presses
 * "Check now" (which starts another 14 days). New apex domains (`example.com`) are refused in v1 —
 * they need CNAME flattening at the customer's DNS host.
 *
 * A LIVE domain is checked once a day (`domain-health.ts`, boards EditorDomain and EditorHubDomain
 * "Status afterwards"): DNS records and certificate. A changed record or a failing certificate
 * "needs attention": the people who manage it are emailed, the domain keeps serving for 7 days
 * (`grace_until`), and if the problem is still there it goes back to Added and visitors see the
 * academy's free address. The board's "Send these steps by email" is
 * `POST /tenancy/domains/:domainId/email-steps` (domain-notices.ts).
 */

export const MAX_DOMAINS = 5;
const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
/** Hosts that are ours: an academy can't claim them (figentra.com is not served by us). */
const OWN_SUFFIXES = ["academorix.com", "academorix.app", "academorix.dev"];
/** How often, and for how long, a domain that isn't live yet is re-checked in the background. */
export const CHECK_EVERY_MINUTES = 5;
export const WATCH_DAYS = 14;
/** How long a live domain that needs attention keeps serving before it goes back to Added. */
export const GRACE_DAYS = 7;
/** The platform settings `tenancy.domains.watchDays` (default 14, 7 to 30) and `graceDays` (default 7, 1 to 14). */
export const watchDays = () =>
  platformInteger("tenancy.domains.watchDays", WATCH_DAYS, { min: 7, max: 30 });
export const graceDays = () =>
  platformInteger("tenancy.domains.graceDays", GRACE_DAYS, { min: 1, max: 14 });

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
/**
 * What a domain serves: the academy's console (ADR-0014), its public website (ADR-0021) or its
 * organisation's hub page (`hub`, sites revamp; managed by org-site-hub-domains.ts, never by the
 * academy's own Settings → Domains).
 */
export type DomainPurpose = "console" | "website" | "hub";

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
  /** The name of the member who added it, as it was then ("Added … by Mariam Saleh"). */
  createdByName: string | null;
  /** The member who added it erased their account: the name is gone, the id stays (finding 48 list). */
  addedByFormerMember: boolean;
  /** What the last check found at the routing name when it points elsewhere ("parking.registrar.example"). */
  foundCname: string | null;
  /** When the certificate ends (ISO), once it is issued. */
  certificateValidUntil: string | null;
  /** A hub's main address: the free address forwards to it once it is live. */
  isMain: boolean;
  /** Not live yet: how often the background check runs, until when, and whether it is paused. */
  checkEveryMinutes: number;
  checkingUntil: string | null;
  checkingPaused: boolean;
  /** The daily check of a live domain; null until the first. */
  health: DomainHealthView | null;
}

/** The daily check of a live domain (board "Status afterwards"). */
export interface DomainHealthView {
  status: "healthy" | "attention";
  checkedAt: string;
  /** `found` records, or what is wrong with them. */
  dns: "found" | "changed" | "missing";
  /** The value at the routing name when it changed. */
  foundCname: string | null;
  certificate: "valid" | "failed";
  /** The domain keeps serving until then; null when healthy. */
  opensUntil: string | null;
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

export interface DomainRow {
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
  created_by: string | null;
  created_by_name: string | null;
  found_cname: string | null;
  certificate_valid_until: Date | null;
  is_main: boolean;
  health: "healthy" | "attention" | null;
  health_checked_at: Date | null;
  health_problem: DomainProblem | "certificate_failed" | null;
  health_found: string | null;
  attention_since: Date | null;
  grace_until: Date | null;
  live_notified_at: Date | null;
  attention_notified_at: Date | null;
  /** First day of the current run of unknown daily looks (migration 64); null after a look that answered. */
  health_unknown_since: Date | null;
  /** The background check runs until then (custom_domain_index). */
  watch_until: Date | null;
}

const iso = (d: Date | null) => (d ? new Date(d).toISOString() : null);
export const txtNameOf = (host: string) => `_academorix.${host}`;
export const txtValueOf = (token: string) => `academorix-verify=${token}`;

export function stageOf(
  r: Pick<DomainRow, "status" | "certificate_issued_at" | "live_at">,
): DomainStage {
  if (r.status !== "verified") return "added";
  if (r.live_at) return "live";
  return r.certificate_issued_at ? "certificate_issued" : "dns_verified";
}

/** The two records, each verified once the check got past it (ownership first, then routing). */
export function recordsOf(
  r: Pick<DomainRow, "hostname" | "verification_token" | "status" | "last_problem">,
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

export const domainView = (
  r: DomainRow,
  target = envConfig().customDomainTarget,
): CustomDomainView => ({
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
  createdByName: r.created_by_name ?? null,
  addedByFormerMember: !r.created_by_name && !!r.created_by,
  foundCname: r.status === "verified" ? null : (r.found_cname ?? null),
  certificateValidUntil: iso(r.certificate_valid_until ?? null),
  isMain: r.is_main === true,
  checkEveryMinutes: CHECK_EVERY_MINUTES,
  checkingUntil: r.live_at ? null : iso(r.watch_until ?? null),
  checkingPaused: !r.live_at && !!r.watch_until && new Date(r.watch_until).getTime() <= Date.now(),
  health: healthOf(r),
});

/** The daily check as the screens show it; null while the domain is not live or never checked. */
export function healthOf(
  r: Pick<
    DomainRow,
    "live_at" | "health" | "health_checked_at" | "health_problem" | "health_found" | "grace_until"
  >,
): DomainHealthView | null {
  if (!r.live_at || !r.health || !r.health_checked_at) return null;
  const certificateFailed = r.health_problem === "certificate_failed";
  return {
    status: r.health,
    checkedAt: new Date(r.health_checked_at).toISOString(),
    dns:
      r.health === "healthy" || certificateFailed
        ? "found"
        : r.health_found
          ? "changed"
          : "missing",
    foundCname: r.health === "attention" && !certificateFailed ? (r.health_found ?? null) : null,
    certificate: certificateFailed ? "failed" : "valid",
    opensUntil: r.health === "attention" ? iso(r.grace_until ?? null) : null,
  };
}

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

/**
 * The resolver could not answer (a server failure, a timeout): the record's state is UNKNOWN. A check
 * that meets it writes nothing and tells nobody; only a real "no such record" counts as missing.
 */
export class DnsLookupUnknown extends Error {
  constructor(readonly code: string) {
    super(`dns lookup failed: ${code}`);
    this.name = "DnsLookupUnknown";
  }
}

const none = (e: unknown) => {
  const code = (e as { code?: string }).code;
  if (code === "ENODATA" || code === "ENOTFOUND") return [] as string[];
  if (
    code === "ESERVFAIL" ||
    code === "ETIMEOUT" ||
    code === "ECONNREFUSED" ||
    code === "EAI_AGAIN"
  )
    throw new DnsLookupUnknown(code);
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

/** What a check found: the problem (null = verified) and the value at the routing name when it points elsewhere. */
export interface DomainInspection {
  problem: DomainProblem | null;
  /** The CNAME target found at the routing name ("parking.registrar.example"), when there is one and it is not ours. */
  foundCname: string | null;
}

const strip = (n: string) => n.toLowerCase().replace(/\.$/, "");

/** What stops `host` from verifying, and what is found at its routing name: ownership first, then routing. */
export async function inspectDomain(
  host: string,
  token: string,
  target: string,
  resolver: Resolver,
): Promise<DomainInspection> {
  const txt = await resolver.txt(txtNameOf(host));
  if (!txt.length) return { problem: "txt_missing", foundCname: null };
  if (!txt.some((v) => v.trim() === txtValueOf(token)))
    return { problem: "txt_mismatch", foundCname: null };
  const cnames = await resolver.cname(host);
  if (cnames.some((c) => strip(c) === strip(target))) return { problem: null, foundCname: null };
  // An apex can't hold a CNAME; a flattened record answers the target's own addresses.
  const [mine, theirs] = await Promise.all([resolver.addresses(host), resolver.addresses(target)]);
  if (mine.length && mine.every((ip) => theirs.includes(ip)))
    return { problem: null, foundCname: null };
  return { problem: "not_routed", foundCname: cnames[0] ? strip(cnames[0]) : null };
}

/** What stops `host` from verifying (null = verified): ownership first, then routing. */
export async function checkDomain(
  host: string,
  token: string,
  target: string,
  resolver: Resolver,
): Promise<DomainProblem | null> {
  return (await inspectDomain(host, token, target, resolver)).problem;
}

const rootOf = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? null;

function manager() {
  const a = tenantCaller();
  requirePermission(a, "settings.tenant.edit", rootOf(a));
  return a;
}

/** The CNAME a domain of this purpose must point at (a website and a hub page are both sites). */
export const targetOf = (purpose: DomainPurpose) =>
  purpose === "console" ? envConfig().customDomainTarget : envConfig().sites.domainTarget;

export const DOMAIN_SELECT = `SELECT id, hostname, purpose, verification_token, status, last_problem, last_checked_at,
  verified_at, created_at, cf_hostname_id, cf_error, certificate_issued_at, live_at,
  created_by::text AS created_by, created_by_name, found_cname, certificate_valid_until, is_main,
  health, health_checked_at, health_problem, health_found, attention_since, grace_until,
  live_notified_at, attention_notified_at, health_unknown_since,
  (SELECT i.watch_until FROM custom_domain_index i WHERE i.domain_id = custom_domains.id) AS watch_until
  FROM custom_domains`;

export function domainUuid(id: string): string {
  try {
    return fromPublicId("customDomain", id);
  } catch {
    throw coded.notFound("tenancy_domain_not_found", "domain not found");
  }
}

/** What Cloudflare says about a DNS-verified host; null = unknown (not configured, or failed). */
export interface Certificate {
  cfHostnameId: string | null;
  issued: boolean | null;
  live: boolean | null;
  error: string | null;
  validUntil: string | null;
}

export async function certificateOf(
  row: DomainRow,
  cf: CustomHostnames | null,
  /** `create: false` (the daily check): only read what Cloudflare already holds, never order a certificate. */
  opts: { create?: boolean } = {},
): Promise<Certificate> {
  const keep = {
    cfHostnameId: row.cf_hostname_id,
    issued: null,
    live: null,
    error: row.cf_error,
    validUntil: iso(row.certificate_valid_until ?? null),
  };
  if (!cf) return keep;
  try {
    const known = row.cf_hostname_id ? await cf.get(row.cf_hostname_id) : null;
    // A hostname Cloudflare no longer has is not ordered again here: a new one would lose its id
    // and could block another academy's real domain on that host (the daily check only reads).
    if (!known && opts.create === false) return keep;
    const h = known ?? (await cf.create(row.hostname));
    const issued = h.sslStatus === "active";
    return {
      cfHostnameId: h.id,
      issued,
      live: issued && h.status === "active",
      error: h.error,
      validUntil: h.validUntil ?? iso(row.certificate_valid_until ?? null),
    };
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

/**
 * A console domain that stops serving ends the sessions signed in on its host: a host whose records
 * are gone is what a lapsed domain taken over by someone else looks like, and the browser would hand
 * it the session cookie. Identity revokes them on this event (the same one a removal publishes).
 */
export async function endSessionsOnHost(tenantId: string, hostname: string): Promise<void> {
  await customDomainRemoved.publish({
    version: 1,
    tenantId,
    hostname,
    occurredAt: new Date().toISOString(),
  });
}

export const liveDeps = (): RefreshDeps => ({
  resolver: systemResolver,
  cloudflare: customHostnames(),
  target: envConfig().customDomainTarget,
});

/**
 * Check one domain's DNS and, once verified, its Cloudflare certificate; store what was found.
 * Answers the row before and after, or null when the tenant holds no such domain. A unique
 * violation (another workspace verified the host first) propagates as Postgres 23505.
 * `manual` (the owner pressed Check now / Check again / Try again) starts another 14 days of
 * background checks.
 */
export async function refreshDomain(
  tenant: { tenantID: string },
  uuid: string,
  deps: RefreshDeps = liveDeps(),
  opts: { manual?: boolean } = {},
): Promise<{ before: DomainRow; after: DomainRow } | null> {
  const orm = await getOrm();
  const tenantUuid = fromPublicId("tenant", tenant.tenantID);
  const one = (em: EntityManager) =>
    em.execute<DomainRow[]>(`${DOMAIN_SELECT} WHERE id = ? AND tenant_id = ?::uuid`, [
      uuid,
      tenantUuid,
    ]);
  const [before] = await withTenant(orm, tenant, one);
  if (!before) return null;
  let inspected: DomainInspection;
  try {
    inspected = await inspectDomain(
      before.hostname,
      before.verification_token,
      before.purpose === "console" ? deps.target : targetOf(before.purpose),
      deps.resolver,
    );
  } catch (e) {
    // The resolver could not answer (SERVFAIL, timeout): nothing is known, nothing is written.
    if (e instanceof DnsLookupUnknown) return { before, after: before };
    throw e;
  }
  const { problem: found, foundCname } = inspected;
  let problem: DomainProblem | null = found;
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
  const cert: Certificate = problem
    ? {
        cfHostnameId: before.cf_hostname_id,
        issued: null,
        live: false,
        error: before.cf_error,
        validUntil: iso(before.certificate_valid_until ?? null),
      }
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
         cf_hostname_id = ?, cf_error = ?, certificate_issued_at = ?, live_at = ?,
         found_cname = ?, certificate_valid_until = ?,
         -- a domain that serves again is no longer waiting on its daily check's problem
         health = CASE WHEN ? = 'verified' THEN health ELSE NULL END,
         -- a domain that goes back to pending forgets its grace days: it gets the full 7 next time
         attention_since = CASE WHEN ? = 'verified' THEN attention_since ELSE NULL END,
         grace_until = CASE WHEN ? = 'verified' THEN grace_until ELSE NULL END,
         attention_notified_at = CASE WHEN ? = 'verified' THEN attention_notified_at ELSE NULL END
       WHERE id = ? AND tenant_id = ?::uuid`,
      [
        status,
        problem,
        status,
        cert.cfHostnameId,
        cert.error,
        stamp(cert.issued, before.certificate_issued_at),
        stamp(cert.live, before.live_at),
        foundCname,
        cert.validUntil,
        status,
        status,
        status,
        status,
        uuid,
        tenantUuid,
      ],
    );
    // The daily health sweep's due-row marker: a live domain is due (now, once, when it goes live);
    // anything else is not (finding 87, migration 62).
    await em.execute(
      `UPDATE custom_domain_index SET health_due_at = CASE WHEN ? THEN COALESCE(health_due_at, now()) ELSE NULL END
        WHERE domain_id = ?`,
      [status === "verified" && stamp(cert.live, before.live_at) != null, uuid],
    );
    if (opts.manual)
      await em.execute(
        `UPDATE custom_domain_index SET watch_until = now() + make_interval(days => ?) WHERE domain_id = ?`,
        [await watchDays(), uuid],
      );
    return one(em);
  });
  // A console domain that stopped serving ends the sessions on its host (SI11).
  if (before.purpose === "console" && before.status === "verified" && after!.status === "pending")
    await endSessionsOnHost(tenant.tenantID, before.hostname);
  return { before, after: after! };
}

/** A hostname an academy or a hub may add (a subdomain it owns), or the field error. */
export function addableHostname(input: string | undefined): string {
  const hostname = normaliseHostname(input ?? "");
  if (!hostname)
    throw withCode(
      APIError.invalidArgument("Enter a domain you own, like portal.youracademy.com").withDetails({
        fields: [{ field: "hostname", message: "invalid" }],
      }),
      "tenancy_enter_domain_you_own_like_portal",
    );
  if (isApexHostname(hostname))
    throw withCode(
      APIError.invalidArgument(
        "Use a subdomain, like portal.youracademy.com — a bare domain can't point to Academorix",
      ).withDetails({ fields: [{ field: "hostname", message: "apex" }] }),
      "tenancy_use_subdomain_like_portal_youracademy_com",
    );
  return hostname;
}

/** Hub domains per organisation (its hub page has one address; a second one is for a move). */
export const MAX_HUB_DOMAINS = 2;

/**
 * Add a pending hostname in the academy `em` is in (RLS) and index it: the limit, the duplicate
 * refusal and the global index row, as every purpose does. The caller checked who may add it and
 * whether the plan or add-on allows it. A hub domain names its organisation.
 */
export async function insertDomain(
  em: EntityManager,
  a: Pick<AuthData, "tenantID" | "userID" | "actorLabel"> & { tenantID: string },
  input: {
    hostname: string;
    purpose: DomainPurpose;
    hubAccountId?: string | null;
    /** A hub's main address: the free address forwards to it once it is live. */
    main?: boolean;
  },
): Promise<DomainRow> {
  const id = uuidv7();
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  const hub = input.purpose === "hub" ? (input.hubAccountId ?? null) : null;
  const [count] = hub
    ? await em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM custom_domains
          WHERE tenant_id = ?::uuid AND purpose = 'hub' AND hub_account_id = ?::uuid`,
        [tenantUuid, hub],
      )
    : await em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM custom_domains WHERE tenant_id = ?::uuid AND purpose <> 'hub'`,
        [tenantUuid],
      );
  const max = hub ? MAX_HUB_DOMAINS : MAX_DOMAINS;
  if ((count?.n ?? 0) >= max)
    throw coded.failedPrecondition(
      "tenancy_academy_can_connect_domains_remove",
      hub
        ? `A hub can have ${max} domains. Remove one first.`
        : `An academy can connect ${max} domains. Remove one first.`,
    );
  // "Added … by <name>": AuthData carries ids only (ACA-2952), so the name is read from identity.
  const createdByName = (await callerName(a)).trim().slice(0, 120) || null;
  try {
    await em.execute(
      `INSERT INTO custom_domains (id, tenant_id, hostname, purpose, verification_token,
         status, created_by, created_by_name, hub_account_id, is_main)
       VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?,
         'pending', ?, ?, ?::uuid, ?)`,
      [
        id,
        input.hostname,
        input.purpose,
        randomBytes(16).toString("hex"),
        fromPublicId("user", a.userID),
        createdByName,
        hub,
        hub !== null && input.main === true,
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
    `INSERT INTO custom_domain_index (domain_id, tenant_id, hostname, watch_until)
     VALUES (?, ?, ?, now() + make_interval(days => ?))`,
    [id, tenantUuid, input.hostname, await watchDays()],
  );
  const [r] = await em.execute<DomainRow[]>(
    `${DOMAIN_SELECT} WHERE id = ? AND tenant_id = ?::uuid`,
    [id, tenantUuid],
  );
  return r!;
}

/** The purpose of one of the academy's domains, or null when it holds no such row. */
export async function domainPurposeOf(
  tenant: { tenantID: string },
  uuid: string,
): Promise<{ purpose: DomainPurpose; hubAccountId: string | null } | null> {
  const [r] = await withTenant(await getOrm(), tenant, (em) =>
    em.execute<{ purpose: DomainPurpose; hub_account_id: string | null }[]>(
      `SELECT purpose, hub_account_id::text AS hub_account_id FROM custom_domains
        WHERE id = ? AND tenant_id = ?::uuid`,
      [uuid, fromPublicId("tenant", tenant.tenantID)],
    ),
  );
  return r ? { purpose: r.purpose, hubAccountId: r.hub_account_id } : null;
}

/** `GET /tenancy/domains` */
export const customDomains = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/domains" },
  async (): Promise<CustomDomainList> =>
    guard(async () => {
      const a = tenantCaller();
      const canManage = can(a, "settings.tenant.edit", rootOf(a));
      const target = envConfig().customDomainTarget;
      const siteTarget = envConfig().sites.domainTarget;
      const certificatesConfigured = customHostnames() !== null;
      if (!canManage) return { domains: [], target, siteTarget, certificatesConfigured, canManage };
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<DomainRow[]>(
          `${DOMAIN_SELECT} WHERE tenant_id = ?::uuid AND purpose <> 'hub' ORDER BY created_at`,
          [fromPublicId("tenant", a.tenantID)],
        ),
      );
      return {
        domains: rows.map((r) => domainView(r, r.purpose === "console" ? target : siteTarget)),
        target,
        siteTarget,
        certificatesConfigured,
        canManage,
      };
    }),
);

/** `POST /tenancy/domains` — add a hostname; it stays pending until its records check out. */
export const addCustomDomain = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/tenancy/domains" },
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
      const hostname = addableHostname(req.hostname);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "addCustomDomain",
          key: req.idempotencyKey,
        },
        async () => {
          // The own-domain add-on (AED 29 a month, owner 15 Nov: on every plan), or until every plan
          // prices it a plan that includes it (`customDomains`): same rule as a hub's own domain.
          // Read before the plan's transaction; any doubt reads as not running (fails closed).
          const addOn = await hasAddOn(a.tenantID, "own_domain");
          const row = await withTenant(await getOrm(), a, async (em) => {
            const state = await planOf(em);
            // A trial has no card on file yet: the academy works on its academorix.com address
            // until it chooses a plan (pricing review 2026-11-14), then own domains open up.
            if (state?.status === "trialing")
              throw coded.failedPrecondition(
                "tenancy_custom_domain_after_trial",
                "Your own domain can be connected once you choose a plan. During the free trial your academy uses its academorix.com address.",
              );
            const refusal = ownDomainRefusal(state?.plan ?? null, addOn);
            if (refusal) throw refusal;
            return insertDomain(em, a, { hostname, purpose });
          });
          await recordAudit(a, a.tenantID, {
            action: "custom_domain.added",
            scopePath: rootOf(a) ?? "root",
            target: {
              type: "custom_domain",
              id: toPublicId("customDomain", row.id),
              label: hostname,
            },
            idempotencyKey: req.idempotencyKey,
          });
          return domainView(row);
        },
      );
    }),
);

/** The records of a row as the mail lists them. */
export const mailRecords = (r: DomainRow, target: string) =>
  recordsOf(r, target).map(({ type, name, value }) => ({ type, name, value }));

/**
 * How long after going live the 5-minute sweep keeps retrying a "it is live" mail that reached nobody.
 * Later the mail is only retried by the owner's own Check (a skipped provider, a bounced address or an
 * erased creator would otherwise be tried on every run for the whole 14-day watch). A policy value:
 * recommended as a setting (default 24 hours); not a setting key yet.
 */
export const LIVE_MAIL_RETRY_HOURS = 24;

/** True while a live domain's unsent "it is live" mail is still worth a sweep's retry (pure). */
export const liveMailRetryOpen = (liveAt: Date | string, now: Date = new Date()): boolean =>
  now.getTime() - new Date(liveAt).getTime() < LIVE_MAIL_RETRY_HOURS * 3_600_000;

/**
 * Once, when a domain first goes live: tell the person who added it and the person who pressed
 * Check ("We email you and Mariam Saleh when it is live"). `live_notified_at` is the once, and it
 * is stamped only after the mail reached an address: a send that reached nobody (mail down, no
 * address, a refusal) leaves it empty, so the next Check or sweep tries again. Two runs at once
 * cannot double the mail: the provider call carries one idempotency key per domain and address.
 */
export async function noticeIfLive(
  tenant: { tenantID: string },
  after: DomainRow,
  target: string,
  alsoUserId?: string | null,
): Promise<void> {
  if (!after.live_at || after.live_notified_at) return;
  const sent = await mailDomainNotice(
    "live",
    tenant.tenantID,
    { hostname: after.hostname, purpose: after.purpose, records: mailRecords(after, target) },
    {
      userIds: [
        after.created_by ? toPublicId("user", after.created_by) : "",
        alsoUserId ?? "",
      ].filter(Boolean),
    },
    `live:${after.id}`,
  );
  if (!sent.length) return;
  await withTenant(await getOrm(), tenant, (em) =>
    em.execute(
      `UPDATE custom_domains SET live_notified_at = now()
        WHERE id = ? AND tenant_id = ?::uuid AND live_notified_at IS NULL`,
      [after.id, fromPublicId("tenant", tenant.tenantID)],
    ),
  );
}

/** Steps mails per academy: the board button is for an IT person, not a mail loop. */
const STEPS_LIMIT = {
  bucket: "domain-steps-mail",
  max: 10,
  windowMs: 60 * 60_000,
} as const satisfies RateLimitRule;

/**
 * The permission whose holders may be sent the steps: the one a manager needs to open the
 * Domains page (`manager()` above). An active holder is staff of the academy with a live role.
 */
const STEPS_RECIPIENT_PERMISSION = "settings.tenant.edit";

/** Pure: whether a typed address is one of the allowed ones (case-insensitive, trimmed). */
export function stepsRecipientAllowed(typed: string, allowed: readonly string[]): boolean {
  const want = typed.trim().toLowerCase();
  return !!want && allowed.some((x) => x.trim().toLowerCase() === want);
}

/**
 * The addresses the steps may go to: the signed-in member's own, and those of the academy's
 * people who hold `settings.tenant.edit` now (iam resolves roles, custom roles and direct
 * grants, active ones only). Read per send from identity, never stored; the client's string is
 * only compared against these. If they cannot be read the answer is "none" (fail closed).
 */
async function allowedStepsAddresses(a: AuthData & { tenantID: string }): Promise<string[]> {
  try {
    const { userIds } = await iam.effectiveHolders(
      { permission: STEPS_RECIPIENT_PERMISSION },
      { authData: authAs({ tenantID: a.tenantID, name: "Domain steps" }) },
    );
    const { users } = await identity.userDirectory({
      userIds: [...new Set([a.userID, ...userIds])],
    });
    return users.map((u) => u.email).filter(Boolean);
  } catch (e) {
    warn("tenancy: steps recipients not read", {
      error: e instanceof Error ? e.constructor.name : "error",
    });
    return [];
  }
}

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

/** `POST /tenancy/domains/:domainId/email-steps` — "Send these steps by email". */
export const emailDomainSteps = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/tenancy/domains/:domainId/email-steps",
  },
  async (req: {
    domainId: string;
    idempotencyKey: Header<"Idempotency-Key">;
    /**
     * Another address (the person who runs the DNS); default: the caller's own. It must be the
     * caller's own or a staff member's of this academy (`tenancy_steps_address_not_allowed`).
     */
    to?: string;
  }): Promise<{ sentTo: string }> =>
    guard(async () => {
      const a = manager();
      const uuid = domainUuid(req.domainId);
      if ((await domainPurposeOf(a, uuid))?.purpose === "hub")
        throw coded.notFound("tenancy_domain_not_found", "domain not found");
      return sendSteps(a, uuid, req.to, req.idempotencyKey);
    }),
);

/** The steps mail for one of the academy's domain rows (shared with the hub's endpoint). */
export async function sendSteps(
  a: AuthData & { tenantID: string },
  uuid: string,
  to: string | undefined,
  idempotencyKey: string,
): Promise<{ sentTo: string }> {
  const typed = (to ?? "").trim();
  if (typed && !EMAIL.test(typed))
    throw withCode(
      APIError.invalidArgument("Enter an email address").withDetails({
        fields: [{ field: "to", message: "invalid" }],
      }),
      "tenancy_enter_email_address",
    );
  // Never a mail relay: only the caller's own address or an academy staff member's.
  if (typed && !stepsRecipientAllowed(typed, await allowedStepsAddresses(a)))
    throw withCode(
      APIError.invalidArgument(
        "Send the steps to your own address or to a staff member of this academy",
      ).withDetails({ fields: [{ field: "to", message: "not_allowed" }] }),
      "tenancy_steps_address_not_allowed",
    );
  return idempotent(
    idempotencyStore,
    {
      tenant: a.tenantID,
      actor: idempotencyActor(a),
      op: `emailDomainSteps:${uuid}`,
      key: idempotencyKey,
    },
    async () => {
      await hit(signupCounters, STEPS_LIMIT, a.tenantID);
      const [row] = await withTenant(await getOrm(), a, (em) =>
        em.execute<DomainRow[]>(`${DOMAIN_SELECT} WHERE id = ? AND tenant_id = ?::uuid`, [
          uuid,
          fromPublicId("tenant", a.tenantID),
        ]),
      );
      if (!row) throw coded.notFound("tenancy_domain_not_found", "domain not found");
      const target =
        row.purpose === "console" ? envConfig().customDomainTarget : targetOf(row.purpose);
      const sent = await mailDomainNotice(
        "steps",
        a.tenantID,
        { hostname: row.hostname, purpose: row.purpose, records: mailRecords(row, target) },
        typed ? { emails: [typed] } : { userIds: [a.userID] },
        `steps:${idempotencyKey}`,
      );
      if (!sent.length)
        throw withCode(
          APIError.unavailable("The email could not be sent. Try again."),
          "tenancy_steps_not_sent",
        );
      return { sentTo: maskAddress(sent[0]!) };
    },
  );
}

/** `PUT /tenancy/domains/:domainId/verify` — check the DNS records (and certificate) now. */
export const verifyCustomDomain = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/tenancy/domains/:domainId/verify",
  },
  async (req: {
    domainId: string;
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<CustomDomainView> =>
    guard(async () => {
      const a = manager();
      const uuid = domainUuid(req.domainId);
      // A hub's domain is the organisation's to check (org-site-hub-domains.ts).
      if ((await domainPurposeOf(a, uuid))?.purpose === "hub")
        throw coded.notFound("tenancy_domain_not_found", "domain not found");
      let result: Awaited<ReturnType<typeof refreshDomain>>;
      try {
        result = await refreshDomain(a, uuid, undefined, { manual: true });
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
      await noticeIfLive(a, after, targetOf(after.purpose), a.userID);
      return domainView(after);
    }),
);

/** `DELETE /tenancy/domains/:domainId` — the hostname is free for its owner to add again. */
export const removeCustomDomain = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/tenancy/domains/:domainId",
  },
  async (req: {
    domainId: string;
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<{ removed: boolean }> =>
    guard(async () => {
      const a = manager();
      const uuid = domainUuid(req.domainId);
      if ((await domainPurposeOf(a, uuid))?.purpose === "hub") return { removed: false };
      return { removed: await deleteDomain(a, uuid, req.domainId, req.idempotencyKey) };
    }),
);

/**
 * Remove one of the academy's domains: Cloudflare first (a failure leaves the row, so the owner
 * can retry), then the row and its index entry; audited; identity signs out the sessions on it.
 */
export async function deleteDomain(
  a: AuthData & { tenantID: string },
  uuid: string,
  publicId: string,
  idempotencyKey: string,
): Promise<boolean> {
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  const orm = await getOrm();
  const [current] = await withTenant(orm, a, (em) =>
    em.execute<Pick<DomainRow, "cf_hostname_id">[]>(
      `SELECT cf_hostname_id FROM custom_domains WHERE id = ? AND tenant_id = ?::uuid`,
      [uuid, tenantUuid],
    ),
  );
  if (!current) return false;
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
  if (!gone.length) return false;
  await recordAudit(a, a.tenantID, {
    action: "custom_domain.removed",
    scopePath: rootOf(a) ?? "root",
    target: { type: "custom_domain", id: publicId, label: gone[0]!.hostname },
    idempotencyKey,
  });
  // identity revokes the sessions signed in on this host.
  await customDomainRemoved.publish({
    version: 1,
    tenantId: a.tenantID,
    hostname: gone[0]!.hostname,
    occurredAt: new Date().toISOString(),
  });
  return true;
}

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
    const [found] = await withTenant(orm, { tenantID }, (em) =>
      em.execute<{ id: string }[]>(
        `SELECT id FROM custom_domains WHERE id = ? AND status = 'verified' AND purpose = 'console'`,
        [c.domain_id],
      ),
    );
    if (found) return tenantID;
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
 * Background re-check (cron, every 5 min): each domain that isn't live yet and whose watch window
 * is open (14 days from the add or from the owner's last "Check now"; then it pauses until the
 * owner presses it). System runs are not audited per check; the owner's own "Check now" is. A
 * domain that goes live by itself mails the person who added it, once.
 */
export const sweepCustomDomains = api(
  { expose: false, method: "POST", path: "/internal/tenancy/custom-domains/sweep" },
  async (): Promise<{ checked: number }> =>
    guard(async () => {
      const orm = await getOrm();
      const due = await withGlobal(orm, (em) =>
        em.execute<{ domain_id: string; tenant_id: string }[]>(
          `SELECT domain_id, tenant_id FROM custom_domain_index
            WHERE watch_until > now() ORDER BY created_at LIMIT 500`,
        ),
      );
      const deps = liveDeps();
      let checked = 0;
      for (const d of due) {
        const tenant = { tenantID: toPublicId("tenant", d.tenant_id) };
        try {
          const [row] = await withTenant(orm, tenant, (em) =>
            em.execute<{ live_at: Date | null; live_notified_at: Date | null }[]>(
              `SELECT live_at, live_notified_at FROM custom_domains WHERE id = ?`,
              [d.domain_id],
            ),
          );
          if (!row) continue;
          if (row.live_at) {
            // Live already: nothing to check, but a "it is live" mail that reached nobody is retried,
            // for LIVE_MAIL_RETRY_HOURS after it went live (then only the owner's Check retries it).
            if (row.live_notified_at || !liveMailRetryOpen(row.live_at)) continue;
            const [live] = await withTenant(orm, tenant, (em) =>
              em.execute<DomainRow[]>(`${DOMAIN_SELECT} WHERE id = ?`, [d.domain_id]),
            );
            if (live)
              await noticeIfLive(
                tenant,
                live,
                live.purpose === "console" ? deps.target : targetOf(live.purpose),
              );
            checked++;
            continue;
          }
          const result = await refreshDomain(tenant, d.domain_id, deps);
          if (result)
            await noticeIfLive(
              tenant,
              result.after,
              result.after.purpose === "console" ? deps.target : targetOf(result.after.purpose),
            );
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
