import { noSafeguardingLeadIntents } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { error, warn } from "encore.dev/log";
import { iam } from "~encore/clients";

import { guard } from "#lib/errors";
import { authAs } from "#lib/synthetic-auth";
import { dslRota, emitIntentsOrThrow } from "../../read_model/services/core.service";
import { CaseRow } from "../../../database/entities/entities";
import { knownTenants } from "../../read_model/actions/internal.action";
import { getOrm } from "../../../database/orm";

/*
 * "No safeguarding lead" (owner review 2026-11-15, B1). A concern routes to the safeguarding lead
 * rota (`dsl_rota`, the holders of the restricted `safeguarding.cases.read`). When the rota is
 * empty a raised concern reaches nobody, and owners and admins cannot read it (restrictive RLS,
 * tested). So the academy's owners and admins are told, WITHOUT any detail, so they can name a lead:
 *
 *   - when a concern is raised and the rota is empty (`raiseConcern`);
 *   - when the lead is removed and the rota becomes empty while cases are open (`onGrantChanged`);
 *   - once a day while a case has no reader (the `safety-no-lead-reminder` cron).
 *
 * The notice is fixed wording (`noSafeguardingLeadIntents`): no child, no case, no text; in-app and
 * email only. This service only COUNTS open cases (never reads one) to decide whether to send it.
 */

/** What the receipt names as the destination while the rota is empty (not a person). */
export const NO_LEAD_ROUTED_TO = "No safeguarding lead is set yet";

/** Owners and admins: the holders of `settings.tenant.edit` (the people who can name a lead). */
export const NO_LEAD_RECIPIENT_PERMISSION = "settings.tenant.edit";

/** Academies checked at once by `leadlessTenants`. */
export const LEADLESS_BATCH = 10;

const system = (tenantId: string) => authAs({ tenantID: tenantId, name: "Safety" });

/** Open cases when the academy has no one on the rota; 0 when there is a lead. A count only. */
export async function openCasesWithoutLead(tenantId: string): Promise<number> {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    if ((await dslRota(em)).length > 0) return 0;
    // The case table answers only inside a transaction that opened it for safeguarding; only the
    // count leaves this function.
    await em.execute("select set_config('app.safeguarding', 'on', true)");
    return em.count(CaseRow, { closedAt: null });
  });
}

/**
 * Tell the academy's owners and admins that a case has no reader. Answers how many people it went
 * to (0: nothing to say, or the hand-off failed). Idempotent per day: a second call the same day
 * is the same notice (the dedupe key), never a second one.
 *
 * ACA-3088: a raise passes `unrouted` when the case it just saved reached no lead of its node (no
 * root lead and no lead of its branch), which can happen while the rota holds only other branches'
 * leads; the notice then counts those cases instead of reading "is the rota empty".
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
    cases = Math.max(unrouted ?? 0, await openCasesWithoutLead(tenantId));
  } catch {
    // The case is already saved: a failed count must not fail the request that saved it. The daily
    // reminder tries again. Logged without detail.
    error("safety: the open-case count failed; the owners were not told about a missing lead", {
      tenant: tenantId,
    });
    return 0;
  }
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

export const noLeadReminder = api(
  { expose: false, method: "POST", path: "/internal/safety/no-lead/run" },
  async (req: { at?: string }): Promise<{ academies: number; told: number }> =>
    guard(async () => {
      const now = req.at ? new Date(req.at) : new Date();
      let academies = 0;
      let told = 0;
      for (const t of await knownTenants())
        try {
          const n = await tellOwnersNoLead(t, now);
          if (n > 0) {
            academies += 1;
            told += n;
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
 * Which of these academies have open cases and nobody on the rota (the operator console's
 * "No safeguarding lead" attention item). Ids only; never a case. At most 200 per call.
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
