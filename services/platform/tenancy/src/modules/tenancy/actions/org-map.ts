import { academiesInReach, isOrgRole, orgCan } from "@academorix/domain";
import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../service-kit/authz";
import { coded, guard } from "../../../../../service-kit/errors";
import {
  AccountMemberRow,
  AccountRow,
  ScopeRow,
  TenantRow,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { tenantById } from "../services/tree.service";

/*
 * The organization map (R1-107, CTO brief 26 Nov): every academy in the caller's organization
 * reach (ADR 0030) with its live branches, each with its name, city and the stored pin
 * (`structure_nodes.profile.location`). Nothing is geocoded and no third party is called: a
 * branch without a stored pin is answered with `location: null`, so the console lists it but
 * draws no pin.
 *
 * Who: a member of the active academy's organization (`account_members`, read by the caller's
 * own user id, never from input) whose role may view it (`orgCan(role, "view")`: owner, admin,
 * viewer). An academy outside the member's reach is not in the answer at all, not a row, a
 * count or a hint. The endpoint takes no input: the organization is the active academy's.
 *
 * Each academy's branches are read inside that academy's own tenant transaction (RLS), never
 * across tenants at once. Sandboxes and academies being erased are not places on a map.
 */

export interface OrganizationMapBranchWire {
  scopeId: string;
  name: string;
  /** The branch's city as the academy wrote it; empty when none is stored. */
  city: string;
  /** The stored pin; null = no pin yet (listed, not drawn). */
  location: { lat: number; lng: number } | null;
}

export interface OrganizationMapAcademyWire {
  tenantId: string;
  name: string;
  slug: string;
  status: string;
  /** The academy's home data region (ADR 0046). */
  dataRegion: string;
  branches: OrganizationMapBranchWire[];
}

export interface OrganizationMapWire {
  organization: { id: string; name: string };
  academies: OrganizationMapAcademyWire[];
}

/** A stored pin only when it is a real coordinate; anything else reads as "no pin". */
export function storedPin(raw: unknown): { lat: number; lng: number } | null {
  if (typeof raw !== "object" || raw === null) return null;
  const lat: unknown = Reflect.get(raw, "lat");
  const lng: unknown = Reflect.get(raw, "lng");
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat, lng };
}

/** The city a branch profile stores, trimmed; empty when none. */
export function storedCity(raw: unknown): string {
  return typeof raw === "string" ? raw.trim() : "";
}

/** One academy's live branches with their pins, read under that academy's own tenant context. */
async function branchesOf(tenantId: string): Promise<OrganizationMapBranchWire[]> {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const nodes = await em.find(
      ScopeRow,
      { type: "branch", status: { $ne: "archived" } },
      { orderBy: { name: "asc" } },
    );
    if (nodes.length === 0) return [];
    const rows = await em.execute<{ scope_id: string; profile: unknown }[]>(
      `SELECT scope_id::text AS scope_id, profile FROM structure_nodes
        WHERE tenant_id = ?::uuid AND kind = 'branch'`,
      [fromPublicId("tenant", tenantId)],
    );
    const profiles = new Map(rows.map((r) => [toPublicId("scope", r.scope_id), r.profile]));
    return nodes.map((n) => {
      const profile = profiles.get(n.id);
      const field = (key: string): unknown =>
        typeof profile === "object" && profile !== null ? Reflect.get(profile, key) : undefined;
      return {
        scopeId: n.id,
        name: n.name,
        city: storedCity(field("city")),
        location: storedPin(field("location")),
      };
    });
  });
}

/** `GET /account/map` — the organization's academies in the caller's reach, with branch pins. */
export const organizationMap = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/account/map" },
  async (): Promise<OrganizationMapWire> =>
    guard(async () => {
      const a = tenantCaller();
      const { organization, academies } = await withGlobal(await getOrm(), async (em) => {
        const self = await tenantById(em, a.tenantID);
        const member = await em.findOne(AccountMemberRow, {
          accountId: self.accountId,
          userId: a.userID,
        });
        const role = member && isOrgRole(member.role) ? member.role : null;
        if (!member || role === null || !orgCan(role, "view"))
          throw coded.permissionDenied(
            "tenancy_only_organization_members_see_map",
            "Only members of the organization can see its map",
          );
        const org = await em.findOne(AccountRow, { id: self.accountId });
        if (!org) throw coded.notFound("tenancy_account_not_found", "account not found");
        const rows = await em.find(
          TenantRow,
          {
            accountId: self.accountId,
            sandboxOf: null,
            status: { $nin: ["erasing", "erased"] },
          },
          { orderBy: { name: "asc" } },
        );
        const reach = new Set(
          academiesInReach(
            { role, academyIds: member.academyIds ? [...member.academyIds] : null },
            rows.map((t) => t.id),
          ),
        );
        return {
          organization: { id: org.id, name: org.name },
          academies: rows.filter((t) => reach.has(t.id)),
        };
      });

      const out: OrganizationMapAcademyWire[] = [];
      for (const t of academies)
        out.push({
          tenantId: t.id,
          name: t.name,
          slug: t.slug,
          status: t.status,
          dataRegion: t.dataRegion,
          branches: await branchesOf(t.id),
        });
      return { organization, academies: out };
    }),
);
