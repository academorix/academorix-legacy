import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, type Header } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { PlanRow, ProductRow } from "../../../database/entities/entities";
import { tenantRoot, userActor, writeOp } from "../services/op";
import { getOrm } from "../../../database/orm";
import { staff } from "../services/shared";

/*
 * Sandbox → live catalogue copy (row 20.28). Called only by tenancy's `copy-to-live`, which
 * names the sandbox of the caller's live academy (the source is never client input). Copies
 * the academy's catalogue DEFINITIONS and nothing that moved money or belongs to a person:
 *
 *   membership_plans             name, cadence, price, currency, description, active
 *   products (session packs)     name, price, sessions, description, active
 *   price_versions of those      the price book entries (price, dates, terms, eligibility)
 *
 * Never copied: invoices, payments, subscriptions / memberships, wallets, ledger rows, refunds,
 * discounts with redemptions, PAYG rates, credit rules and booking-policy versions (their
 * selectors name the sandbox's own programmes, venues and coaches). Rows that name the
 * sandbox's own tree are stripped: a plan's team, its per-region prices, and a version's
 * scope paths / venues / coaches (the age, weekday and kind terms stay).
 *
 * Idempotent: an offer the live academy already has (same name; plans also same cadence) is
 * left exactly as it is, with its own price history; only missing offers are created, with
 * their versions. One `writeOp` on the live academy: the rows, its audit event and the
 * idempotency record commit together.
 */

export interface CatalogueCopyWire {
  plans: number;
  packs: number;
  priceVersions: number;
  /** Offers live already had (same name), left untouched. */
  existing: number;
}

interface VersionSource {
  offer_kind: string;
  offer_id: string;
  version: number;
  effective_from: string | Date;
  effective_until: string | Date | null;
  price_minor: string | number;
  currency: string;
  terms: unknown;
  eligibility: Record<string, unknown> | null;
}

const day = (d: string | Date | null) =>
  d === null ? null : typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10);

/** An eligibility without what only the sandbox's own tree can name. */
export function eligibilityForLive(e: Record<string, unknown> | null): Record<string, unknown> {
  if (!e) return {};
  const { scopePaths: _s, resourceIds: _r, coachIds: _c, ...rest } = e;
  return rest;
}

/** `POST /internal/commerce/sandbox/copy-catalogue` — the sandbox's plans and price list onto the caller's academy. */
export const copyCatalogueFromSandbox = api(
  { expose: false, auth: true, method: "POST", path: "/internal/commerce/sandbox/copy-catalogue" },
  async (req: {
    sourceTenantId: string;
    idempotencyKey: Header<"Idempotency-Key">;
  }): Promise<CatalogueCopyWire> =>
    guard(async () => {
      const a = tenantCaller();
      staff(a, "pricing.manage");
      if (req.sourceTenantId === a.tenantID)
        throw coded.invalidArgument(
          "commerce_source_and_target_are_same_academy",
          "source and target are the same academy",
        );
      fromPublicId("tenant", req.sourceTenantId); // a malformed id answers invalid_argument
      const orm = await getOrm();
      const source = await withTenant(orm, { tenantID: req.sourceTenantId }, async (em) => ({
        plans: await em.find(PlanRow, {}),
        packs: await em.find(ProductRow, { kind: "session_pack" }),
        versions: await em.execute<VersionSource[]>(
          `SELECT offer_kind, offer_id, version, effective_from, effective_until, price_minor,
                  currency, terms, eligibility
             FROM price_versions
            WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
              AND offer_kind IN ('plan', 'pack') AND archived_at IS NULL
            ORDER BY offer_kind, offer_id, version`,
        ),
      }));

      return writeOp(
        userActor(a),
        {
          op: "copyCatalogueFromSandbox",
          key: req.idempotencyKey,
          request: { sourceTenantId: req.sourceTenantId },
        },
        async (tx) => {
          const out: CatalogueCopyWire = { plans: 0, packs: 0, priceVersions: 0, existing: 0 };
          // source offer uuid → live offer uuid, for offers created here only.
          const created = new Map<string, string>();

          const livePlans = await tx.em.find(PlanRow, {});
          for (const p of source.plans) {
            if (livePlans.some((l) => l.name === p.name && l.cadence === p.cadence)) {
              out.existing++;
              continue;
            }
            const row = tx.em.create(PlanRow, {
              id: newPublicId("plan"),
              tenantId: tx.tenantID as never,
              createdAt: tx.now,
              name: p.name,
              cadence: p.cadence,
              priceMinor: p.priceMinor,
              currency: p.currency,
              regionPrices: [],
              teamId: null,
              description: p.description,
              active: p.active,
            });
            created.set(`plan|${fromPublicId("plan", p.id)}`, fromPublicId("plan", row.id));
            out.plans++;
          }

          const livePacks = await tx.em.find(ProductRow, { kind: "session_pack" });
          for (const p of source.packs) {
            if (livePacks.some((l) => l.name === p.name)) {
              out.existing++;
              continue;
            }
            const row = tx.em.create(ProductRow, {
              id: newPublicId("product"),
              tenantId: tx.tenantID as never,
              createdAt: tx.now,
              kind: "session_pack",
              name: p.name,
              description: p.description,
              priceMinor: p.priceMinor,
              currency: p.currency,
              returnWindowDays: p.returnWindowDays ?? null,
              variants: [],
              sessions: p.sessions ?? null,
              active: p.active,
            });
            created.set(`pack|${fromPublicId("product", p.id)}`, fromPublicId("product", row.id));
            out.packs++;
          }
          // The new offers must exist before their versions reference them.
          await tx.em.flush();

          for (const v of source.versions) {
            const offer = created.get(`${v.offer_kind}|${v.offer_id}`);
            if (!offer) continue;
            await tx.em.execute(
              `INSERT INTO price_versions (id, tenant_id, offer_kind, offer_id, version,
                 effective_from, effective_until, price_minor, currency, terms, eligibility,
                 created_by, created_at)
               VALUES (?, NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?, ?,
                 ?, ?, ?::jsonb, ?::jsonb, ?, ?)`,
              [
                fromPublicId("priceVersion", newPublicId("priceVersion")),
                v.offer_kind,
                offer,
                v.version,
                day(v.effective_from),
                day(v.effective_until),
                Number(v.price_minor),
                v.currency,
                JSON.stringify(v.terms ?? {}),
                JSON.stringify(eligibilityForLive(v.eligibility)),
                a.userID ? fromPublicId("user", a.userID) : null,
                tx.now.toISOString(),
              ],
            );
            out.priceVersions++;
          }

          await tx.audit({
            action: "sandbox.catalogue_copied",
            scopePath: await tenantRoot(tx),
            target: { type: "settings", id: tx.tenantID, label: "Sandbox catalogue → live" },
            changes: [
              { field: "plans", after: out.plans, class: "public" },
              { field: "packs", after: out.packs, class: "public" },
              { field: "priceVersions", after: out.priceVersions, class: "public" },
            ],
          });
          return out;
        },
      );
    }),
);
