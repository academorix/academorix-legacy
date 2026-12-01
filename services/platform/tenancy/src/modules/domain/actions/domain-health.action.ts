import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { guard } from "#lib/errors";
import {
  certificateOf,
  DnsLookupUnknown,
  DOMAIN_SELECT,
  endSessionsOnHost,
  GRACE_DAYS,
  graceDays,
  inspectDomain,
  liveDeps,
  mailRecords,
  targetOf,
  watchDays,
  type Certificate,
  type DomainInspection,
  type DomainRow,
  type RefreshDeps,
} from "../../tenancy/actions/domains.action";
import { domainNoticeRecipients, mailDomainNotice } from "../services/domain-notices.service";
import { recordSystemAudit } from "../../tenancy/functions/audit-publish.function";
import { getOrm } from "../../../database/orm";
import { platformInteger } from "../../tenancy/functions/platform-settings.function";

/*
 * The daily check of a LIVE custom domain (boards EditorDomain, EditorHubDomain "Status afterwards").
 * DNS (the ownership TXT and the routing CNAME) and the certificate are looked at once a day; the
 * result is on the row (`health`, `health_checked_at`) for the screens: "Checked every day · last
 * check 15 Nov 2026, 06:00 · Healthy", or "Needs attention" with what was found.
 *
 *   healthy      the row says so; an earlier problem is forgotten
 *   attention    first day: the people who manage it are emailed (once) and the domain keeps serving
 *                for GRACE_DAYS ("still opens until 28 Nov"); `grace_until` is that day
 *   past grace   the problem is still there: the domain goes back to Added (status pending, not
 *                live), visitors see the academy's free address, the 14-day background watch
 *                starts again and the owner's "Check now" brings it back
 *
 * Not audited per check (a system run); the demotion is logged as a warning without the host's owner
 * and leaves one `custom_domain.taken_out_of_service` audit line (id, host name, reason word).
 */

/** Days in a row of unknown looks after which a host is flagged as not routed (F71). */
export const UNKNOWN_FLAG_DAYS = 3;
/** The platform setting `tenancy.domains.unknownFlagDays` (Ops; default 3, 1 to 14). */
const unknownFlagDays = () =>
  platformInteger("tenancy.domains.unknownFlagDays", UNKNOWN_FLAG_DAYS, { min: 1, max: 14 });

/** What one day's look decided (pure; exported for tests). */
export type HealthDecision =
  /** The resolver could not answer: nothing is known, nothing is written, nobody is told. */
  | { kind: "unknown" }
  | { kind: "healthy" }
  | { kind: "attention_new"; problem: HealthProblem; found: string | null; graceUntil: Date }
  | { kind: "attention_still"; problem: HealthProblem; found: string | null }
  | { kind: "demote"; problem: HealthProblem; found: string | null };

export type HealthProblem =
  | "txt_missing"
  | "txt_mismatch"
  | "not_routed"
  | "taken"
  | "certificate_failed";

export function decideHealth(
  row: Pick<DomainRow, "attention_since" | "grace_until">,
  inspection: DomainInspection,
  cert: Pick<Certificate, "issued">,
  now: Date = new Date(),
  grace: number = GRACE_DAYS,
): HealthDecision {
  const problem: HealthProblem | null =
    inspection.problem ?? (cert.issued === false ? "certificate_failed" : null);
  if (!problem) return { kind: "healthy" };
  const found = inspection.problem ? inspection.foundCname : null;
  if (!row.attention_since)
    return {
      kind: "attention_new",
      problem,
      found,
      graceUntil: new Date(now.getTime() + grace * 86_400_000),
    };
  if (row.grace_until && new Date(row.grace_until).getTime() <= now.getTime())
    return { kind: "demote", problem, found };
  return { kind: "attention_still", problem, found };
}

/** One live domain's daily look: check, store, mail, demote. Answers the decision (for tests). */
export async function checkLiveDomain(
  tenant: { tenantID: string },
  uuid: string,
  deps: RefreshDeps,
  now: Date = new Date(),
): Promise<HealthDecision | null> {
  const orm = await getOrm();
  const tenantUuid = fromPublicId("tenant", tenant.tenantID);
  const [row] = await withTenant(orm, tenant, (em) =>
    em.execute<DomainRow[]>(`${DOMAIN_SELECT} WHERE id = ? AND tenant_id = ?::uuid`, [
      uuid,
      tenantUuid,
    ]),
  );
  if (!row || !row.live_at || row.status !== "verified") return null;
  const target = row.purpose === "console" ? deps.target : targetOf(row.purpose);
  let inspection: DomainInspection;
  try {
    inspection = await inspectDomain(row.hostname, row.verification_token, target, deps.resolver);
  } catch (e) {
    // One SERVFAIL or timeout at 02:00 must not flag every live domain and mail every academy.
    if (!(e instanceof DnsLookupUnknown)) throw e;
    const since = row.health_unknown_since ? new Date(row.health_unknown_since) : now;
    if (now.getTime() - since.getTime() < (await unknownFlagDays()) * 86_400_000) {
      // Not long enough to say anything: remember when the run began and look again tomorrow.
      await withTenant(orm, tenant, async (em) => {
        await em.execute(
          `UPDATE custom_domains SET health_unknown_since = ? WHERE id = ? AND tenant_id = ?::uuid`,
          [since, uuid, tenantUuid],
        );
        await em.execute(`UPDATE custom_domain_index SET health_due_at = ? WHERE domain_id = ?`, [
          nextHealthDue(now),
          uuid,
        ]);
      });
      return { kind: "unknown" };
    }
    // A name that could not be looked up for days in a row is flagged like any other routing problem:
    // the people who manage it are told, and the usual grace days start (then it goes back to Added).
    inspection = { problem: "not_routed", foundCname: null };
  }
  // Only read from Cloudflare, and only when DNS is fine: a certificate question while the records
  // are already wrong adds nothing, and Cloudflare is never asked to create anything here.
  const cert: Certificate = inspection.problem
    ? {
        cfHostnameId: row.cf_hostname_id,
        issued: null,
        live: null,
        error: row.cf_error,
        validUntil: null,
      }
    : await certificateOf(row, deps.cloudflare, { create: false });
  // A certificate Cloudflare could not tell us about (an error, or a hostname it no longer holds) is
  // UNKNOWN, like a DNS failure: nothing is stored, an open problem is not cleared and nobody is told
  // (follow-up 52). Only when the row carries a Cloudflare id and Cloudflare is configured: with it not
  // configured (local runs, tests) an unreadable certificate is the normal state and stays "healthy".
  if (!inspection.problem && cert.issued === null && row.cf_hostname_id && deps.cloudflare)
    return { kind: "unknown" };
  const d = decideHealth(row, inspection, cert, now, await graceDays());
  if (d.kind === "unknown") return d;
  const problem = d.kind === "healthy" ? null : d.problem;
  const found = d.kind === "healthy" ? null : d.found;
  await withTenant(orm, tenant, async (em) => {
    if (d.kind === "demote") {
      await em.execute(
        `UPDATE custom_domains SET status = 'pending', live_at = NULL, verified_at = NULL,
           last_problem = ?, found_cname = ?, health = NULL, health_problem = NULL, health_found = NULL,
           attention_since = NULL, grace_until = NULL, attention_notified_at = NULL,
           live_notified_at = NULL, health_checked_at = ?, last_checked_at = ?,
           health_unknown_since = NULL
         WHERE id = ? AND tenant_id = ?::uuid`,
        [
          problem === "certificate_failed" ? "not_routed" : problem,
          found,
          now,
          now,
          uuid,
          tenantUuid,
        ],
      );
      await em.execute(
        `UPDATE custom_domain_index SET watch_until = ?::timestamptz + make_interval(days => ?),
           health_due_at = NULL WHERE domain_id = ?`,
        [now, await watchDays(), uuid],
      );
      // The host is going out of service: the sessions signed in on a console host end with it (SI11).
      // This goes out AFTER the demotion is written and INSIDE the same transaction (follow-ups 51
      // and 56): if the event cannot be published the demotion rolls back with it, so the domain is
      // still live and still due and tomorrow's look does both again; and the event is never sent for
      // a demotion that failed to write (sessions ended on a host that keeps serving). Only a commit
      // that fails after the event leaves the first state, and that run is repeated the same way.
      if (row.purpose === "console") await endSessionsOnHost(tenant.tenantID, row.hostname);
      return;
    }
    await em.execute(
      `UPDATE custom_domains SET health = ?, health_checked_at = ?, health_problem = ?, health_found = ?,
         certificate_valid_until = ?, cf_error = ?,
         attention_since = ?, grace_until = ?, attention_notified_at = ?, health_unknown_since = NULL
       WHERE id = ? AND tenant_id = ?::uuid`,
      // `attention_notified_at` is only ever kept or cleared here; it is stamped below, after a
      // notice reached an address (a stamp written before the send would mark a mail that never went).
      [
        d.kind === "healthy" ? "healthy" : "attention",
        now,
        problem,
        found,
        cert.validUntil ??
          (row.certificate_valid_until ? new Date(row.certificate_valid_until) : null),
        cert.error ?? row.cf_error,
        d.kind === "healthy" ? null : (row.attention_since ?? now),
        d.kind === "healthy"
          ? null
          : d.kind === "attention_new"
            ? d.graceUntil
            : (row.grace_until ?? null),
        d.kind === "healthy" ? null : (row.attention_notified_at ?? null),
        uuid,
        tenantUuid,
      ],
    );

    // The next daily look: the start of the next UTC day, so the 02:00 UTC cron meets it once a day.
    await em.execute(`UPDATE custom_domain_index SET health_due_at = ? WHERE domain_id = ?`, [
      nextHealthDue(now),
      uuid,
    ]);
  });
  // The notice goes out on the first day of a problem, at the takedown, and again on a later look when the
  // first one reached nobody (`attention_notified_at` stays empty until an address took it).
  const mailDue =
    d.kind === "attention_new" ||
    d.kind === "demote" ||
    (d.kind === "attention_still" && !row.attention_notified_at);
  if (mailDue) {
    const sent = await mailDomainNotice(
      "attention",
      tenant.tenantID,
      {
        hostname: row.hostname,
        purpose: row.purpose,
        records: mailRecords(row, target),
        found,
        certificateProblem: problem === "certificate_failed",
        opensUntil:
          d.kind === "attention_new"
            ? d.graceUntil
            : d.kind === "attention_still" && row.grace_until
              ? new Date(row.grace_until)
              : null,
        freeAddress: null,
      },
      {
        // The current holders of the right to manage domains only (SI14, follow-ups 54 and 57): the member
        // who added this one is told while they still hold it, never after they left or lost the right.
        // Nobody to tell (or the holders could not be read): nothing is marked and the next look tries again.
        userIds: await domainNoticeRecipients(tenant.tenantID),
      },
      `attention:${row.id}:${d.kind}:${now.toISOString().slice(0, 10)}`,
    );
    // Somebody got it: only now is the domain marked as notified. Nobody got it (every address failed,
    // there is none, or this run stopped before the send): it stays unmarked and the next look sends it
    // again (follow-up 53). A demoted row has no notice state to keep: it goes live afresh.
    if (sent.length && d.kind !== "demote")
      await withTenant(orm, tenant, (em) =>
        em.execute(
          `UPDATE custom_domains SET attention_notified_at = ?
            WHERE id = ? AND tenant_id = ?::uuid AND attention_notified_at IS NULL AND health = 'attention'`,
          [now, uuid, tenantUuid],
        ),
      );
  }
  if (d.kind === "demote") {
    warn("tenancy: a live custom domain went back to Added after its grace days", {
      purpose: row.purpose,
    });
    // A record of it (follow-up 55): the domain id, the host name (not personal) and the reason word only.
    await recordSystemAudit(tenant.tenantID, "Domains", {
      action: "custom_domain.taken_out_of_service",
      scopePath: "root",
      // The domain's own public id, like added / verified / removed, so the line shows in its history.
      target: {
        type: "custom_domain",
        id: toPublicId("customDomain", row.id),
        label: row.hostname,
      },
      changes: [{ field: "problem", before: null, after: String(problem), class: "public" }],
      dedupeKey: `domain.demoted:${row.id}:${now.toISOString().slice(0, 10)}`,
    }).catch((e) =>
      warn("tenancy: the takedown audit line was not sent", {
        error: e instanceof Error ? e.name : "unknown",
      }),
    );
  }
  return d;
}

/** The start of the next UTC day after `now`: when a live domain's next daily look is due. */
export const nextHealthDue = (now: Date): Date =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));

/** Domains read per page of the due-row query. */
export const HEALTH_PAGE = 200;

export interface HealthCursor {
  dueAt: Date;
  domainId: string;
}

/**
 * One page of the live domains whose daily look is due at `now`, after `cursor` (a pair on
 * `(health_due_at, domain_id)`; migration 62 and its partial index). Exported for tests.
 */
export async function dueHealthDomains(
  now: Date,
  cursor: HealthCursor | null,
  limit = HEALTH_PAGE,
): Promise<{ domain_id: string; tenant_id: string; health_due_at: Date }[]> {
  return withGlobal(await getOrm(), (em) =>
    em.execute<{ domain_id: string; tenant_id: string; health_due_at: Date }[]>(
      cursor
        ? `SELECT domain_id::text AS domain_id, tenant_id::text AS tenant_id, health_due_at
             FROM custom_domain_index
            WHERE health_due_at <= ? AND (health_due_at, domain_id) > (?::timestamptz, ?::uuid)
            ORDER BY health_due_at, domain_id LIMIT ?`
        : `SELECT domain_id::text AS domain_id, tenant_id::text AS tenant_id, health_due_at
             FROM custom_domain_index
            WHERE health_due_at <= ? ORDER BY health_due_at, domain_id LIMIT ?`,
      cursor ? [now, cursor.dueAt, cursor.domainId, limit] : [now, limit],
    ),
  );
}

/**
 * Cron, once a day (02:00 UTC = 06:00 in Dubai): the live domains that are due, in pages with a
 * cursor (no walk over every domain). A domain that fails stays due for the next run; the cursor
 * moves past it. A row that turns out not to be live any more is taken off the due list.
 */
export const domainHealthSweep = api(
  { expose: false, method: "POST", path: "/internal/tenancy/custom-domains/health" },
  async (): Promise<{ checked: number }> =>
    guard(async () => {
      const deps = liveDeps();
      const now = new Date();
      let checked = 0;
      let cursor: HealthCursor | null = null;
      for (;;) {
        const due: { domain_id: string; tenant_id: string; health_due_at: Date }[] =
          await dueHealthDomains(now, cursor);
        for (const d of due) {
          try {
            const done = await checkLiveDomain(
              { tenantID: toPublicId("tenant", d.tenant_id) },
              d.domain_id,
              deps,
            );
            if (done) {
              // An unknown lookup stays due for the next run and counts as not checked.
              if (done.kind !== "unknown") checked++;
            } else
              await withGlobal(await getOrm(), (em) =>
                em.execute(
                  `UPDATE custom_domain_index SET health_due_at = NULL WHERE domain_id = ?`,
                  [d.domain_id],
                ),
              );
          } catch (e) {
            warn("tenancy: custom domain health check failed", {
              error: e instanceof Error ? e.name : "unknown",
            });
          }
        }
        const last = due[due.length - 1];
        if (!last || due.length < HEALTH_PAGE) break;
        cursor = { dueAt: new Date(last.health_due_at), domainId: last.domain_id };
      }
      return { checked };
    }),
);
