import { tryFromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { Subscription } from "encore.dev/pubsub";
import { error as logError } from "encore.dev/log";

import { alertOnLastAttempt } from "../../../../../../platform/service-kit/account-erased-retry";
import {
  accountErased,
  type AccountErasedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { recordSystemAudit, rootPathOf } from "../../marketing/functions/audit-publish.function";
import { knownTenants } from "../../campaigns/services/campaigns.service";
import { getOrm } from "../../../database/orm";
import { withoutGuardianWords } from "../actions/site-asks.action";
import { ERASED_QUOTE, lockSiteLive, scrubLiveDocument } from "../actions/site-live-scrub";
import { purgeSiteCache } from "../services/site-purge.service";
import { tid } from "../../campaigns/services/tenant-sql.service";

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
 *   - A publish the member scheduled and that still waits is cancelled (SI21).
 *   - The website's shared live draft (`site_live_documents`) loses the words as edits on its own
 *     history, so a copy opened before the erasure cannot merge them back (`site-live-scrub.ts`).
 *   - The academy's adult-staff declaration (`site_staff_declarations`, site-staff-declaration.ts)
 *     stands, but the erased member is no longer named as who confirmed it: `confirmed_by` is
 *     cleared (the audit event keeps the anonymised actor).
 *
 * A changed academy's site cache is purged, so the quote leaves the live pages at once.
 */

export { ERASED_QUOTE };

/** One academy's stored documents with the erased guardian's words taken out; answers how many rows changed. */
async function scrubStoredDocuments(
  em: EntityManager,
  tenantID: string,
  tenant: string,
  userId: string,
  asks: ReadonlySet<string>,
): Promise<number> {
  // The shared live draft's lock first (a snapshot merging meanwhile waits, then sees the
  // cleared asks and the scrubbed state), then the rows, in the order a snapshot takes them.
  await lockSiteLive(em, tenantID);
  let changed = 0;
  let draftChanged = false;
  const scrub = async (table: string, key: string, columns: string[]) => {
    const rows = await em.execute<Record<string, unknown>[]>(
      // FOR UPDATE: an editor saving the draft meanwhile waits, so the whole-value write below never
      // overwrites their save with a stale copy (follow-up 43).
      `SELECT ${key}, ${columns.join(", ")} FROM ${table} WHERE tenant_id = ?::uuid FOR UPDATE`,
      [tenant],
    );
    for (const r of rows)
      for (const c of columns) {
        const was = r[c];
        if (!was) continue;
        const now = withoutGuardianWords(was, userId, ERASED_QUOTE, asks);
        if (now === was) continue;
        const where =
          key === "tenant_id" ? "tenant_id = ?::uuid" : `tenant_id = ?::uuid AND ${key} = ?`;
        await em.execute(
          `UPDATE ${table} SET ${c} = ?::jsonb WHERE ${where}`,
          key === "tenant_id"
            ? [JSON.stringify(now), tenant]
            : [JSON.stringify(now), tenant, r[key]],
        );
        changed++;
        if (table === "site_documents" && c === "draft") draftChanged = true;
      }
  };
  await scrub("site_documents", "tenant_id", ["draft", "published", "classic_published"]);
  await scrub("site_versions", "id", ["document", "previous"]);
  await scrub("site_publish_schedules", "id", ["document"]);
  // The live co-editing copy: scrubbed in place, never rebuilt (a rebuilt state shares section ids
  // with every copy still open, and their next snapshot would merge the words back).
  if (
    await scrubLiveDocument(em, tenant, (d) => withoutGuardianWords(d, userId, ERASED_QUOTE, asks))
  )
    changed++;
  if (draftChanged)
    // The draft changed outside the editors' session: raise its version, so an editor holding the old
    // page can't save it back over the scrubbed one. The live copy folds the new draft in at its next
    // open or snapshot (site-live.ts `liveState`), three-way against its scrubbed base.
    await em.execute(`UPDATE site_documents SET version = version + 1 WHERE tenant_id = ?::uuid`, [
      tenant,
    ]);
  return changed;
}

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
        // The permissions this member's own asks gave (kept on the stub after the words are cleared):
        // only a quote carrying one of them is theirs; a permission an editor recorded for someone
        // else's words is left alone.
        const own = await em.execute<{ permission_at: Date }[]>(
          `SELECT permission_at FROM site_quote_asks
            WHERE tenant_id = ?::uuid AND guardian_id = ?::uuid AND permission_at IS NOT NULL`,
          [t, uuid],
        );
        const ownKeys = new Set(
          own.map((r) => `${msg.userId}|${new Date(r.permission_at).toISOString()}`),
        );
        // The words also sit in the draft, the published document, the version history and a waiting
        // schedule: the stub stays (its permission, so the live filter keeps hiding it), the words go.
        const scrubbed = await scrubStoredDocuments(em, tenantID, t, msg.userId, ownKeys);
        // A publish this member scheduled is cancelled: it would go live in their name after the erasure.
        await em.execute(
          `UPDATE site_publish_schedules SET status = 'cancelled'
            WHERE tenant_id = ?::uuid AND set_by = ?::uuid AND status = 'scheduled'`,
          [t, uuid],
        );
        await em.execute(
          `UPDATE site_staff_declarations SET confirmed_by = NULL
            WHERE tenant_id = ?::uuid AND confirmed_by = ?::uuid`,
          [t, uuid],
        );
        out.profiles += profiles[0]?.n ?? 0;
        out.asks += asks[0]?.n ?? 0;
        out.quotes += quotes[0]?.n ?? 0;
        const counts = {
          profiles: profiles[0]?.n ?? 0,
          asks: asks[0]?.n ?? 0,
          quotes: quotes[0]?.n ?? 0,
          documents: scrubbed,
        };
        return {
          changed: counts.profiles + (quotes[0]?.shown ?? 0) + scrubbed > 0,
          touched: counts.profiles + counts.asks + counts.quotes + counts.documents > 0,
          counts,
          scopePath: await rootPathOf(em),
        };
      });
      if (changed.changed) await purgeSiteCache(tenantID);
      // The peer erasure handlers each leave one system audit line per academy: ids and counts only.
      if (changed.touched)
        await recordSystemAudit(
          tenantID,
          {
            action: "site_asks.account_erased",
            target: { type: "member", id: msg.userId, label: "Erased member" },
            changes: Object.entries(changed.counts).map(([field, n]) => ({
              field,
              before: null,
              after: String(n),
              class: "public" as const,
            })),
            dedupeKey: `site-asks-erased:${tenantID}:${msg.userId}`,
          },
          changed.scopePath,
        );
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
      await alertOnLastAttempt("marketing-site-asks-erased", msg.userId, () =>
        onAccountErasedSiteAsks(msg),
      );
    },
    // ACCOUNT_ERASED_RETRY (lib/account-erased-retry.ts): done well inside the 2-day erase margin.
    retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
  },
);
