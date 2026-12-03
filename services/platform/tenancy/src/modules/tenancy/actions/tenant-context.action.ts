import {
  invoicingEntityFor,
  maskTaxNumber,
  missingTaxDetails,
  taxRegimeFor,
  zatcaReadiness,
  type BusinessEntity as DomainEntity,
  type Id,
} from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";

import { resolvePermissions } from "@academorix/iam";

import { can, tenantCaller, toIamGrants } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { requireStepUpFor } from "#lib/step-up-policy";
import type { TenantWire } from "#lib/contracts/tenancy";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  enrollmentCounts,
  read,
  type BranchWire,
  type RegionWire,
  type SeasonWire,
} from "./console.action";
import {
  BusinessEntityRow,
  ScopeRow,
  type BusinessEntity,
  type Scope,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { archiveTeamProfile, publishArchivedTeam } from "./structure.action";
import { stepUpReaders } from "../services/step-up-readers.service";
import { publishScope, tenantById, tenantWire } from "../services/tree.service";
import { gate } from "./gate";

/*
 * Reads and writes added for the console's remaining contract methods (OPS, 2026-10-03):
 *
 *   GET  /tenancy/tenant-context        `tenantContext` — tenant, regions, branches, seasons and
 *                                       the active season. Any member of the tenant: these are
 *                                       the names every screen labels rows with (no PII).
 *   POST /tenancy/archive/:resource     `archiveRecords` for teams and branches — the scope node
 *                                       is archived (never deleted); refused while something
 *                                       live hangs off it. Athletes, seasons and business
 *                                       entities archive through their own endpoints.
 *   POST /internal/tenancy/invoicing-map every business entity (tax numbers masked) and the
 *                                       entity each organization / branch invoices through, for
 *                                       commerce's Invoicing & tax screen.
 */

export interface TenantContextWire {
  tenant: TenantWire;
  regions: RegionWire[];
  branches: BranchWire[];
  seasons: SeasonWire[];
  activeSeasonId: string | null;
}

/** `GET /tenancy/tenant-context` — the active tenant with its regions, branches and seasons. */
export const tenantContext = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/tenant-context" },
  async (): Promise<TenantContextWire> =>
    guard(async () => {
      const a = tenantCaller();
      return read(a, async (em, x) => {
        fromPublicId("tenant", a.tenantID); // validates the id (throws on a malformed one)
        return {
          tenant: tenantWire(await tenantById(em, a.tenantID)),
          regions: x.regions,
          branches: x.branches.map(({ path: _p, ...b }) => b),
          seasons: x.seasons,
          activeSeasonId: x.seasons.find((s) => s.status === "active")?.id ?? null,
        };
      });
    }),
);

// --- archive (teams, branches) ---------------------------------------------------------------------

interface ArchiveStructureRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  resource: string;
  ids: string[];
}

export interface ArchiveResultWire {
  archived: string[];
  failed: { id: string; reason: string }[];
}

const MAX_ARCHIVE = 200;

/**
 * `POST /tenancy/archive/:resource` — teams or branches (`structure.edit` on the node). Each id
 * succeeds or fails on its own; an already-archived one succeeds. A team with athletes still
 * enrolled, or a branch with active teams, is refused with the reason.
 */
export const archiveStructure = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/tenancy/archive/:resource" },
  async (req: ArchiveStructureRequest): Promise<ArchiveResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("structure", a.tenantID);
      if (req.resource !== "teams" && req.resource !== "branches")
        throw coded.invalidArgument(
          "tenancy_cannot_be_archived_here",
          `${req.resource} can't be archived here`,
        );
      const ids = [...new Set(req.ids)];
      if (!ids.length)
        throw coded.invalidArgument(
          "tenancy_select_at_least_one_record",
          "select at least one record",
        );
      if (ids.length > MAX_ARCHIVE)
        throw coded.invalidArgument("tenancy_at_most_at_time", `at most ${MAX_ARCHIVE} at a time`);
      // Permission before existence: without structure.edit anywhere, no id is even looked up.
      if (!resolvePermissions(toIamGrants(a), null).mayHave("structure.edit"))
        throw coded.permissionDenied(
          "tenancy_missing_permission_structure_edit",
          "missing permission structure.edit",
        );
      // ACA-3565: deleting (archiving) a team asks "Confirm it's you" when the academy chose so.
      if (req.resource === "teams")
        await requireStepUpFor(a, "teamDelete", stepUpReaders(a.tenantID));
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `archiveStructure:${req.resource}`,
          key: req.idempotencyKey,
        },
        async () => {
          const archived: string[] = [];
          const failed: { id: string; reason: string }[] = [];
          for (const id of ids) {
            try {
              if (req.resource === "teams") await archiveTeam(a, id);
              else await archiveBranch(a, id);
              archived.push(id);
            } catch (e) {
              if (e instanceof APIError && e.code === "permission_denied") throw e;
              failed.push({ id, reason: e instanceof Error ? e.message : "failed" });
            }
          }
          return { archived, failed };
        },
      );
    }),
);

type Caller = ReturnType<typeof tenantCaller>;

async function archiveTeam(a: Caller, teamId: string): Promise<void> {
  const scopeId = toPublicId("scope", fromPublicId("team", teamId));
  const counts = await enrollmentCounts(a.tenantID, [teamId]);
  const enrolled = counts[teamId] ?? 0;
  const orm = await getOrm();
  const out = await withTenant(orm, a, async (em) => {
    const node = await scopeOr404(em, scopeId, "team");
    if (!can(a, "structure.edit", node.path))
      throw coded.permissionDenied(
        "tenancy_missing_permission_structure_edit",
        "missing permission structure.edit",
      );
    if (enrolled > 0)
      throw coded.failedPrecondition(
        "tenancy_has_athlete_enrolled_transfer_them_first",
        `${node.name} has ${enrolled} athlete${enrolled === 1 ? "" : "s"} enrolled — transfer them first`,
      );
    const profile = await archiveTeamProfile(em, teamId, fromPublicId("tenant", a.tenantID));
    const wasLive = node.status !== "archived";
    if (wasLive) {
      node.status = "archived";
      node.updatedAt = new Date();
      await em.flush();
    }
    return { node, profile, wasLive };
  });
  if (out.wasLive) await publishScope(a.tenantID, out.node, "archived");
  if (out.profile) await publishArchivedTeam(a.tenantID, out.profile);
  if (out.wasLive || out.profile)
    await recordAudit(a, a.tenantID, {
      action: "team.archived",
      scopePath: out.node.path,
      target: { type: "team", id: teamId, label: out.node.name },
      changes: [{ field: "status", before: "active", after: "archived", class: "public" }],
    });
}

async function archiveBranch(a: Caller, scopeId: string): Promise<void> {
  fromPublicId("scope", scopeId);
  const orm = await getOrm();
  const out = await withTenant(orm, a, async (em) => {
    const node = await scopeOr404(em, scopeId, "branch");
    if (!can(a, "structure.edit", node.path))
      throw coded.permissionDenied(
        "tenancy_missing_permission_structure_edit",
        "missing permission structure.edit",
      );
    if (node.status === "archived") return null;
    const [live] = await em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM scopes
        WHERE tenant_id = ?::uuid AND type = 'team' AND status <> 'archived' AND path <@ ?::ltree AND path <> ?::ltree`,
      [fromPublicId("tenant", a.tenantID), node.path, node.path],
    );
    const teams = live?.n ?? 0;
    if (teams > 0)
      throw coded.failedPrecondition(
        "tenancy_still_has_active_team_archive",
        `${node.name} still has ${teams} active team${teams === 1 ? "" : "s"} — archive or move them first`,
      );
    node.status = "archived";
    node.updatedAt = new Date();
    await em.flush();
    return node;
  });
  if (!out) return;
  await publishScope(a.tenantID, out, "archived");
  await recordAudit(a, a.tenantID, {
    action: "branch.archived",
    scopePath: out.path,
    target: { type: "branch", id: out.id, label: out.name },
    changes: [{ field: "status", before: "active", after: "archived", class: "public" }],
  });
}

async function scopeOr404(
  em: Parameters<Parameters<typeof withTenant>[2]>[0],
  scopeId: string,
  type: "team" | "branch",
): Promise<Scope> {
  const node = await em.findOne(ScopeRow, { id: scopeId, type });
  if (!node) throw coded.notFound("tenancy_not_found", `${type} not found`);
  return node;
}

// --- internal: invoicing map -----------------------------------------------------------------------

export interface InvoicingMapEntityWire {
  id: string;
  legalName: string;
  country: string;
  type: string;
  status: string;
  assignedScopeIds: string[];
  vatNumberMasked: string;
  crNumberMasked: string;
  /** Tax details still missing to invoice (`missingTaxDetails`) — the numbers never leave here. */
  missing: string[];
  /** ZATCA seller identity gaps (name, KSA VAT format, CRN); the national address is commerce's. */
  zatcaIdentityMissing: string[];
}

export interface InvoicingMapScopeWire {
  scopeId: string;
  name: string;
  kind: string;
  depth: number;
  entityId: string | null;
  inheritedFrom: string | null;
}

/**
 * Every business entity (tax numbers masked) and, for each live organization / branch / region
 * node, the entity it invoices through (own or inherited). Commerce gates the caller.
 */
export const invoicingMap = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/invoicing-map" },
  async (): Promise<{ entities: InvoicingMapEntityWire[]; scopes: InvoicingMapScopeWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(BusinessEntityRow, {}, { orderBy: { legalName: "asc" } });
        const nodes = (await em.find(ScopeRow, { status: { $ne: "archived" } })).sort((x, y) =>
          x.path.localeCompare(y.path),
        );
        const entities = rows.map(domainEntity);
        const byPath = new Map(nodes.map((n) => [n.path, n]));
        return {
          entities: rows.map((e) => ({
            id: e.id,
            legalName: e.legalName,
            country: e.country,
            type: e.type,
            status: e.status,
            assignedScopeIds: [...e.assignedScopeIds],
            vatNumberMasked: maskTaxNumber(e.vatNumber),
            crNumberMasked: maskTaxNumber(e.crNumber),
            missing: missingTaxDetails(domainEntity(e)),
            zatcaIdentityMissing:
              taxRegimeFor(e.country).eInvoicing === "zatca"
                ? zatcaReadiness({
                    name: e.legalName,
                    vatNumber: e.vatNumber ?? null,
                    crNumber: e.crNumber ?? null,
                    address: null,
                  }).filter((m) => m !== "National address")
                : [],
          })),
          scopes: nodes
            .filter((n) => n.type !== "team")
            .map((n) => {
              const parts = n.path.split(".");
              const ancestors = parts
                .slice(0, -1)
                .map((_, i) => byPath.get(parts.slice(0, i + 1).join("."))?.id)
                .filter((id): id is string => !!id)
                .reverse()
                .map(scopeIdOf);
              const hit = invoicingEntityFor(scopeIdOf(n.id), ancestors, entities);
              return {
                scopeId: n.id,
                name: n.name,
                kind: n.type,
                depth: parts.length - 1,
                entityId: hit?.entity.id ?? null,
                inheritedFrom: hit?.inheritedFrom ?? null,
              };
            }),
        };
      });
    }),
);

const scopeIdOf = (id: string): Id<"scope"> => id;

function domainEntity(e: BusinessEntity): DomainEntity {
  return {
    id: e.id,
    accountId: e.accountId,
    legalName: e.legalName,
    country: e.country,
    type: e.type === "individual" ? "individual" : "company",
    vatNumber: e.vatNumber ?? null,
    crNumber: e.crNumber ?? null,
    address: e.address,
    status: e.status === "archived" ? "archived" : "active",
    assignedScopeIds: e.assignedScopeIds.map(scopeIdOf),
  };
}
