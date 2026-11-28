import type { Id, SchedulingResource } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api, type Query } from "encore.dev/api";
import { scheduling, settings } from "~encore/clients";

import { can, requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotencyActor, idempotent } from "../../lib/idempotency";
import { recordAudit } from "./audit-publish";
import {
  BUILDING_PROVIDER_KEYS,
  BUILDING_SYSTEMS,
  providerOf,
  readBuilding,
  venueProvidersFrom,
  withVenueProviders,
  type BuildingProviderKey,
  type BuildingSystem,
  type BuildingSystemWire,
} from "./building-providers";
import { idempotencyStore } from "./cache";
import { getOrm } from "./orm";
import { FACILITIES_SETTINGS_PREFIX } from "./settings-definitions";
import {
  actorIdOf,
  publishedModelOf,
  resourcesOf,
  supportReason,
  venueOr404,
  type Resource,
} from "./venues";

/*
 * The building layer of Venue in 3D (V13, ACA-1226; CTO decision 26 Nov 2026): lights, gates, air conditioning and
 * pool of a venue, read through the provider chosen for it (`building-providers.ts`). FIRST RELEASE: READ-ONLY STATUS.
 * There is no command endpoint; switching a light or opening a gate comes later, behind a confirmation and the audit.
 *
 * `facilities.view` at the venue's scope reads; `facilities.manage` there chooses the providers (the setting
 * `facilities.building.providers`, one entry per venue). Tenant and scope come from the session; a venue the caller
 * cannot see is `not_found`. Places and readings only: no person is ever part of the answer.
 */

const BUILDING_KEY = "facilities.building.providers";

export type { BuildingSystemWire };

export interface VenueBuildingWire {
  venueId: string;
  /** The moment the readings are for (ISO 8601). */
  at: string;
  /** Lights, gates, AC, pool, in that order. A venue with no published shape has no points. */
  systems: BuildingSystemWire[];
  /** The provider keys a manager can choose from (labels are the client's words). */
  providers: BuildingProviderKey[];
  /** Always true in this release: status only, no commands. */
  readOnly: boolean;
  /** The server's answer to "may this caller choose the providers" (facilities.manage at the venue's scope). */
  canManage: boolean;
  /** The branch's time zone, to show the moment on its clock. */
  timeZone: string;
}

/** The stored map, read with the academy's own tenant. */
async function storedProviders(tenantId: string): Promise<unknown> {
  const { entries } = await settings.tenantValuesInternal({
    tenantId,
    prefix: FACILITIES_SETTINGS_PREFIX,
  });
  return entries.find((e) => e.key === BUILDING_KEY)?.value ?? {};
}

/** The venue (or not_found), its published shape and the branch's zone: one read of scheduling. */
async function venueContext(venueId: string) {
  const a = tenantCaller();
  const now = Date.now();
  const occ = await scheduling.occupancy({
    from: new Date(now).toISOString(),
    to: new Date(now + 60_000).toISOString(),
  });
  const all: Resource[] = occ.resources.map((r) => ({
    ...r,
    id: r.id as Id<"resource">,
    kind: r.kind as SchedulingResource["kind"],
    branchScopeId: r.branchScopeId as Id<"scope">,
    parentId: (r.parentId ?? null) as Id<"resource"> | null,
    staffId: (r.staffId ?? null) as Id<"staff"> | null,
    sportKeys: r.sportKeys as SchedulingResource["sportKeys"],
  }));
  const venue = venueOr404(all, a, venueId);
  const orm = await getOrm();
  const model = await withTenant(orm, a, (em) => publishedModelOf(em, venue.id));
  return { a, venue, model, timeZone: occ.timeZone };
}

async function buildingWire(venueId: string, at: number): Promise<VenueBuildingWire> {
  const { a, venue, model, timeZone } = await venueContext(venueId);
  const providers = venueProvidersFrom(await storedProviders(a.tenantID), venue.id);
  const systems: BuildingSystemWire[] = model
    ? await readBuilding({ venueId: venue.id, at, model, timeZone, providers })
    : BUILDING_SYSTEMS.map((system) => {
        const p = providerOf(providers[system]);
        return {
          system,
          provider: p?.key ?? null,
          simulated: p?.simulated ?? false,
          state: p ? "connected" : "not_connected",
          points: [],
        };
      });
  return {
    venueId: venue.id,
    at: new Date(at).toISOString(),
    systems,
    providers: [...BUILDING_PROVIDER_KEYS],
    readOnly: true,
    canManage: can(a, "facilities.manage", venue.scopePath),
    timeZone,
  };
}

/** `at` is an ISO 8601 moment; absent means now. */
function momentOf(at: string | undefined): number {
  if (at == null || at === "" || at === "now") return Date.now();
  const ms = Date.parse(at);
  if (!Number.isFinite(ms))
    // the live page's own code: the same refusal for the same `at` parameter
    throw coded.invalidArgument("facilities_venue_live_at_is_iso", "at is an ISO 8601 time");
  return ms;
}

/** The building's status: every system of the venue through its provider. Read-only. `facilities.view`. */
export const venueBuilding = api(
  { expose: true, auth: true, method: "GET", path: "/facilities/venues/:venueId/building" },
  async (req: { venueId: string; at?: Query<string> }): Promise<VenueBuildingWire> =>
    guard(async () => buildingWire(req.venueId, momentOf(req.at))),
);

export interface SetVenueBuildingProvidersRequest {
  idempotencyKey: string;
  venueId: string;
  /** A provider key per system; null removes the system's provider; a system left out keeps its own. */
  lights?: string | null;
  gates?: string | null;
  ac?: string | null;
  pool?: string | null;
}

/**
 * Choose the vendor of each system for one venue (CTO: vendor chosen per venue). `facilities.manage` at the venue's
 * scope. Only the provider is stored, never a credential; the change lands in the settings history (who + when) and
 * the audit (system and provider key only).
 */
export const setVenueBuildingProviders = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/facilities/venues/:venueId/building/providers",
  },
  async (req: SetVenueBuildingProvidersRequest): Promise<VenueBuildingWire> =>
    guard(async () => {
      const a = tenantCaller();
      const patch: Partial<Record<BuildingSystem, BuildingProviderKey | null>> = {};
      for (const system of BUILDING_SYSTEMS) {
        const v = req[system];
        if (v === undefined) continue;
        if (v === null) {
          patch[system] = null;
          continue;
        }
        const p = providerOf(v);
        if (!p || !p.systems.includes(system))
          throw coded.invalidArgument(
            "facilities_invalid_argument",
            `no provider ${v} for ${system}`,
          );
        patch[system] = p.key;
      }
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setVenueBuildingProviders",
          key: req.idempotencyKey,
        },
        async () => {
          const all = await resourcesOf();
          const v = venueOr404(all, a, req.venueId);
          requirePermission(a, "facilities.manage", v.scopePath);
          const stored = await storedProviders(a.tenantID);
          const before = venueProvidersFrom(stored, v.id);
          const next = withVenueProviders(stored, v.id, patch);
          const after = next[v.id] ?? {};
          const changed = BUILDING_SYSTEMS.filter(
            (s) => (before[s] ?? null) !== (after[s] ?? null),
          );
          if (changed.length) {
            await settings.importLegacyOverrides({
              rows: [{ layer: "tenant", tenantId: a.tenantID, key: BUILDING_KEY, value: next }],
              actor: actorIdOf(a),
            });
            await recordAudit(a, a.tenantID, {
              action: "setting.changed",
              scopePath: v.scopePath,
              target: { type: "setting", id: BUILDING_KEY, label: v.name },
              changes: changed.map((s) => ({
                field: `building.${s}`,
                before: before[s] ?? null,
                after: after[s] ?? null,
                class: "public" as const,
              })),
              reason: supportReason(a),
              idempotencyKey: req.idempotencyKey,
            });
          }
          return buildingWire(v.id, Date.now());
        },
      );
    }),
);
