import { tryFromPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { error as logError } from "encore.dev/log";

import { accountErased, type AccountErasedV1 } from "../../platform/identity/events";
import { knownTenants } from "./campaigns";
import { getOrm } from "./orm";
import { purgeSiteCache } from "./site-purge";
import { tid } from "./tenant-sql";

/*
 * One member's account erased (`identity.account-erased`): the website asks forget them in every
 * academy marketing knows (sites revamp, boards CoachConsent and QuotePermission). Idempotent.
 *
 *   - A staff member: their website profile (surname switch, short bio) and the asks addressed to
 *     them are deleted. Their "Show me" answer lives in settings, erased there.
 *   - A guardian: each ask to quote them keeps only what hides the quote from the live site. Its
 *     words, source and team are cleared, the status becomes `withdrawn` and the history says so;
 *     `permission_at` stays, because the live filter (`dropWithdrawnQuotes`) recognises the
 *     published quote by it and keeps hiding it. Deleting the row would bring the quote back.
 *   - Who pressed Ask (`asked_by`) is an id only and stays: the user row lives on, anonymised.
 *   - The academy's adult-staff declaration (`site_staff_declarations`, site-staff-declaration.ts)
 *     stands, but the erased member is no longer named as who confirmed it: `confirmed_by` is
 *     cleared (the audit event keeps the anonymised actor).
 *
 * A changed academy's site cache is purged, so the quote leaves the live pages at once.
 */

/** What an erased guardian's quote reads as: the words are gone (the column needs some text). */
export const ERASED_QUOTE = "-";

export async function onAccountErasedSiteAsks(
  msg: AccountErasedV1,
): Promise<{ profiles: number; asks: number; quotes: number }> {
  const uuid = tryFromPublicId("user", msg.userId);
  if (!uuid) return { profiles: 0, asks: 0, quotes: 0 };
  const orm = await getOrm();
  const out = { profiles: 0, asks: 0, quotes: 0 };
  for (const tenantID of await knownTenants()) {
    try {
      const changed = await withTenant(orm, { tenantID }, async (em) => {
        const t = tid(em);
        const profiles = await em.execute<{ n: number }[]>(
          `WITH d AS (DELETE FROM site_coach_profiles WHERE tenant_id = ?::uuid AND user_id = ?::uuid
             RETURNING 1) SELECT count(*)::int AS n FROM d`,
          [t, uuid],
        );
        const asks = await em.execute<{ n: number }[]>(
          `WITH d AS (DELETE FROM site_coach_asks WHERE tenant_id = ?::uuid AND user_id = ?::uuid
             RETURNING 1) SELECT count(*)::int AS n FROM d`,
          [t, uuid],
        );
        const quotes = await em.execute<{ n: number; shown: number }[]>(
          `WITH u AS (
             UPDATE site_quote_asks SET
               quote = ?, source = NULL, team = NULL, name_as = NULL,
               withdrawn_at = CASE WHEN status = 'yes' THEN now() ELSE withdrawn_at END,
               events = CASE WHEN status = 'yes'
                 THEN events || jsonb_build_array(jsonb_build_object(
                   'event', 'withdrawn', 'at', to_char(now() AT TIME ZONE 'UTC',
                   'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))
                 ELSE events END,
               status = CASE WHEN status = 'yes' THEN 'withdrawn' ELSE status END
             WHERE tenant_id = ?::uuid AND guardian_id = ?::uuid AND quote <> ?
             RETURNING permission_at)
           SELECT count(*)::int AS n, count(permission_at)::int AS shown FROM u`,
          [ERASED_QUOTE, t, uuid, ERASED_QUOTE],
        );
        await em.execute(
          `UPDATE site_staff_declarations SET confirmed_by = NULL
            WHERE tenant_id = ?::uuid AND confirmed_by = ?::uuid`,
          [t, uuid],
        );
        out.profiles += profiles[0]?.n ?? 0;
        out.asks += asks[0]?.n ?? 0;
        out.quotes += quotes[0]?.n ?? 0;
        return (profiles[0]?.n ?? 0) + (quotes[0]?.shown ?? 0) > 0;
      });
      if (changed) await purgeSiteCache(tenantID);
    } catch (e) {
      logError("site asks: erasure failed for a tenant", {
        tenant: tenantID,
        error: e instanceof Error ? e.message : "unknown",
      });
      throw e; // at-least-once: redeliver rather than leave the member's words behind
    }
  }
  return out;
}

export const _siteAsksAccountErased = new Subscription(
  accountErased,
  "marketing-site-asks-erased",
  {
    handler: async (msg) => {
      await onAccountErasedSiteAsks(msg);
    },
  },
);
