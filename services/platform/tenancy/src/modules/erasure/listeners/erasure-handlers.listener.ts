import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager, MikroORM } from "@mikro-orm/postgresql";
import { Subscription } from "encore.dev/pubsub";

import { handleTenantErasure, type TenantErasureResult } from "#lib/tenant-erasure";
import {
  tenantErasureHandled,
  tenantErasureRequested,
  type TenantErasureRequestedV1,
} from "../../../infra/topics";
import { recordSystemAudit } from "../../tenancy/functions/audit-publish.function";
import { getOrm } from "../../../database/orm";

/*
 * tenancy's own part of tenant erasure (apps/academorix/docs/src/internal/policies/tenant-erasure.md): on `due`, hard-delete
 * the academy's tenant-owned tables — the scope tree, structure (teams, seasons, staff
 * directory, assignments, transfers), scope settings, plans, subscriptions, custom domains and
 * sample records, staff official photos — and the global routing row in custom_domain_index and
 * the academy's staff-photo purge schedule row.
 *
 * Requirements (ACA-2165): the review items and their trail are deleted with the academy (the
 * documents go with the academy's files, which platform/files erases), and `tenants.verified_at`
 * with the registry row. RETAINED: `agreement_acceptances`, the signed record of the Terms, DPA,
 * privacy notice and founding agreement (version, signer, time, document hash), kept for the
 * contract's retention period; its trigger refuses the delete, and a signer's own account erasure
 * replaces only their typed name with `erased`.
 *
 * RETAINED: `business_entities` (account-shared statutory issuer data — its legal name and tax
 * numbers sit on the invoices commerce keeps) and the global registry rows themselves
 * (`tenants`, `accounts`, `account_members`): the academy stays `erasing` until a later slice
 * flips it to `erased` once every service has reported. `requested` / `cancelled` change
 * nothing. Idempotent: a redelivery deletes zero rows.
 */
export const RETAINED_TABLES = ["business_entities", "agreement_acceptances"] as const;

/**
 * An organisation's hub is the organisation's, not the academy's that saved it last: `org_site_hubs`
 * and the hub's own domain rows are stamped with that academy (`tenant_id`), so the generic erasure
 * below would delete the whole organisation's hub with it. Like `business_entities`, the row stays:
 * the erased academy leaves the hub's list, and the hub (and its domain) move to another academy of
 * the same organisation that has no erasure requested. A sweep publishes every due message before it
 * marks any academy `erasing`, so the heir is picked among `active` academies only: one that is
 * `closing` (its owner asked, whether or not its day has come) or later is never chosen. When none
 * is left, the organisation has nothing to keep: the hub and its domain go with the academy (the
 * generic erasure below deletes them; the answer is `heir: null`). Idempotent.
 *
 * An heir found closed under the lock (ACA-931) is passed over and the next active academy of the
 * organisation is tried, so a sibling's close racing the erasure never costs the organisation its hub
 * while another academy stays open. Every heir passed over is excluded from the next pick, so the loop
 * ends: at most once per academy of the organisation.
 */
export async function keepOrganisationHub(
  orm: MikroORM,
  tenantId: string,
): Promise<{ unlisted: number; heir: string | null }> {
  const tid = fromPublicId("tenant", tenantId);
  const passed: string[] = [];
  let heir = await pickHeir(orm, tid, passed);
  // No other academy: the organisation has nothing left to keep, the generic erasure deletes it.
  while (heir) {
    const kept = await moveHubTo(orm, tid, heir);
    if (kept) {
      await auditKept(tenantId, toPublicId("tenant", heir), kept);
      return { unlisted: kept.off, heir };
    }
    passed.push(heir);
    heir = await pickHeir(orm, tid, passed);
  }
  return { unlisted: 0, heir: null };
}

/**
 * The first `active` academy (by address) of the erased academy's organisation, other than the erased
 * one and the ones passed over. A read of the registry only: the caller re-checks it under a lock.
 */
async function pickHeir(
  orm: MikroORM,
  tid: string,
  passed: readonly string[],
): Promise<string | null> {
  const heirs = await withGlobal(orm, (em) =>
    em.execute<{ id: string }[]>(
      `SELECT o.id::text AS id FROM tenants o JOIN tenants t ON t.account_id = o.account_id
        WHERE t.id = ?::uuid AND o.id <> t.id AND o.status = 'active'
          AND NOT (o.id = ANY(?::uuid[]))
        ORDER BY o.slug LIMIT 1`,
      [tid, `{${passed.join(",")}}`],
    ),
  );
  return heirs[0]?.id ?? null;
}

/**
 * `org_site_hubs` is account-owned: its policy shows every row of the organisation but only lets an
 * academy write rows stamped with itself, so the heir rewrites them, stamping itself as it takes the
 * erased academy off the list.
 *
 * One transaction holds the heir check, the hub row and the hub's domains (SITE-T04, ACA-931): when
 * two academies of the organisation close at once, the other one's closing (a `FOR UPDATE` of its
 * registry row) waits on the share lock until both moves have committed, so the hub and its domain
 * never land on an academy that is closing and never split between the hub row on the heir and the
 * domain left with the erased academy. Nothing is written for another academy outside it. `null`
 * when the heir is no longer active: nothing was written.
 */
async function moveHubTo(
  orm: MikroORM,
  tid: string,
  heir: string,
): Promise<{ off: number; moved: number } | null> {
  return withTenant(orm, { tenantID: toPublicId("tenant", heir) }, async (em) => {
    // The heir is checked again under a share lock in the same transaction that writes the hub's rows:
    // between the pick and this write it may have been closed (a sweep publishes every due message
    // before it marks any academy `erasing`). The lock is held until the transaction ends.
    const still = await em.execute(
      `SELECT 1 FROM tenants WHERE id = ?::uuid AND status = 'active' FOR SHARE`,
      [heir],
    );
    if (!still.length) return null;
    const hubs = await em.execute<{ n: number }[]>(
      `WITH u AS (UPDATE org_site_hubs SET academy_ids = array_remove(academy_ids, ?::uuid), tenant_id = ?::uuid
        WHERE tenant_id = ?::uuid OR ?::uuid = ANY(academy_ids) RETURNING 1)
       SELECT count(*)::int AS n FROM u`,
      [tid, heir, tid, tid],
    );
    return { off: hubs[0]?.n ?? 0, moved: await moveHubDomains(em, tid, heir) };
  });
}

/** A record in the heir academy's log (follow-up 36): ids and counts only, never a name or an address. */
async function auditKept(
  tenantId: string,
  heirPublic: string,
  kept: { off: number; moved: number },
): Promise<void> {
  if (kept.off + kept.moved === 0) return;
  await recordSystemAudit(heirPublic, "Tenancy", {
    action: "org_site_hub.kept_after_erasure",
    scopePath: "root",
    target: {
      type: "settings",
      id: `org_site_hub:${tenantId}`,
      label: "Organisation website hub",
    },
    changes: [
      { field: "hubsUnlisted", before: null, after: String(kept.off), class: "public" },
      { field: "domainsMoved", before: null, after: String(kept.moved), class: "public" },
    ],
    dedupeKey: `org-site-hub-kept:${tenantId}:${heirPublic}`,
  });
}

/**
 * The hub's own domain rows live in `custom_domains`, whose policy confines every statement to one
 * academy, so a row cannot be re-stamped in place. It runs inside the caller's transaction (the one
 * that re-checked the heir under a share lock and moved the hub row), so no row is ever lost between
 * the steps: as the erased academy it deletes the rows and takes their values back in the same
 * statement (a concurrent redelivery deletes nothing and so writes nothing back), then it switches
 * the transaction's academy back to the heir and writes them back with the heir's `tenant_id`; the
 * routing index follows. It leaves the transaction as the heir. Idempotent: a second run finds no hub
 * row left in the erased academy.
 *
 * The heir may already hold a row for the same host name (several academies may hold a pending one).
 * Never a failure: the hub's verified row replaces the heir's row; the hub's pending row yields to
 * the heir's (any row of the heir's for that name wins over a pending hub row), and the dropped
 * row's routing entry goes with it.
 */
async function moveHubDomains(
  em: EntityManager,
  erasedUuid: string,
  heirUuid: string,
): Promise<number> {
  await em.execute(`select set_config('app.tenant_id', ?, true)`, [erasedUuid]);
  const rows = await em.execute<{ id: string; hostname: string; status: string; doc: string }[]>(
    `DELETE FROM custom_domains d WHERE d.purpose = 'hub'
     RETURNING d.id::text AS id, d.hostname, d.status, to_jsonb(d)::text AS doc`,
  );
  await em.execute(`select set_config('app.tenant_id', ?, true)`, [heirUuid]);
  let kept = 0;
  for (const r of rows) {
    const held = await em.execute<{ id: string }[]>(
      `SELECT id::text AS id FROM custom_domains WHERE hostname = ?`,
      [r.hostname],
    );
    if (held.length && r.status !== "verified") {
      // The heir's row for this name stays; the hub's pending row is dropped with its routing entry.
      await em.execute(`DELETE FROM custom_domain_index WHERE domain_id = ?::uuid`, [r.id]);
      continue;
    }
    for (const h of held) {
      await em.execute(`DELETE FROM custom_domains WHERE id = ?::uuid`, [h.id]);
      await em.execute(`DELETE FROM custom_domain_index WHERE domain_id = ?::uuid`, [h.id]);
    }
    await em.execute(
      `INSERT INTO custom_domains
         SELECT (jsonb_populate_record(NULL::custom_domains,
                  ?::jsonb || jsonb_build_object('tenant_id', ?::text, 'created_by_name', NULL::text))).*`,
      [r.doc, heirUuid],
    );
    await em.execute(
      `UPDATE custom_domain_index SET tenant_id = ?::uuid WHERE domain_id = ?::uuid`,
      [heirUuid, r.id],
    );
    kept++;
  }
  return kept;
}

export async function onTenantErasure(
  msg: TenantErasureRequestedV1,
): Promise<TenantErasureResult | null> {
  if (msg.version === 1 && msg.kind === "due")
    await keepOrganisationHub(await getOrm(), msg.tenantId);
  return handleTenantErasure(
    (m) => tenantErasureHandled.publish(m),
    "tenancy",
    await getOrm(),
    msg,
    {
      retained: RETAINED_TABLES,
      globalTables: { custom_domain_index: "tenant_id", staff_photo_purge_schedule: "tenant_id" },
    },
  );
}

export const _tenantErasure = new Subscription(tenantErasureRequested, "tenancy-tenant-erasure", {
  handler: onTenantErasure,
});
