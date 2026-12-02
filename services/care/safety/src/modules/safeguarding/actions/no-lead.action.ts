import { noSafeguardingLeadIntents } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import type { SafeguardingScopeNode } from "@academorix/iam";
import { api } from "encore.dev/api";
import { error, warn } from "encore.dev/log";
import { iam, tenancy } from "~encore/clients";

import { guard } from "#lib/errors";
import { authAs } from "#lib/synthetic-auth";
import { athletesById, dslRota, emitIntentsOrThrow } from "../../read_model/services/core.service";
import { CaseRow } from "../../../database/entities/entities";
import { knownTenants } from "../../read_model/actions/internal.action";
import { getOrm } from "../../../database/orm";
import { recordSystemAudit } from "../../safety/functions/audit-publish.function";
import { uncoveredCases } from "../functions/case-routing.function";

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

/** Tell owners and admins that `cases` open cases have no reader. Answers how many were told. */
async function tellOwners(tenantId: string, now: Date, cases: number): Promise<number> {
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
    return 0;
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
 * and admins (counts only) and alerts Ops (a count only). Throws when the count can't be made, so
 * the sweep logs that academy and moves on (the next day tries again).
 *
 * @returns the open cases no lead covers and how many owners and admins were told.
 */
export async function remindNoLead(
  tenantId: string,
  now: Date = new Date(),
): Promise<{ cases: number; told: number }> {
  const cases = await openCasesWithoutLead(tenantId, now);
  if (cases === 0) return { cases: 0, told: 0 };
  const told = await tellOwners(tenantId, now, cases);
  await alertOpsNoLead(tenantId, now, cases);
  return { cases, told };
}

export const noLeadReminder = api(
  { expose: false, method: "POST", path: "/internal/safety/no-lead/run" },
  async (req: { at?: string }): Promise<{ academies: number; told: number }> =>
    guard(async () => {
      const now = req.at ? new Date(req.at) : new Date();
      let academies = 0;
      let told = 0;
      for (const t of await knownTenants())
        try {
          const r = await remindNoLead(t, now);
          if (r.told > 0) {
            academies += 1;
            told += r.told;
          }
        } catch (e) {
          error("no-safeguarding-lead check failed for a tenant", {
            tenant: t,
            error: e instanceof Error ? e.message : "unknown",
          });
        }
      return { academies, told };
    }),
);

export const noLeadReminderCron = api(
  { expose: false, method: "POST", path: "/internal/safety/no-lead/cron" },
  async (): Promise<{ academies: number; told: number }> => noLeadReminder({}),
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
