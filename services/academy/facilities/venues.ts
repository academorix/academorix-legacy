import { resourceAncestors, type Id, type SchedulingResource } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { checkVenue, parseVenueModel, type VenueModel } from "@academorix/venue";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Query } from "encore.dev/api";
import { scheduling } from "~encore/clients";

import { can, requirePermission, tenantCaller } from "../../lib/authz";
import { coded, guard } from "../../lib/errors";
import { idempotencyActor, idempotent } from "../../lib/idempotency";
import { announce, recordChange } from "../../lib/realtime/changes";
import { recordChanged } from "../../platform/live/events";
import { recordAudit } from "./audit-publish";
import { idempotencyStore } from "./cache";
import { VenueModelRow, VenueVersionRow, type VenueModelRecord } from "./entities";
import { getOrm } from "./orm";

/*
 * Venue in 3D, step 1 (ADR 0058; VENUE-3D-REQUIREMENTS D1 to D8): the shape of a venue as one
 * `VenueModel` document. A draft per venue (optimistic version), published versions that are kept
 * (restoring publishes again). `facilities.view` reads the published model at the venue's scope;
 * `facilities.manage` reads the draft and writes. Tenant and scope come from the session; the venue is a
 * scheduling resource of kind `venue` the caller can see. Places only: the model never holds a person.
 */

export type Resource = SchedulingResource & { scopePath: string };

export interface ScheduleSpaceWire {
  id: string;
  name: string;
  kind: string;
  parentId: string | null;
}

export interface VenueSummaryWire {
  venueId: string;
  name: string;
  /** not_set_up: no shape yet (D1); draft: drawn, never published; published: live. */
  status: "not_set_up" | "draft" | "published";
  publishedVersion: number | null;
  draftVersion: number;
  /** Schedule spaces under this venue, and how many of them have a shape (D8). */
  spaces: number;
  placed: number;
  canManage: boolean;
  updatedAt: string | null;
}

export interface VenueModelWire {
  venueId: string;
  name: string;
  status: VenueSummaryWire["status"];
  /**
   * The model asked for (a `VenueModel` of @academorix/venue): the published one, or the draft for a manager
   * who asked for it. Null = not set up. Typed `unknown` on the wire; the client package types it.
   */
  model: unknown;
  /** Which one it is. */
  source: "published" | "draft" | null;
  publishedVersion: number | null;
  draftVersion: number;
  /** The schedule's spaces under this venue (the names to link shapes to); places only. */
  scheduleSpaces: ScheduleSpaceWire[];
  /** Schedule spaces with no shape in the model returned (D8: "not placed yet"). */
  unplaced: string[];
  /** Fails of the model's own checks (sizes, overlaps, bounds); publishing is refused while any remains. */
  failing: string[];
  canManage: boolean;
  updatedAt: string | null;
}

export interface VenueVersionWire {
  version: number;
  publishedAt: string;
  publishedByUserId: string;
  note: string | null;
  restoredFrom: number | null;
  spaces: number;
  live: boolean;
}

const MINUTE = 60_000;

export async function resourcesOf(): Promise<Resource[]> {
  const now = Date.now();
  const occ = await scheduling.occupancy({
    from: new Date(now).toISOString(),
    to: new Date(now + MINUTE).toISOString(),
  });
  return occ.resources.map((r) => ({
    ...r,
    id: r.id as Id<"resource">,
    kind: r.kind as SchedulingResource["kind"],
    branchScopeId: r.branchScopeId as Id<"scope">,
    parentId: (r.parentId ?? null) as Id<"resource"> | null,
    staffId: (r.staffId ?? null) as Id<"staff"> | null,
    sportKeys: r.sportKeys as SchedulingResource["sportKeys"],
  }));
}

/** The schedule spaces that sit under a venue (any depth); coach lanes are not places. */
export function spacesUnder(all: Resource[], venueId: string): Resource[] {
  return all.filter(
    (r) =>
      r.kind !== "coach" &&
      r.id !== venueId &&
      resourceAncestors(r.id, all).includes(venueId as Id<"resource">),
  );
}

/** A venue the caller may see, or not_found (no existence leak across scopes or academies). */
export function venueOr404(
  all: Resource[],
  a: Parameters<typeof can>[0],
  venueId: string,
): Resource {
  const v = all.find((r) => r.id === venueId && r.kind === "venue");
  if (!v || !can(a, "facilities.view", v.scopePath))
    throw coded.notFound("facilities_venue_not_found", "venue not found");
  return v;
}

/** The published model of a venue (the live page's shape), or null while none is published. */
export async function publishedModelOf(
  em: EntityManager,
  venueId: string,
): Promise<VenueModel | null> {
  const row = await em.findOne(VenueModelRow, { venueId });
  if (row?.publishedVersion == null) return null;
  const live = await em.findOne(VenueVersionRow, { venueId, version: row.publishedVersion });
  return live?.model ?? null;
}

function statusOf(row: VenueModelRecord | null): VenueSummaryWire["status"] {
  if (!row) return "not_set_up";
  return row.publishedVersion == null ? "draft" : "published";
}

const scheduleWire = (r: Resource): ScheduleSpaceWire => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  parentId: r.parentId,
});

// --- reads ------------------------------------------------------------------------------------

export const venues = api(
  { expose: true, auth: true, method: "GET", path: "/facilities/venues" },
  async (): Promise<{ venues: VenueSummaryWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const all = await resourcesOf();
      const visible = all.filter(
        (r) => r.kind === "venue" && can(a, "facilities.view", r.scopePath),
      );
      const orm = await getOrm();
      const rows = await withTenant(orm, a, (em) => em.find(VenueModelRow, {}));
      const versions = await withTenant(orm, a, (em) =>
        em.find(VenueVersionRow, {}, { fields: ["venueId", "version", "model"] }),
      );
      return {
        venues: visible.map((v) => {
          const row = rows.find((x) => x.venueId === v.id) ?? null;
          const live =
            row?.publishedVersion != null
              ? versions.find((x) => x.venueId === v.id && x.version === row.publishedVersion)
              : undefined;
          const model = live?.model ?? row?.draft ?? null;
          const under = spacesUnder(all, v.id);
          const linked = new Set((model?.spaces ?? []).map((s) => s.resourceId).filter(Boolean));
          return {
            venueId: v.id,
            name: v.name,
            status: statusOf(row),
            publishedVersion: row?.publishedVersion ?? null,
            draftVersion: row?.draftVersion ?? 0,
            spaces: under.length,
            placed: under.filter((r) => linked.has(r.id)).length,
            canManage: can(a, "facilities.manage", v.scopePath),
            updatedAt: row?.updatedAt.toISOString() ?? null,
          };
        }),
      };
    }),
);

export const venueModel = api(
  { expose: true, auth: true, method: "GET", path: "/facilities/venues/:venueId/model" },
  async (req: { venueId: string; draft?: Query<boolean> }): Promise<VenueModelWire> =>
    guard(async () => {
      const a = tenantCaller();
      const all = await resourcesOf();
      const v = venueOr404(all, a, req.venueId);
      const canManage = can(a, "facilities.manage", v.scopePath);
      if (req.draft && !canManage) requirePermission(a, "facilities.manage", v.scopePath);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const row = await em.findOne(VenueModelRow, { venueId: v.id });
        const live =
          row?.publishedVersion != null
            ? await em.findOne(VenueVersionRow, { venueId: v.id, version: row.publishedVersion })
            : null;
        const useDraft = Boolean(req.draft) && row != null;
        const model = useDraft ? row!.draft : (live?.model ?? null);
        return modelWire(
          all,
          v,
          row,
          model,
          useDraft ? "draft" : live ? "published" : null,
          canManage,
        );
      });
    }),
);

function modelWire(
  all: Resource[],
  v: Resource,
  row: VenueModelRecord | null,
  model: VenueModel | null,
  source: VenueModelWire["source"],
  canManage: boolean,
): VenueModelWire {
  const under = spacesUnder(all, v.id);
  const linked = new Set((model?.spaces ?? []).map((s) => s.resourceId).filter(Boolean));
  return {
    venueId: v.id,
    name: v.name,
    status: statusOf(row),
    model,
    source,
    publishedVersion: row?.publishedVersion ?? null,
    draftVersion: row?.draftVersion ?? 0,
    scheduleSpaces: under.map(scheduleWire),
    unplaced: under.filter((r) => !linked.has(r.id)).map((r) => r.id),
    failing: model
      ? checkVenue(model)
          .filter((c) => c.level === "fail")
          .map((c) => c.message)
      : [],
    canManage,
    updatedAt: row?.updatedAt.toISOString() ?? null,
  };
}

export const venueVersions = api(
  { expose: true, auth: true, method: "GET", path: "/facilities/venues/:venueId/versions" },
  async (req: { venueId: string }): Promise<{ items: VenueVersionWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const all = await resourcesOf();
      const v = venueOr404(all, a, req.venueId);
      requirePermission(a, "facilities.manage", v.scopePath);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const row = await em.findOne(VenueModelRow, { venueId: v.id });
        const list = await em.find(
          VenueVersionRow,
          { venueId: v.id },
          { orderBy: { version: "desc" }, limit: 100 },
        );
        return {
          items: list.map((x) => ({
            version: x.version,
            publishedAt: x.publishedAt.toISOString(),
            publishedByUserId: x.publishedBy,
            note: x.note ?? null,
            restoredFrom: x.restoredFrom ?? null,
            spaces: x.model.spaces.length,
            live: row?.publishedVersion === x.version,
          })),
        };
      });
    }),
);

// --- writes -----------------------------------------------------------------------------------

/** Every shape that names a schedule space names one under this venue. */
function checkLinks(all: Resource[], venueId: string, model: VenueModel) {
  const under = new Set(spacesUnder(all, venueId).map((r) => r.id));
  const bad = model.spaces.filter(
    (s) => s.resourceId && !under.has(s.resourceId as Id<"resource">),
  );
  if (bad.length)
    throw coded.invalidArgument(
      "facilities_venue_space_link_invalid",
      `${bad.map((s) => s.name).join(", ")}: linked to a space that is not in this venue's schedule`,
    );
}

export interface SaveVenueDraftRequest {
  idempotencyKey: string;
  venueId: string;
  /** The draft version the change was made on (0 for a venue not set up yet). */
  draftVersion: number;
  model: unknown;
}

export const saveVenueDraft = api(
  { expose: true, auth: true, method: "PUT", path: "/facilities/venues/:venueId/draft" },
  async (req: SaveVenueDraftRequest): Promise<VenueModelWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveVenueDraft",
          key: req.idempotencyKey,
        },
        async () => {
          const all = await resourcesOf();
          const v = venueOr404(all, a, req.venueId);
          requirePermission(a, "facilities.manage", v.scopePath);
          const parsed = parseVenueModel(req.model);
          if (!parsed.ok)
            throw coded.invalidArgument(
              "facilities_venue_model_invalid",
              parsed.problems.join("; "),
            );
          checkLinks(all, v.id, parsed.model);
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const row = await em.findOne(VenueModelRow, { venueId: v.id });
            if ((row?.draftVersion ?? 0) !== req.draftVersion)
              throw coded.aborted(
                "facilities_this_venue_changed_while_you_were",
                "this venue changed while you were editing",
              );
            const now = new Date();
            let saved: VenueModelRecord;
            if (row) {
              row.draft = parsed.model;
              row.draftVersion += 1;
              row.updatedBy = a.userID;
              row.updatedAt = now;
              saved = row;
            } else
              saved = em.create(VenueModelRow, {
                venueId: v.id,
                tenantId: a.tenantID,
                scopeId: v.branchScopeId,
                scopePath: v.scopePath,
                draft: parsed.model,
                draftVersion: 1,
                publishedVersion: null,
                updatedBy: a.userID,
                updatedAt: now,
              });
            await em.flush();
            return modelWire(all, v, saved, saved.draft, "draft", true);
          });
          await recordAudit(a, a.tenantID, {
            action: "venue.draft_saved",
            scopePath: v.scopePath,
            target: { type: "venue", id: v.id, label: v.name },
            changes: [
              { field: "draftVersion", after: out.draftVersion, class: "public" },
              {
                field: "spaces",
                after: (out.model as VenueModel | null)?.spaces.length ?? 0,
                class: "public",
              },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

export interface PublishVenueRequest {
  idempotencyKey: string;
  venueId: string;
  /** The draft the person saw: publishing another draft is refused. */
  draftVersion: number;
  note?: string;
}

export const publishVenue = api(
  { expose: true, auth: true, method: "POST", path: "/facilities/venues/:venueId/publish" },
  async (req: PublishVenueRequest): Promise<VenueModelWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "publishVenue",
          key: req.idempotencyKey,
        },
        async () => {
          const all = await resourcesOf();
          const v = venueOr404(all, a, req.venueId);
          requirePermission(a, "facilities.manage", v.scopePath);
          const note = req.note?.trim().slice(0, 160) || null;
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const row = await em.findOne(VenueModelRow, { venueId: v.id });
            if (!row)
              throw coded.failedPrecondition(
                "facilities_venue_has_no_draft",
                "draw the venue before publishing it",
              );
            if (row.draftVersion !== req.draftVersion)
              throw coded.aborted(
                "facilities_this_venue_changed_while_you_were",
                "this venue changed while you were editing",
              );
            const failing = checkVenue(row.draft).filter((c) => c.level === "fail");
            if (failing.length)
              throw coded.failedPrecondition(
                "facilities_venue_checks_fail",
                `fix first: ${failing
                  .map((c) => c.message)
                  .slice(0, 5)
                  .join("; ")}`,
              );
            const version = (row.publishedVersion ?? 0) + 1;
            em.create(VenueVersionRow, {
              venueId: v.id,
              version,
              tenantId: a.tenantID,
              scopeId: row.scopeId,
              scopePath: row.scopePath,
              model: row.draft,
              note,
              restoredFrom: null,
              publishedBy: a.userID,
              publishedAt: new Date(),
            });
            row.publishedVersion = version;
            await em.flush();
            return modelWire(all, v, row, row.draft, "published", true);
          });
          await recordAudit(a, a.tenantID, {
            action: "venue.published",
            scopePath: v.scopePath,
            target: { type: "venue", id: v.id, label: v.name },
            changes: [{ field: "publishedVersion", after: out.publishedVersion, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(recordChange(a.tenantID, v.scopePath, "venue", v.id, "update")),
          );
          return out;
        },
      );
    }),
);

export interface RestoreVenueVersionRequest {
  idempotencyKey: string;
  venueId: string;
  version: number;
}

export const restoreVenueVersion = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/facilities/venues/:venueId/versions/:version/restore",
  },
  async (req: RestoreVenueVersionRequest): Promise<VenueModelWire> =>
    guard(async () => {
      const a = tenantCaller();
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "restoreVenueVersion",
          key: req.idempotencyKey,
        },
        async () => {
          const all = await resourcesOf();
          const v = venueOr404(all, a, req.venueId);
          requirePermission(a, "facilities.manage", v.scopePath);
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const row = await em.findOne(VenueModelRow, { venueId: v.id });
            const old = await em.findOne(VenueVersionRow, { venueId: v.id, version: req.version });
            if (!row || !old)
              throw coded.notFound("facilities_venue_version_not_found", "version not found");
            // Links to schedule spaces that are gone since are dropped; the shapes stay.
            const known = new Set(spacesUnder(all, v.id).map((r) => r.id as string));
            const model: VenueModel = {
              ...old.model,
              spaces: old.model.spaces.map((s) =>
                s.resourceId && !known.has(s.resourceId) ? { ...s, resourceId: null } : s,
              ),
            };
            const version = (row.publishedVersion ?? 0) + 1;
            em.create(VenueVersionRow, {
              venueId: v.id,
              version,
              tenantId: a.tenantID,
              scopeId: row.scopeId,
              scopePath: row.scopePath,
              model,
              note: `Restored version ${old.version}`,
              restoredFrom: old.version,
              publishedBy: a.userID,
              publishedAt: new Date(),
            });
            row.publishedVersion = version;
            row.draft = model;
            row.draftVersion += 1;
            row.updatedBy = a.userID;
            row.updatedAt = new Date();
            await em.flush();
            return modelWire(all, v, row, model, "published", true);
          });
          await recordAudit(a, a.tenantID, {
            action: "venue.restored",
            scopePath: v.scopePath,
            target: { type: "venue", id: v.id, label: v.name },
            changes: [
              { field: "restoredFrom", after: req.version, class: "public" },
              { field: "publishedVersion", after: out.publishedVersion, class: "public" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          await announce(
            recordChanged.publish(recordChange(a.tenantID, v.scopePath, "venue", v.id, "update")),
          );
          return out;
        },
      );
    }),
);
