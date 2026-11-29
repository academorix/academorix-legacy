import {
  invoicingEntityFor,
  type BusinessEntity as DomainEntity,
  type Id,
} from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { BusinessEntityRow, ScopeRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * Internal (added for the commerce service, agent-be-money): the business entity a scope
 * invoices through — its own assignment, else the nearest ancestor's — so commerce can apply the
 * right VAT regime (the entity's country) and print the right seller on the invoice / ZATCA data.
 */

export interface InvoicingEntityWire {
  id: string;
  accountId: string;
  legalName: string;
  country: string;
  type: string;
  vatNumber: string | null;
  /** unconfirmed | not_registered | registered. */
  vatStatus: string;
  /** VAT applies to invoices issued on or after this day; null = always (when registered). */
  vatEffectiveFrom: string | null;
  crNumber: string | null;
  address: string;
  status: string;
}

export interface InvoicingEntityResult {
  scopeId: string;
  scopePath: string;
  entity: InvoicingEntityWire | null;
  /** The ancestor scope the entity was inherited from; null when assigned to the scope itself. */
  inheritedFrom: string | null;
  /**
   * The commercial region (reg_…) of the nearest branch at or above the scope (row 20.18:
   * regional membership prices); null when none was set.
   */
  regionId: string | null;
}

export const invoicingEntity = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/invoicing-entity" },
  async (req: { scopeId?: string; scopePath?: string }): Promise<InvoicingEntityResult> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        if (!req.scopeId && !req.scopePath)
          throw coded.invalidArgument(
            "tenancy_give_scopeid_or_scopepath",
            "give scopeId or scopePath",
          );
        const node = req.scopeId
          ? await em.findOne(ScopeRow, { id: req.scopeId as never })
          : await em.findOne(ScopeRow, { path: req.scopePath! });
        if (!node || node.status === "archived")
          throw coded.notFound("tenancy_scope_not_found", "scope not found");
        const ancestors = await em.execute<{ id: string }[]>(
          `SELECT id::text AS id FROM scopes WHERE tenant_id = ?::uuid AND path @> ?::ltree AND path <> ?::ltree ORDER BY nlevel(path) DESC`,
          [fromPublicId("tenant", a.tenantID), node.path, node.path],
        );
        const ancestorIds = ancestors.map((r) => toPublicId("scope", r.id) as Id<"scope">);
        const rows = await em.find(BusinessEntityRow, {});
        const vatOf = new Map(
          rows.map((r) => [
            r.id as string,
            {
              status: r.vatStatus ?? "unconfirmed",
              from: r.vatEffectiveFrom ? String(r.vatEffectiveFrom).slice(0, 10) : null,
            },
          ]),
        );
        const entities: DomainEntity[] = rows.map((e) => ({
          id: e.id as DomainEntity["id"],
          accountId: e.accountId as DomainEntity["accountId"],
          legalName: e.legalName,
          country: e.country,
          type: e.type as DomainEntity["type"],
          vatNumber: e.vatNumber ?? null,
          crNumber: e.crNumber ?? null,
          address: e.address,
          status: e.status as DomainEntity["status"],
          assignedScopeIds: [...e.assignedScopeIds] as Id<"scope">[],
        }));
        const hit = invoicingEntityFor(node.id as Id<"scope">, ancestorIds, entities);
        const region = await em.execute<{ region_id: string | null }[]>(
          `SELECT n.profile->>'regionId' AS region_id
             FROM structure_nodes n JOIN scopes s ON s.id = n.scope_id
            WHERE n.tenant_id = ?::uuid AND s.path @> ?::ltree AND n.profile->>'regionId' IS NOT NULL
            ORDER BY nlevel(s.path) DESC LIMIT 1`,
          [fromPublicId("tenant", a.tenantID), node.path],
        );
        return {
          scopeId: node.id,
          scopePath: node.path,
          regionId: region[0]?.region_id ?? null,
          inheritedFrom: hit?.inheritedFrom ?? null,
          entity: hit
            ? {
                id: hit.entity.id,
                accountId: hit.entity.accountId,
                legalName: hit.entity.legalName,
                country: hit.entity.country,
                type: hit.entity.type,
                vatNumber: hit.entity.vatNumber,
                vatStatus: vatOf.get(hit.entity.id)?.status ?? "unconfirmed",
                vatEffectiveFrom: vatOf.get(hit.entity.id)?.from ?? null,
                crNumber: hit.entity.crNumber,
                address: hit.entity.address,
                status: hit.entity.status,
              }
            : null,
        };
      });
    }),
);
