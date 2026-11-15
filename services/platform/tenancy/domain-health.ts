import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { guard } from "../../lib/errors";
import {
  certificateOf,
  DOMAIN_SELECT,
  GRACE_DAYS,
  inspectDomain,
  liveDeps,
  mailRecords,
  targetOf,
  WATCH_DAYS,
  type Certificate,
  type DomainInspection,
  type DomainRow,
  type RefreshDeps,
} from "./domains";
import { mailDomainNotice } from "./domain-notices";
import { getOrm } from "./orm";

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
 * Not audited per check (a system run); the demotion is logged as a warning without the host's owner.
 */

/** What one day's look decided (pure; exported for tests). */
export type HealthDecision =
  | { kind: "healthy" }
  | { kind: "attention_new"; problem: HealthProblem; found: string | null; graceUntil: Date }
  | { kind: "attention_still"; problem: HealthProblem; found: string | null }
  | { kind: "demote"; problem: HealthProblem; found: string | null };

export type HealthProblem = "txt_missing" | "txt_mismatch" | "not_routed" | "certificate_failed";

export function decideHealth(
  row: Pick<DomainRow, "attention_since" | "grace_until">,
  inspection: DomainInspection,
  cert: Pick<Certificate, "issued">,
  now: Date = new Date(),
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
      graceUntil: new Date(now.getTime() + GRACE_DAYS * 86_400_000),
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
  const inspection = await inspectDomain(
    row.hostname,
    row.verification_token,
    target,
    deps.resolver,
  );
  const cert = await certificateOf(row, deps.cloudflare);
  const d = decideHealth(row, inspection, cert, now);
  const problem = d.kind === "healthy" ? null : d.problem;
  const found = d.kind === "healthy" ? null : d.found;
  await withTenant(orm, tenant, async (em) => {
    if (d.kind === "demote") {
      await em.execute(
        `UPDATE custom_domains SET status = 'pending', live_at = NULL, verified_at = NULL,
           last_problem = ?, found_cname = ?, health = NULL, health_problem = NULL, health_found = NULL,
           attention_since = NULL, grace_until = NULL, attention_notified_at = NULL,
           live_notified_at = NULL, health_checked_at = ?, last_checked_at = ?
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
        `UPDATE custom_domain_index SET watch_until = ?::timestamptz + make_interval(days => ?) WHERE domain_id = ?`,
        [now, WATCH_DAYS, uuid],
      );
      return;
    }
    await em.execute(
      `UPDATE custom_domains SET health = ?, health_checked_at = ?, health_problem = ?, health_found = ?,
         certificate_valid_until = ?, cf_error = ?,
         attention_since = ?, grace_until = ?, attention_notified_at = ?
       WHERE id = ? AND tenant_id = ?::uuid`,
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
        d.kind === "healthy"
          ? null
          : d.kind === "attention_new"
            ? now
            : (row.attention_notified_at ?? null),
        uuid,
        tenantUuid,
      ],
    );
  });
  if (d.kind === "attention_new" || d.kind === "demote")
    await mailDomainNotice(
      "attention",
      tenant.tenantID,
      {
        hostname: row.hostname,
        purpose: row.purpose,
        records: mailRecords(row, target),
        found,
        certificateProblem: problem === "certificate_failed",
        opensUntil: d.kind === "attention_new" ? d.graceUntil : null,
        freeAddress: null,
      },
      { userIds: row.created_by ? [toPublicId("user", row.created_by)] : [] },
      `attention:${row.id}:${d.kind}:${now.toISOString().slice(0, 10)}`,
    );
  if (d.kind === "demote")
    warn("tenancy: a live custom domain went back to Added after its grace days", {
      purpose: row.purpose,
    });
  return d;
}

/** Cron, once a day (02:00 UTC = 06:00 in Dubai): every live domain, one by one. */
export const domainHealthSweep = api(
  { expose: false, method: "POST", path: "/internal/tenancy/custom-domains/health" },
  async (): Promise<{ checked: number }> =>
    guard(async () => {
      const orm = await getOrm();
      const due = await withGlobal(orm, (em) =>
        em.execute<{ domain_id: string; tenant_id: string }[]>(
          `SELECT domain_id, tenant_id FROM custom_domain_index ORDER BY created_at LIMIT 5000`,
        ),
      );
      const deps = liveDeps();
      let checked = 0;
      for (const d of due) {
        try {
          const done = await checkLiveDomain(
            { tenantID: toPublicId("tenant", d.tenant_id) },
            d.domain_id,
            deps,
          );
          if (done) checked++;
        } catch (e) {
          warn("tenancy: custom domain health check failed", {
            error: e instanceof Error ? e.name : "unknown",
          });
        }
      }
      return { checked };
    }),
);
