import { withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";

import { WEBSITE_PROMOTIONS } from "../../../../../lib/seed/top-up-content";
import { assertDemoSeedAllowed } from "../../../../../lib/seed/tenant-data";
import { getOrm } from "../orm";

/*
 * The demo TOP-UP of Academorix's own site (lib/seed/top-up.ts, tenancy/demo-topup.ts): a few
 * promotions for Ops > Website, so a sales demo has a live pricing-page note, a live resources
 * banner, one waiting for a second operator and one that has ended.
 *
 * Every table here is GLOBAL by design (no tenant, no RLS: see AGENTS.md), so this is the one top-up
 * step with no academy in it. It only ever INSERTs, `ON CONFLICT DO NOTHING`, with fixed ids and
 * keys: a rerun finds its own rows and changes nothing, and a row that exists (the migrations'
 * status chips, provider fields and the founding draft, or anything an operator edited) is never
 * updated or deleted. No history row is written: `website_changes` names an operator who acted,
 * and nobody did; `created_by` and the approvers stay empty ("seeded", like the migrations' rows).
 * Not seeded on purpose: the price catalogue (version 1 is an operator's import, prices are the
 * owner's) and provider wording (the rows exist from the migrations; filling them in would update them).
 *
 * Private; refused (not_found) wherever the seed policy forbids demo data (never production).
 */

export interface WebsiteDemoSeedResult {
  /** Promotions inserted by this call. */
  created: number;
  /** Promotions of the top-up that were already there (left as they are). */
  existing: number;
  /** The keys the top-up owns. */
  keys: string[];
}

const DAY = 86_400_000;

export const seedWebsiteDemo = api(
  { expose: false, method: "POST", path: "/internal/website/demo/seed" },
  async (): Promise<WebsiteDemoSeedResult> => {
    assertDemoSeedAllowed();
    const now = Date.now();
    const iso = (days: number | null) =>
      days === null ? null : new Date(now + days * DAY).toISOString();
    let created = 0;
    await withGlobal(await getOrm(), async (em) => {
      for (const p of WEBSITE_PROMOTIONS) {
        const startsAt = iso(p.startsInDays);
        const endsAt = iso(p.endsInDays);
        // A promotion exists for a few days before it starts (created, submitted, approved).
        const created0 = iso(Math.min(p.startsInDays - 2, -1));
        const approvedAt = p.state === "submitted" ? null : iso(Math.min(p.startsInDays - 1, -1));
        const submittedAt = iso(Math.min(p.startsInDays - 1, -1));
        const endedAt = p.state === "ended" ? endsAt : null;
        const rows = await em.execute<{ id: string }[]>(
          `INSERT INTO website_promotions
             (id, key, revision, name, kind, copy, link_href, targets, starts_at, ends_at, priority,
              live_source, offer_key, state, created_at, updated_at, submitted_at, approved_at, ended_at)
           VALUES (?::uuid, ?, 1, ?, ?, ?::jsonb, ?, ?::jsonb, ?::timestamptz, ?::timestamptz, ?,
              'none', 'founding_2026', ?, ?::timestamptz, ?::timestamptz, ?::timestamptz,
              ?::timestamptz, ?::timestamptz)
           ON CONFLICT DO NOTHING
           RETURNING id::text AS id`,
          [
            p.id,
            p.key,
            p.name,
            p.kind,
            JSON.stringify(p.copy),
            p.linkHref,
            JSON.stringify(p.targets),
            startsAt,
            endsAt,
            p.priority,
            p.state,
            created0,
            created0,
            submittedAt,
            approvedAt,
            endedAt,
          ],
        );
        created += rows.length;
      }
    });
    return {
      created,
      existing: WEBSITE_PROMOTIONS.length - created,
      keys: WEBSITE_PROMOTIONS.map((p) => p.key),
    };
  },
);
