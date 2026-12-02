import { tryFromPublicId, withTenant } from "@academorix/db";
import {
  publicTourModel,
  TOUR_SPACES_MAX,
  tourChoiceProblem,
  type VenueModel,
} from "@academorix/venue";
import { UniqueConstraintViolationException } from "@mikro-orm/core";
import { api } from "encore.dev/api";
import { config, scheduling } from "~encore/clients";

import { requirePermission, tenantCaller } from "../../../../../../platform/service-kit/authz";
import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotencyActor, idempotent } from "../../../../../../platform/service-kit/idempotency";
import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";
import { recordAudit } from "../../facilities/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { VenueTourRow, type VenueTourRecord } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  actorIdOf,
  publishedModelOf,
  resourcesOf,
  supportReason,
  venueOr404,
  type Resource,
} from "../../facilities/actions/venues.action";
import { gate } from "../../facilities/functions/gate.function";

/*
 * The virtual tour of a venue on the academy's website (LV9, ACA-1496). A manager chooses which spaces of the venue's
 * PUBLISHED model the website may show, and whether the venue's map pin may be shown; the website then reads the
 * tour through `siteVenueTours`, built by `publicTourModel` (@academorix/venue): the chosen spaces only, never a
 * schedule link, a gate's note or a fixture's name. No person is ever in a tour: the model holds places only (D7).
 *
 * Behind the flag `facilities.venueTour` (off everywhere). Off: the manager's endpoints answer `not_found` before any
 * read, write or permission-dependent answer, and the website read returns no tour. The flag is read from the store
 * and a flag that cannot be read counts as off (fails closed).
 *
 * `facilities.manage` at the venue's scope reads and writes the choice. The website read is internal with no caller:
 * the website side passes the tenant it resolved from the website host (never client input), the same contract as
 * `siteSpaceAvailability`.
 */

export const TOUR_FLAG = "facilities.venueTour";

/** A model space id: the venue model's own id rule. */
const SPACE_ID = /^[A-Za-z0-9_.:-]{1,64}$/;

const notAvailable = () =>
  coded.notFound("facilities_venue_tour_not_available", "the virtual tour is not available");

const staleTour = () =>
  coded.aborted(
    "facilities_venue_tour_changed_while_you_were",
    "this tour changed while you were editing",
  );

/** Whether the tour is on for the academy; a flag that cannot be read counts as off (fails closed). */
async function tourOn(authData: AuthData): Promise<boolean> {
  return config.capabilityFlag({ key: TOUR_FLAG }, { authData }).then(
    (r) => r.on,
    () => false,
  );
}

/** `not_found` while the flag is off for the caller's academy. */
export async function requireTourOn(a: AuthData): Promise<void> {
  if (!(await tourOn(a))) throw notAvailable();
}

export interface VenueTourSpaceWire {
  /** The model space id (not a schedule id). */
  id: string;
  name: string;
  kind: string;
}

export interface VenueTourWire {
  venueId: string;
  name: string;
  /** Shown on the academy's website. */
  published: boolean;
  /** The model space ids chosen, each once. */
  spaceIds: string[];
  showLocation: boolean;
  /** 0 while the venue has no tour yet. */
  version: number;
  /** Whether the venue has a published version: a tour is built from it, so it needs one. */
  venuePublished: boolean;
  /** The spaces of the published model the manager can choose from; empty while it has none. */
  spaces: VenueTourSpaceWire[];
  /** Chosen ids the published model no longer has (a later version removed them): they drop out of the tour. */
  missing: string[];
  /**
   * What the website shows (a `VenueModel` of @academorix/venue), or null when it shows nothing (not published, no
   * published venue, no chosen space left). Typed `unknown` on the wire; the client package types it.
   */
  preview: unknown;
  canManage: boolean;
  updatedAt: string | null;
}

/** A chosen tour as the website reads it: places only. */
export interface SiteVenueTourWire {
  venueId: string;
  /** The venue's name on the schedule. */
  name: string;
  /** The tour (a `VenueModel` of @academorix/venue, built by `publicTourModel`). */
  model: unknown;
}

function tourWire(
  v: Resource,
  row: VenueTourRecord | null,
  model: VenueModel | null,
  canManage: boolean,
): VenueTourWire {
  const spaceIds = row ? [...row.spaceIds] : [];
  const known = new Set((model?.spaces ?? []).map((s) => s.id));
  const published = row?.published ?? false;
  return {
    venueId: v.id,
    name: v.name,
    published,
    spaceIds,
    showLocation: row?.showLocation ?? false,
    version: row?.version ?? 0,
    venuePublished: model != null,
    spaces: (model?.spaces ?? []).map((s) => ({ id: s.id, name: s.name, kind: s.kind })),
    missing: spaceIds.filter((id) => !known.has(id)),
    preview:
      published && model
        ? publicTourModel(model, { spaceIds, showLocation: row?.showLocation ?? false })
        : null,
    canManage,
    updatedAt: row?.updatedAt.toISOString() ?? null,
  };
}

// --- the manager's side --------------------------------------------------------------------------------------------

/** `GET /facilities/venues/:venueId/tour`: the choice, the spaces to choose from and what the website shows. */
export const venueTour = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/facilities/venues/:venueId/tour",
  },
  async (req: { venueId: string }): Promise<VenueTourWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireTourOn(a);
      const all = await resourcesOf();
      const v = venueOr404(all, a, req.venueId);
      requirePermission(a, "facilities.manage", v.scopePath);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) =>
        tourWire(
          v,
          await em.findOne(VenueTourRow, { venueId: v.id }),
          await publishedModelOf(em, v.id),
          true,
        ),
      );
    }),
);

export interface SetVenueTourRequest {
  idempotencyKey: string;
  venueId: string;
  /** The tour version the change was made on (0 for a venue with no tour yet). */
  version: number;
  published: boolean;
  /** Model space ids of the venue's published model, each once; at least one to publish. */
  spaceIds: string[];
  showLocation: boolean;
}

/** The checked choice, or invalid_argument / failed_precondition (pure; exported for tests). */
export function checkTourChoice(
  model: VenueModel | null,
  req: Pick<SetVenueTourRequest, "published" | "spaceIds">,
): string[] {
  if (req.spaceIds.length > TOUR_SPACES_MAX)
    throw coded.invalidArgument(
      "facilities_venue_tour_invalid",
      `a tour shows at most ${TOUR_SPACES_MAX} spaces`,
    );
  if (!req.spaceIds.every((id) => SPACE_ID.test(id)))
    throw coded.invalidArgument("facilities_venue_tour_invalid", "a space id is not valid");
  if (!model) {
    if (req.published)
      throw coded.failedPrecondition(
        "facilities_venue_tour_needs_published_venue",
        "publish the venue's plan before showing its tour",
      );
    if (req.spaceIds.length)
      throw coded.invalidArgument(
        "facilities_venue_tour_space_unknown",
        "the venue has no published plan to choose spaces from",
      );
    return [];
  }
  const problem = tourChoiceProblem(model, req.spaceIds);
  if (problem === "needs_a_space") {
    if (req.published)
      throw coded.invalidArgument(
        "facilities_venue_tour_needs_a_space",
        "choose at least one space to show",
      );
    return [];
  }
  if (problem === "repeated")
    throw coded.invalidArgument("facilities_venue_tour_invalid", "a space is chosen twice");
  if (problem === "unknown_space")
    throw coded.invalidArgument(
      "facilities_venue_tour_space_unknown",
      "a chosen space is not in the venue's published plan",
    );
  if (problem === "too_many")
    throw coded.invalidArgument(
      "facilities_venue_tour_invalid",
      `a tour shows at most ${TOUR_SPACES_MAX} spaces`,
    );
  return [...req.spaceIds];
}

/** `PUT /facilities/venues/:venueId/tour`: set the choice (`facilities.manage` at the venue). Idempotent, audited. */
export const setVenueTour = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/facilities/venues/:venueId/tour",
  },
  async (req: SetVenueTourRequest): Promise<VenueTourWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireTourOn(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setVenueTour",
          key: req.idempotencyKey,
        },
        async () => {
          const all = await resourcesOf();
          const v = venueOr404(all, a, req.venueId);
          requirePermission(a, "facilities.manage", v.scopePath);
          if (!Number.isInteger(req.version) || req.version < 0)
            throw coded.invalidArgument("facilities_venue_tour_invalid", "version is 0 or more");
          const orm = await getOrm();
          const { out, before } = await withTenant(orm, a, async (em) => {
            const model = await publishedModelOf(em, v.id);
            const spaceIds = checkTourChoice(model, req);
            const row = await em.findOne(VenueTourRow, { venueId: v.id });
            if ((row?.version ?? 0) !== req.version) throw staleTour();
            const was = row
              ? {
                  published: row.published,
                  spaces: row.spaceIds.length,
                  showLocation: row.showLocation,
                }
              : null;
            const now = new Date();
            let saved: VenueTourRecord;
            if (row) {
              // The UPDATE carries the version the person edited on: two writes on one version cannot both win.
              const n = await em.nativeUpdate(
                VenueTourRow,
                { venueId: v.id, version: req.version },
                {
                  published: req.published,
                  spaceIds,
                  showLocation: req.showLocation,
                  version: req.version + 1,
                  updatedBy: actorIdOf(a),
                  updatedAt: now,
                },
              );
              if (n === 0) throw staleTour();
              saved = await em.findOneOrFail(VenueTourRow, { venueId: v.id }, { refresh: true });
            } else {
              saved = em.create(VenueTourRow, {
                venueId: v.id,
                tenantId: a.tenantID,
                scopeId: v.branchScopeId,
                scopePath: v.scopePath,
                published: req.published,
                spaceIds,
                showLocation: req.showLocation,
                version: 1,
                updatedBy: actorIdOf(a),
                updatedAt: now,
              });
              try {
                await em.flush();
              } catch (e) {
                // Two first writes at once: the second meets the first's row.
                if (e instanceof UniqueConstraintViolationException) throw staleTour();
                throw e;
              }
            }
            return { out: tourWire(v, saved, model, true), before: was };
          });
          // Ids, switches and counts only: never a space's name.
          await recordAudit(a, a.tenantID, {
            action: "venue.tour_updated",
            scopePath: v.scopePath,
            target: { type: "venue", id: v.id, label: v.name },
            changes: [
              {
                field: "published",
                before: before?.published ?? false,
                after: out.published,
                class: "public",
              },
              {
                field: "spaces",
                before: before?.spaces ?? 0,
                after: out.spaceIds.length,
                class: "public",
              },
              {
                field: "showLocation",
                before: before?.showLocation ?? false,
                after: out.showLocation,
                class: "public",
              },
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

// --- the website's side --------------------------------------------------------------------------------------------

const MINUTE = 60_000;

/**
 * The published tours of an academy, for its website. Nothing (an empty list) while the flag is off for the academy,
 * for a tour that is not published, for a venue with no published plan or no longer on the schedule, and when no
 * chosen space is left. `venueId` narrows to one venue. Internal, no caller: the tenant is the one the website side
 * resolved from the host.
 */
export const siteVenueTours = api(
  { expose: false, method: "POST", path: "/internal/facilities/site-tours" },
  async (req: { tenantId: string; venueId?: string }): Promise<{ tours: SiteVenueTourWire[] }> =>
    guard(async () => {
      if (!tryFromPublicId("tenant", req.tenantId)) return { tours: [] };
      if (req.venueId !== undefined && !tryFromPublicId("resource", req.venueId))
        return { tours: [] };
      if (!(await tourOn(authAs({ tenantID: req.tenantId, name: "Facilities" }))))
        return { tours: [] };
      const orm = await getOrm();
      const chosen = await withTenant(orm, { tenantID: req.tenantId }, async (em) => {
        const rows = await em.find(
          VenueTourRow,
          req.venueId ? { published: true, venueId: req.venueId } : { published: true },
        );
        const out: { row: VenueTourRecord; model: VenueModel }[] = [];
        for (const row of rows) {
          const model = await publishedModelOf(em, row.venueId);
          if (model) out.push({ row, model });
        }
        return out;
      });
      if (!chosen.length) return { tours: [] };
      // Only venues still on the schedule (an archived venue's tour is not shown), in the schedule's order.
      const now = Date.now();
      const occ = await scheduling.siteSpaceOccupancy({
        tenantId: req.tenantId,
        from: new Date(now).toISOString(),
        to: new Date(now + MINUTE).toISOString(),
      });
      const tours: SiteVenueTourWire[] = [];
      for (const venue of occ.resources) {
        if (venue.kind !== "venue") continue;
        const hit = chosen.find((c) => c.row.venueId === venue.id);
        if (!hit) continue;
        const model = publicTourModel(hit.model, {
          spaceIds: hit.row.spaceIds,
          showLocation: hit.row.showLocation,
        });
        if (model) tours.push({ venueId: venue.id, name: venue.name, model });
      }
      return { tours };
    }),
);
