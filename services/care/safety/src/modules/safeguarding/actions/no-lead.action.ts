import { noSafeguardingLeadIntents } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import type { SafeguardingScopeNode } from "@academorix/iam";
import { api } from "encore.dev/api";
import { error, warn } from "encore.dev/log";
import { iam, support, tenancy } from "~encore/clients";

import { guard } from "#lib/errors";
import { authAs } from "#lib/synthetic-auth";
import { athletesById, dslRota, emitIntentsOrThrow } from "../../read_model/services/core.service";
import { CaseRow } from "../../../database/entities/entities";
import { knownTenants } from "../../read_model/actions/internal.action";
import { getOrm } from "../../../database/orm";
import { recordSystemAudit } from "../../safety/functions/audit-publish.function";
import { noLeadRetries, noLeadRunRetry } from "../../../infra/cache";
import { uncoveredCases } from "../functions/case-routing.function";
import {
  NoLeadCheckError,
  runNoLeadFailSafe,
  runNoLeadHour,
  type NoLeadCheckFailedAlert,
  type NoLeadRunFailedAlert,
  type NoLeadRunResult,
  type NoLeadSafeResult,
} from "../functions/reminder-fail-safe.function";

/*
 * "No safeguarding lead" (owner review 2026-11-15, B1). A concern routes to the safeguarding lead
 * rota (`dsl_rota`, the holders of the restricted `safeguarding.cases.read`). When no lead covers a
 * case it reaches nobody, and owners and admins cannot read it (restrictive RLS, tested). So the
 * academy's owners and admins are told, WITHOUT any detail, so they can name a lead:
 *
 *   - when a concern is raised and no lead covers its node (`raiseConcern`);
 *   - when a lead is removed and an open case is left without one (`onGrantChanged`, the rota check);
 *   - once a day while a case has no reader (the `safety-no-lead-reminder` cron), which also alerts
 *     Ops (`safeguarding_case.left_without_lead` → #acx-alerts-prod, a count only).
 *
 * ACA-3088 s4 (CTO ruling 2 Dec): "no reader" is decided PER OPEN CASE with the shared lead rule
 * (`uncoveredCases`, @academorix/iam `holdsSafeguardingLead`): a case is covered when at least one
 * rota member's grant in force covers its node (a root case needs a root lead; a branch case its
 * branch's lead or a root lead). A rota of only branch leads no longer hides an open root case, or
 * another branch's case. An empty rota stays as before: every open case counts, and iam isn't asked.
 *
 * ACA-3101 s6 (CTO ruling 2 Dec): the reminder run fails safe. When iam, tenancy, the database or
 * telling the owners fails for an academy, Ops gets `safeguarding_reminder.check_failed` (the
 * academy id, the attempt number and the uncovered count when known; at most once per academy per
 * hour, #acx-alerts-prod) and the academy is marked for a retry (`noLeadRetries`, 26 h). The cron
 * runs hourly: at 07:00 UTC it is the daily run for every academy, other hours rerun only marked
 * academies; a finished run clears the mark (reminder-fail-safe.function.ts). A day never passes
 * silently.
 *
 * ACA-3115: when the run can't list academies at all (`knownTenants()` throws: the safety database
 * is down), no academy is reached, so Ops gets ONE platform-level alert,
 * `safeguarding_reminder.run_failed` (no academy; the run time and the error class only; at most once
 * per hour; through support's internal `opsPlatformAlert`, #acx-alerts-prod), and a platform run mark
 * (`noLeadRunRetry`, 26 h) makes the next hourly run the whole daily run again. The run ends cleanly;
 * a successful run sends nothing and clears the mark.
 *
 * The notice is fixed wording (`noSafeguardingLeadIntents`): no child, no case, no text; in-app and
 * email only. This service only COUNTS open cases (it reads each open case's id and child id to find
 * its node, never its content) to decide whether to send it; only the count leaves.
 */

/** What the receipt names as the destination while the rota is empty (not a person). */
export const NO_LEAD_ROUTED_TO = "No safeguarding lead is set yet";

/** Owners and admins: the holders of `settings.tenant.edit` (the people who can name a lead). */
export const NO_LEAD_RECIPIENT_PERMISSION = "settings.tenant.edit";

/** Academies checked at once by `leadlessTenants`. */
export const LEADLESS_BATCH = 10;

/** The Ops alert (an audit action routed to #acx-alerts-prod): open cases no lead covers. */
export const CASES_WITHOUT_LEAD = "safeguarding_case.left_without_lead";

/** The check the Ops alert names as its target (the daily reminder; not a case, not a person). */
export const NO_LEAD_REMINDER_CHECK = "safety-no-lead-reminder";

/** The Ops alert (an audit action routed to #acx-alerts-prod): the reminder run itself failed. */
export const REMINDER_CHECK_FAILED = "safeguarding_reminder.check_failed";

/**
 * The platform-level Ops alert (ACA-3115, catalogued in @academorix/audit, routed by support to
 * #acx-alerts-prod): the run could not list academies. No academy, so not on the audit stream.
 */
export const REMINDER_RUN_FAILED = "safeguarding_reminder.run_failed" as const;

/** The platform run mark's one key (`noLeadRunRetry`). */
const RUN_MARK = { run: "daily" };

const SYSTEM = "Safeguarding no-lead reminder";

const system = (tenantId: string) => authAs({ tenantID: tenantId, name: "Safety" });

/**
 * Open cases no lead covers now (ACA-3088 s4: per case, by the shared lead rule). A count only.
 * An empty rota: every open case, without asking iam (unchanged). Otherwise each open case's node
 * (its child's, or the academy root for a case naming no child) is checked against every rota
 * member's grants from iam's own resolve. Throws when the database, tenancy or iam can't answer.
 *
 * @param now - the moment to decide for (grant windows).
 */
export async function openCasesWithoutLead(
  tenantId: string,
  now: Date = new Date(),
): Promise<number> {
  const seen = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const rota = (await dslRota(em)).map((r) => r.userId);
    // The case table answers only inside a transaction that opened it for safeguarding; only ids
    // (to find each case's node) are read here, and only the count leaves this function.
    await em.execute("select set_config('app.safeguarding', 'on', true)");
    if (rota.length === 0)
      return { rota, all: await em.count(CaseRow, { closedAt: null }), open: [] };
    const cases = await em.find(CaseRow, { closedAt: null }, { fields: ["id", "athleteId"] });
    const kids = await athletesById(
      em,
      cases.map((c) => (c.athleteId ? String(c.athleteId) : "")).filter((id) => !!id),
    );
    const open = cases.map((c) => ({
      id: String(c.id),
      path: (c.athleteId ? kids.get(String(c.athleteId))?.scopePath : undefined) ?? null,
    }));
    return { rota, all: open.length, open };
  });
  if (seen.rota.length === 0 || seen.all === 0) return seen.all;
  // Outside the transaction: tenancy and iam answer for the leads, never for a case.
  const root = (await tenancy.rootScope({ authData: system(tenantId) })).path;
  const grants = new Map(
    await Promise.all(
      [...new Set(seen.rota)].map(
        async (userId) =>
          [userId, (await iam.resolve({ userID: userId, tenantID: tenantId })).grants] as const,
      ),
    ),
  );
  const nodes: SafeguardingScopeNode[] = seen.open.map((c) => ({
    scopePath: c.path || root,
    object: { type: "case", id: c.id, ownerIds: [] },
  }));
  return uncoveredCases(grants, nodes, now);
}

/**
 * Tell owners and admins that `cases` open cases have no reader. Answers how many were told (0: no
 * owner or admin to tell, logged). Throws a {@link NoLeadCheckError} ("tell", with the count) when
 * the owner lookup or the hand-off fails, after logging it.
 */
async function tellOwnersOrThrow(tenantId: string, now: Date, cases: number): Promise<number> {
  if (cases === 0) return 0;
  const as = system(tenantId);
  let recipients: string[] = [];
  try {
    const r = await iam.permissionHolders(
      { permission: NO_LEAD_RECIPIENT_PERMISSION },
      { authData: as },
    );
    recipients = [...new Set(r.holders.map((h) => h.userId))];
  } catch (e) {
    error("safety: owner lookup failed; the academy was not told it has no safeguarding lead", {
      tenant: tenantId,
      error: e instanceof Error ? e.message : String(e),
    });
    throw new NoLeadCheckError("tell", cases, "the owner lookup failed");
  }
  if (recipients.length === 0) {
    warn("safety: an academy has open cases, no safeguarding lead and no owner to tell", {
      tenant: tenantId,
    });
    return 0;
  }
  const intents = noSafeguardingLeadIntents({
    recipientUserIds: recipients,
    cases,
    day: now.toISOString().slice(0, 10),
    at: now.toISOString(),
  });
  try {
    await emitIntentsOrThrow(intents, as);
    return recipients.length;
  } catch (e) {
    error("safety: the no-safeguarding-lead notice was not handed off", {
      tenant: tenantId,
      error: e instanceof Error ? e.message : String(e),
    });
    throw new NoLeadCheckError("tell", cases, "the notice was not handed off");
  }
}

/** {@link tellOwnersOrThrow} that answers 0 instead of throwing (already logged). */
async function tellOwners(tenantId: string, now: Date, cases: number): Promise<number> {
  try {
    return await tellOwnersOrThrow(tenantId, now, cases);
  } catch {
    return 0;
  }
}

/**
 * Tell the academy's owners and admins that a case has no reader. Answers how many people it went
 * to (0: nothing to say, or the hand-off failed). Idempotent per day: a second call the same day
 * is the same notice (the dedupe key), never a second one.
 *
 * ACA-3088: a raise passes `unrouted` when the case it just saved reached no lead of its node (no
 * root lead and no lead of its branch); the notice counts the larger of that and the open cases no
 * lead covers (`openCasesWithoutLead`, per case).
 *
 * @param unrouted - cases the caller knows reached no lead (a count only); absent = count them here.
 */
export async function tellOwnersNoLead(
  tenantId: string,
  now: Date = new Date(),
  unrouted?: number,
): Promise<number> {
  let cases = 0;
  try {
    cases = Math.max(unrouted ?? 0, await openCasesWithoutLead(tenantId, now));
  } catch {
    // The case is already saved: a failed count must not fail the request that saved it. The daily
    // reminder tries again. Logged without detail.
    error("safety: the open-case count failed; the owners were not told about a missing lead", {
      tenant: tenantId,
    });
    return 0;
  }
  return tellOwners(tenantId, now, cases);
}

/**
 * Alert Ops that the academy has open cases no lead covers (the daily reminder). A count only;
 * once per academy per day (dedupe key). Never throws: the owners' notice already went.
 */
async function alertOpsNoLead(tenantId: string, now: Date, cases: number): Promise<void> {
  try {
    await recordSystemAudit(tenantId, SYSTEM, {
      action: CASES_WITHOUT_LEAD,
      scopePath: "",
      target: { type: "consistency_check", id: NO_LEAD_REMINDER_CHECK, label: null },
      changes: [{ field: "uncovered", after: cases, class: "internal" }],
      reason: "Open safeguarding concerns have no safeguarding lead for their node",
      dedupeKey: `safety.no-lead-daily:${tenantId}:${now.toISOString().slice(0, 10)}`,
    });
  } catch (e) {
    error("safety: the no-lead Ops alert was not recorded", {
      tenant: tenantId,
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

/**
 * The daily reminder for one academy (ACA-3088 s4): any open case no lead covers tells the owners
 * and admins (counts only) and alerts Ops (a count only). Throws when the count can't be made (iam,
 * tenancy or the database), or (ACA-3101 s6) when telling the owners failed, after the Ops alert,
 * as a {@link NoLeadCheckError} carrying the count. {@link remindNoLeadSafely} turns a throw into
 * the `safeguarding_reminder.check_failed` alert and an hourly retry.
 *
 * @returns the open cases no lead covers and how many owners and admins were told.
 */
export async function remindNoLead(
  tenantId: string,
  now: Date = new Date(),
): Promise<{ cases: number; told: number }> {
  const cases = await openCasesWithoutLead(tenantId, now);
  if (cases === 0) return { cases: 0, told: 0 };
  let told = 0;
  let failure: unknown = null;
  try {
    told = await tellOwnersOrThrow(tenantId, now, cases);
  } catch (e) {
    failure = e;
  }
  await alertOpsNoLead(tenantId, now, cases);
  if (failure) throw failure;
  return { cases, told };
}

/**
 * Alert Ops that the reminder run failed for the academy (ACA-3101 s6): the attempt number and the
 * uncovered count when known; once per academy per hour (dedupe key). Answers whether it was
 * recorded; never throws.
 */
async function alertCheckFailed(tenantId: string, a: NoLeadCheckFailedAlert): Promise<boolean> {
  try {
    await recordSystemAudit(tenantId, SYSTEM, {
      action: REMINDER_CHECK_FAILED,
      scopePath: "",
      target: { type: "consistency_check", id: NO_LEAD_REMINDER_CHECK, label: null },
      changes: [
        { field: "attempt", after: a.attempt, class: "internal" },
        ...(a.uncovered === null
          ? []
          : [{ field: "uncovered", after: a.uncovered, class: "internal" as const }]),
      ],
      reason: "The no-lead reminder could not check this academy; it retries within the hour",
      dedupeKey: `safety.no-lead-check-failed:${tenantId}:${a.hour}`,
    });
    return true;
  } catch (e) {
    error("safety: the no-lead check-failed Ops alert was not recorded", {
      tenant: tenantId,
      attempt: a.attempt,
      error: e instanceof Error ? e.message : String(e),
    });
    return false;
  }
}

/**
 * {@link remindNoLead} that never fails silently (ACA-3101 s6): a finished run clears the academy's
 * retry mark; a failed run alerts Ops (`safeguarding_reminder.check_failed`, once per hour) and
 * marks the academy so the next hour's run tries again. Never throws.
 *
 * @param tenantId - the academy.
 * @param now - the run's moment.
 */
export async function remindNoLeadSafely(
  tenantId: string,
  now: Date = new Date(),
): Promise<NoLeadSafeResult> {
  const key = { tenant: tenantId };
  return runNoLeadFailSafe(now, {
    run: () => remindNoLead(tenantId, now),
    readMark: () => noLeadRetries.get(key),
    writeMark: (mark) => noLeadRetries.set(key, mark),
    clearMark: async () => {
      await noLeadRetries.delete(key);
    },
    alertCheckFailed: (a) => alertCheckFailed(tenantId, a),
    log: (message, fields) => error(message, { tenant: tenantId, ...fields }),
  });
}

/** Run the fail-safe reminder for these academies; how many academies were told, and how many people. */
async function remindAll(
  tenants: readonly string[],
  now: Date,
): Promise<{ academies: number; told: number }> {
  let academies = 0;
  let told = 0;
  for (const t of tenants) {
    const r = await remindNoLeadSafely(t, now);
    if (r.ok && r.told > 0) {
      academies += 1;
      told += r.told;
    }
  }
  return { academies, told };
}

/**
 * The hourly retry (ACA-3101 s6): reruns the reminder only for the academies carrying a retry mark
 * (a failed run since the mark was cleared). A mark that can't be read is skipped this hour (the
 * daily run checks every academy anyway).
 *
 * @param now - the run's moment.
 */
export async function retryNoLeadChecks(
  now: Date = new Date(),
): Promise<{ academies: number; told: number }> {
  const marked: string[] = [];
  for (const t of await knownTenants())
    if (await noLeadRetries.get({ tenant: t }).catch(() => undefined)) marked.push(t);
  return remindAll(marked, now);
}

/**
 * Alert Ops that the run could not list academies (ACA-3115): platform-level, through support's
 * internal `opsPlatformAlert` (no academy; the run time and the error class only). Answers whether
 * it was handed off; never throws.
 */
async function alertRunFailed(a: NoLeadRunFailedAlert): Promise<boolean> {
  try {
    await support.opsPlatformAlert({
      action: REMINDER_RUN_FAILED,
      check: NO_LEAD_REMINDER_CHECK,
      errorClass: a.errorClass,
      at: a.at,
    });
    return true;
  } catch (e) {
    error("safety: the no-lead run-failed Ops alert was not handed off", {
      errorClass: a.errorClass,
      error: e instanceof Error ? e.constructor.name : "NonError",
    });
    return false;
  }
}

/**
 * One hourly run (ACA-3115 over s6): lists academies, then the daily run for every academy (07:00
 * UTC, `full`, or while the platform run mark stands) or the retry of the marked ones. A failed
 * listing alerts Ops once per hour and marks the next hour's run as the daily one. Never throws on
 * a failed listing.
 *
 * @param now - the run's moment.
 * @param full - remind every academy whatever the hour (the manual run).
 */
export async function runNoLeadReminderHour(
  now: Date = new Date(),
  full = false,
): Promise<NoLeadRunResult> {
  return runNoLeadHour(
    now,
    {
      listTenants: () => knownTenants(),
      readRunMark: () => noLeadRunRetry.get(RUN_MARK),
      writeRunMark: (mark) => noLeadRunRetry.set(RUN_MARK, mark),
      clearRunMark: async () => {
        await noLeadRunRetry.delete(RUN_MARK);
      },
      isMarked: async (t) => !!(await noLeadRetries.get({ tenant: t })),
      remind: (tenants) => remindAll(tenants, now),
      alertRunFailed,
      log: (message, fields) => error(message, fields),
    },
    { full },
  );
}

/** The run's answer as the endpoints' shape (a failed listing: nothing reminded). */
const counts = (r: NoLeadRunResult): { academies: number; told: number } =>
  r.listed ? { academies: r.academies, told: r.told } : { academies: 0, told: 0 };

export const noLeadReminder = api(
  { expose: false, method: "POST", path: "/internal/safety/no-lead/run" },
  async (req: { at?: string }): Promise<{ academies: number; told: number }> =>
    guard(async () =>
      counts(await runNoLeadReminderHour(req.at ? new Date(req.at) : new Date(), true)),
    ),
);

/**
 * The `safety-no-lead-reminder` cron (hourly since ACA-3101 s6): at 07:00 UTC the daily run for
 * every academy; every other hour only the academies whose last run failed, or the whole daily run
 * again while the last run could not list academies (ACA-3115).
 */
export const noLeadReminderCron = api(
  { expose: false, method: "POST", path: "/internal/safety/no-lead/cron" },
  async (): Promise<{ academies: number; told: number }> =>
    guard(async () => counts(await runNoLeadReminderHour(new Date()))),
);

/**
 * Which of these academies have open cases no lead covers (the operator console's "No safeguarding
 * lead" attention item; per case since ACA-3088 s4). Ids only; never a case. At most 200 per call.
 */
export const leadlessTenants = api(
  { expose: false, method: "POST", path: "/internal/safety/leadless-tenants" },
  async (req: { ids: string[] }): Promise<{ ids: string[] }> =>
    guard(async () => {
      const out: string[] = [];
      const known = new Set(await knownTenants());
      const ids = [...new Set(req.ids)].slice(0, 200).filter((id) => known.has(id));
      // Ten at a time: 200 at once would open 200 transactions together.
      for (let i = 0; i < ids.length; i += LEADLESS_BATCH)
        await Promise.all(
          ids.slice(i, i + LEADLESS_BATCH).map(async (id) => {
            try {
              if ((await openCasesWithoutLead(id)) > 0) out.push(id);
            } catch {
              // Unknown: left out, so the operator console says nothing rather than something false.
            }
          }),
        );
      return { ids: out };
    }),
);
