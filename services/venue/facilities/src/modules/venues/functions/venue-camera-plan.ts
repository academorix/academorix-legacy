import { newPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import {
  CAMERA_LIMITS,
  cameraBearing,
  cameraProblem,
  cameraReach,
  placementOnPlot,
  planCoverage,
  roundPlacement,
  spaceCoverage,
  type CameraPlacement,
  type CameraProblem,
  type Vec2,
  type VenueModel,
} from "@academorix/venue";
import { UniqueConstraintViolationException } from "@mikro-orm/core";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api } from "encore.dev/api";
import { config } from "~encore/clients";

import { can, requirePermission, tenantCaller } from "../../../../../../platform/service-kit/authz";
import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { idempotencyActor, idempotent } from "../../../../../../platform/service-kit/idempotency";
import { recordAudit } from "../../facilities/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { PlannedCameraRow, type PlannedCameraRecord } from "../../../database/entities/entities";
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
 * Camera planning on the venue plan (LV13, ACA-1499). Staff place planned cameras on a venue's PUBLISHED plan: the
 * spot (plan metres), the height, the direction, the tilt, the lens and the plan space each is meant for, how its
 * picture would travel once it is real, and what it would be mounted on. The plan answers how much of each space the
 * cameras would see (`planCoverage` of @academorix/venue). Planning only: nothing records, nothing connects, no picture
 * is taken and no row holds a person. A planned camera is never a real camera.
 *
 * Behind the flag `facilities.cameraPlan` (off everywhere). Off: every endpoint answers `not_found` before any read,
 * write or permission-dependent answer, and nothing is stored. The flag is read from the store and a flag that cannot
 * be read counts as off (fails closed).
 *
 * `facilities.view` at the venue's scope reads the plan (the venue is not found otherwise); `facilities.manage` at the
 * venue's scope adds, changes and removes. Every write is idempotent, carries the optimistic version in its UPDATE or
 * DELETE and is audited with ids, the space id and figures only: never the note on what a camera is mounted on.
 */

export const CAMERA_PLAN_FLAG = "facilities.cameraPlan";

const notAvailable = () =>
  coded.notFound("facilities_venue_camera_not_available", "camera planning is not available");

const cameraNotFound = () =>
  coded.notFound("facilities_venue_camera_not_found", "planned camera not found");

const staleCamera = () =>
  coded.aborted(
    "facilities_venue_camera_changed_while_you_were",
    "this camera changed while you were editing",
  );

const nameTaken = () =>
  coded.alreadyExists(
    "facilities_venue_camera_name_taken",
    "another camera on this venue already has that name",
  );

/** Whether camera planning is on for the academy; a flag that cannot be read counts as off (fails closed). */
async function cameraPlanOn(authData: AuthData): Promise<boolean> {
  return config.capabilityFlag({ key: CAMERA_PLAN_FLAG }, { authData }).then(
    (r) => r.on,
    () => false,
  );
}

/** `not_found` while the flag is off for the caller's academy. */
export async function requireCameraPlanOn(a: AuthData): Promise<void> {
  if (!(await cameraPlanOn(a))) throw notAvailable();
}

// --- wire --------------------------------------------------------------------------------------------------------

export interface PlannedCameraWire {
  id: string;
  /** The academy's own name for it ("Pitch 1 north"). */
  name: string;
  /** The plan space it is meant for (a model space id, not a schedule id). */
  spaceId: string;
  /** That space's name in the published plan; null when a later plan removed it. */
  spaceName: string | null;
  /** Plan metres from the plan's left edge. */
  x: number;
  /** Plan metres from the plan's top edge. */
  y: number;
  heightM: number;
  /** Down from level, degrees. */
  tiltDeg: number;
  /** Clockwise from the plan's up, degrees. */
  headingDeg: number;
  /** The compass bearing it looks at (the plan's own north applied), degrees; null without a published plan. */
  bearingDeg: number | null;
  /** N | NE | E | SE | S | SW | W | NW (the client words it); null without a published plan. */
  compass: string | null;
  /** The lens's horizontal angle of view, degrees. */
  lensDeg: number;
  /** recorder | own_stream | phone: how its picture would travel once the camera is real. */
  feed: string;
  /** What it would be mounted on, or null. */
  mountedOn: string | null;
  /** Ground along its centre line, metres: from the foot of the picture to its top edge (or the reach). */
  nearM: number;
  farM: number;
  /** Percent of its space this camera alone would see; null when the published plan no longer has the space. */
  coverage: number | null;
  /** Its spot is off the latest plan's drawing (a later plan made the plot smaller). */
  outsidePlot: boolean;
  version: number;
  updatedAt: string;
}

export interface CameraPlanSpaceWire {
  /** The model space id. */
  id: string;
  name: string;
  kind: string;
  /** The planned cameras meant for it. */
  cameraIds: string[];
  /** Percent of it in view of at least one of them; null with none. */
  coverage: number | null;
}

export interface VenueCameraPlanWire {
  venueId: string;
  name: string;
  /** Cameras are planned on the published plan: false while the venue has none. */
  venuePublished: boolean;
  /** The published plan's drawing (metres) and the compass bearing of its up; null while it has none. */
  plot: { width: number; depth: number; bearingDeg: number } | null;
  /** Every space of the published plan, in the plan's order, with its cameras and their joint coverage. */
  spaces: CameraPlanSpaceWire[];
  cameras: PlannedCameraWire[];
  /** The most cameras one venue may plan. */
  limit: number;
  canManage: boolean;
}

const placementOf = (r: PlannedCameraRecord): CameraPlacement => ({
  at: [r.xM, r.yM],
  heightM: r.heightM,
  tiltDeg: r.tiltDeg,
  headingDeg: r.headingDeg,
  lensDeg: r.lensDeg,
});

/** One planned camera on the wire, against the published model (null while the venue has none). */
export function cameraWire(r: PlannedCameraRecord, model: VenueModel | null): PlannedCameraWire {
  const placement = placementOf(r);
  const space = model?.spaces.find((s) => s.id === r.spaceId) ?? null;
  const bearing = model ? cameraBearing(model, r.headingDeg) : null;
  const reach = cameraReach(placement);
  return {
    id: r.id,
    name: r.name,
    spaceId: r.spaceId,
    spaceName: space?.name ?? null,
    x: r.xM,
    y: r.yM,
    heightM: r.heightM,
    tiltDeg: r.tiltDeg,
    headingDeg: r.headingDeg,
    bearingDeg: bearing?.bearingDeg ?? null,
    compass: bearing?.point ?? null,
    lensDeg: r.lensDeg,
    feed: r.feed,
    mountedOn: r.mountedOn ?? null,
    nearM: reach.nearM,
    farM: reach.farM,
    coverage: space ? spaceCoverage(space, [placement]) : null,
    outsidePlot: model ? !placementOnPlot(model, placement.at) : false,
    version: r.version,
    updatedAt: r.updatedAt.toISOString(),
  };
}

/** The whole plan of a venue: its published plan's spaces with their coverage and every planned camera. */
export function planWire(
  v: Pick<Resource, "id" | "name">,
  rows: readonly PlannedCameraRecord[],
  model: VenueModel | null,
  canManage: boolean,
): VenueCameraPlanWire {
  const coverage = model
    ? planCoverage(
        model,
        rows.map((r) => ({ ...placementOf(r), id: r.id, spaceId: r.spaceId })),
      )
    : [];
  return {
    venueId: v.id,
    name: v.name,
    venuePublished: model != null,
    plot: model
      ? { width: model.plot.size[0], depth: model.plot.size[1], bearingDeg: model.plot.bearingDeg }
      : null,
    spaces: (model?.spaces ?? []).map((s) => {
      const c = coverage.find((x) => x.spaceId === s.id);
      const cameraIds = c?.cameraIds ?? [];
      return {
        id: s.id,
        name: s.name,
        kind: s.kind,
        cameraIds,
        coverage: cameraIds.length && c ? c.coverage : null,
      };
    }),
    cameras: rows.map((r) => cameraWire(r, model)),
    limit: CAMERA_LIMITS.perVenue,
    canManage,
  };
}

async function camerasOf(em: EntityManager, venueId: string): Promise<PlannedCameraRecord[]> {
  return em.find(PlannedCameraRow, { venueId }, { orderBy: { createdAt: "asc", id: "asc" } });
}

// --- the checks -------------------------------------------------------------------------------------------------

/** What a person sends for a planned camera. */
export interface PlannedCameraFields {
  name: string;
  /** A space id of the venue's published plan. */
  spaceId: string;
  /** Plan metres from the plan's left edge. */
  x: number;
  /** Plan metres from the plan's top edge. */
  y: number;
  heightM: number;
  tiltDeg: number;
  /** Clockwise from the plan's up: 0 or more and below 360. */
  headingDeg: number;
  lensDeg: number;
  /** recorder | own_stream | phone */
  feed: string;
  /** What it would be mounted on; empty or left out = none. */
  mountedOn?: string | null;
}

/** The coded refusal for a problem `cameraProblem` names. */
function refusal(problem: CameraProblem) {
  switch (problem) {
    case "name_empty":
      return coded.invalidArgument("facilities_venue_camera_invalid", "name the camera");
    case "name_too_long":
      return coded.invalidArgument(
        "facilities_venue_camera_invalid",
        `a camera's name is at most ${CAMERA_LIMITS.name} characters`,
      );
    case "note_too_long":
      return coded.invalidArgument(
        "facilities_venue_camera_invalid",
        `what it is mounted on is at most ${CAMERA_LIMITS.mountedOn} characters`,
      );
    case "name_has_contact":
    case "note_has_contact":
      return coded.invalidArgument(
        "facilities_venue_camera_has_contact",
        "a camera's name or note cannot hold an email address or a phone number",
      );
    case "feed_unknown":
      return coded.invalidArgument(
        "facilities_venue_camera_invalid",
        "the feed is recorder, own_stream or phone",
      );
    case "number_invalid":
      return coded.invalidArgument(
        "facilities_venue_camera_invalid",
        "a figure is out of range: height 0.5 to 40 m, tilt 0 to 90°, heading 0 to below 360°, lens 20 to 170°",
      );
    case "outside_plot":
      return coded.invalidArgument(
        "facilities_venue_camera_outside_plot",
        "the camera's spot is off the venue's plan",
      );
    case "space_unknown":
      return coded.invalidArgument(
        "facilities_venue_camera_space_unknown",
        "the space is not in the venue's published plan",
      );
  }
}

/** A checked camera, ready to keep: the trimmed texts and the rounded placement. */
export interface CheckedCamera {
  name: string;
  spaceId: string;
  placement: CameraPlacement;
  feed: string;
  mountedOn: string | null;
}

/**
 * The checked camera, or invalid_argument / failed_precondition (pure; exported for tests). A camera is planned on the
 * published plan, so a venue without one is refused; the placement is kept rounded (centimetres, tenths of a degree).
 */
export function checkCamera(model: VenueModel | null, f: PlannedCameraFields): CheckedCamera {
  if (!model)
    throw coded.failedPrecondition(
      "facilities_venue_camera_needs_published_venue",
      "publish the venue's plan before planning its cameras",
    );
  const note = f.mountedOn == null ? null : f.mountedOn.trim() || null;
  const at: Vec2 = [f.x, f.y];
  const input = {
    name: f.name,
    spaceId: f.spaceId,
    feed: f.feed,
    mountedOn: note,
    at,
    heightM: f.heightM,
    tiltDeg: f.tiltDeg,
    headingDeg: f.headingDeg,
    lensDeg: f.lensDeg,
  };
  const problem = cameraProblem(model, input);
  if (problem) throw refusal(problem);
  const placement = roundPlacement(input);
  // Rounding moves a spot by at most half a centimetre: one on the plot's very edge is checked again.
  if (!placementOnPlot(model, placement.at)) throw refusal("outside_plot");
  return { name: f.name.trim(), spaceId: f.spaceId, placement, feed: f.feed, mountedOn: note };
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The audited figures of a camera: ids, the space id and numbers, never the name or the note's text. */
function figures(c: {
  spaceId: string;
  x: number;
  y: number;
  heightM: number;
  tiltDeg: number;
  headingDeg: number;
  lensDeg: number;
  feed: string;
  mountedOn: string | null;
}) {
  return {
    spaceId: c.spaceId,
    x: c.x,
    y: c.y,
    heightM: c.heightM,
    tiltDeg: c.tiltDeg,
    headingDeg: c.headingDeg,
    lensDeg: c.lensDeg,
    feed: c.feed,
    mounted: c.mountedOn != null,
  };
}
type Figures = ReturnType<typeof figures>;
const FIGURE_FIELDS: readonly (keyof Figures)[] = [
  "spaceId",
  "x",
  "y",
  "heightM",
  "tiltDeg",
  "headingDeg",
  "lensDeg",
  "feed",
  "mounted",
];

/** One audited change of a planned camera: a figure, the space id or a switch, never a text. */
export interface FigureChange {
  field: string;
  before?: string | number | boolean;
  after?: string | number | boolean;
  class: "internal";
}

/** Audit changes between two sets of figures (only the ones that changed; every one when either side is null). */
export function figureChanges(before: Figures | null, after: Figures | null): FigureChange[] {
  return FIGURE_FIELDS.filter((k) => !before || !after || before[k] !== after[k]).map((k) => ({
    field: k,
    ...(before ? { before: before[k] } : {}),
    ...(after ? { after: after[k] } : {}),
    class: "internal",
  }));
}

// --- the endpoints ---------------------------------------------------------------------------------------------

/** `GET /facilities/venues/:venueId/camera-plan`: the published plan's spaces, the planned cameras, the coverage. */
export const venueCameraPlan = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/facilities/venues/:venueId/camera-plan",
  },
  async (req: { venueId: string }): Promise<VenueCameraPlanWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireCameraPlanOn(a);
      const all = await resourcesOf();
      const v = venueOr404(all, a, req.venueId);
      const canManage = can(a, "facilities.manage", v.scopePath);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) =>
        planWire(v, await camerasOf(em, v.id), await publishedModelOf(em, v.id), canManage),
      );
    }),
);

export interface AddPlannedCameraRequest extends PlannedCameraFields {
  idempotencyKey: string;
  venueId: string;
}

/** `POST /facilities/venues/:venueId/camera-plan/cameras`: plan a camera (`facilities.manage` at the venue). */
export const addPlannedCamera = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/facilities/venues/:venueId/camera-plan/cameras",
  },
  async (req: AddPlannedCameraRequest): Promise<PlannedCameraWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireCameraPlanOn(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "addPlannedCamera",
          key: req.idempotencyKey,
        },
        async () => {
          const all = await resourcesOf();
          const v = venueOr404(all, a, req.venueId);
          requirePermission(a, "facilities.manage", v.scopePath);
          const orm = await getOrm();
          const out = await withTenant(orm, a, async (em) => {
            const model = await publishedModelOf(em, v.id);
            const c = checkCamera(model, req);
            const existing = await camerasOf(em, v.id);
            if (existing.length >= CAMERA_LIMITS.perVenue)
              throw coded.resourceExhausted(
                "facilities_venue_camera_limit",
                `a venue plans at most ${CAMERA_LIMITS.perVenue} cameras`,
              );
            if (existing.some((r) => sameName(r.name, c.name))) throw nameTaken();
            const now = new Date();
            const row = em.create(PlannedCameraRow, {
              id: newPublicId("plannedCamera"),
              tenantId: a.tenantID,
              scopeId: v.branchScopeId,
              scopePath: v.scopePath,
              venueId: v.id,
              name: c.name,
              spaceId: c.spaceId,
              xM: c.placement.at[0],
              yM: c.placement.at[1],
              heightM: c.placement.heightM,
              tiltDeg: c.placement.tiltDeg,
              headingDeg: c.placement.headingDeg,
              lensDeg: c.placement.lensDeg,
              feed: c.feed,
              mountedOn: c.mountedOn,
              version: 1,
              createdBy: actorIdOf(a),
              createdAt: now,
              updatedBy: actorIdOf(a),
              updatedAt: now,
            });
            try {
              await em.flush();
            } catch (e) {
              // Two cameras of one name at once: the second meets the first's row.
              if (e instanceof UniqueConstraintViolationException) throw nameTaken();
              throw e;
            }
            return cameraWire(row, model);
          });
          await recordAudit(a, a.tenantID, {
            action: "planned_camera.added",
            scopePath: v.scopePath,
            target: { type: "planned_camera", id: out.id },
            changes: [
              { field: "venueId", after: v.id, class: "internal" },
              ...figureChanges(null, figures(out)),
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

export interface UpdatePlannedCameraRequest extends PlannedCameraFields {
  idempotencyKey: string;
  venueId: string;
  cameraId: string;
  /** The version the person edited. */
  version: number;
}

/** A planned camera of this venue, or not_found (an id of another venue or academy is simply not found). */
async function cameraOr404(
  em: EntityManager,
  venueId: string,
  cameraId: string,
): Promise<PlannedCameraRecord> {
  if (!tryFromPublicId("plannedCamera", cameraId)) throw cameraNotFound();
  const row = await em.findOne(PlannedCameraRow, { id: cameraId, venueId });
  if (!row) throw cameraNotFound();
  return row;
}

const checkVersion = (version: number) => {
  if (!Number.isInteger(version) || version < 1)
    throw coded.invalidArgument("facilities_venue_camera_invalid", "version is 1 or more");
};

/**
 * `PUT /facilities/venues/:venueId/camera-plan/cameras/:cameraId`: move, turn or change a planned camera
 * (`facilities.manage` at the venue). A stale version is aborted.
 */
export const updatePlannedCamera = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/facilities/venues/:venueId/camera-plan/cameras/:cameraId",
  },
  async (req: UpdatePlannedCameraRequest): Promise<PlannedCameraWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireCameraPlanOn(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updatePlannedCamera",
          key: req.idempotencyKey,
        },
        async () => {
          const all = await resourcesOf();
          const v = venueOr404(all, a, req.venueId);
          requirePermission(a, "facilities.manage", v.scopePath);
          checkVersion(req.version);
          const orm = await getOrm();
          const { out, was } = await withTenant(orm, a, async (em) => {
            const row = await cameraOr404(em, v.id, req.cameraId);
            const model = await publishedModelOf(em, v.id);
            const c = checkCamera(model, req);
            if (row.version !== req.version) throw staleCamera();
            const others = (await camerasOf(em, v.id)).filter((r) => r.id !== row.id);
            if (others.some((r) => sameName(r.name, c.name))) throw nameTaken();
            const before = figures(cameraWire(row, model));
            let n: number;
            try {
              // The UPDATE carries the version the person edited on: two writes on one version cannot both win.
              n = await em.nativeUpdate(
                PlannedCameraRow,
                { id: row.id, venueId: v.id, version: req.version },
                {
                  name: c.name,
                  spaceId: c.spaceId,
                  xM: c.placement.at[0],
                  yM: c.placement.at[1],
                  heightM: c.placement.heightM,
                  tiltDeg: c.placement.tiltDeg,
                  headingDeg: c.placement.headingDeg,
                  lensDeg: c.placement.lensDeg,
                  feed: c.feed,
                  mountedOn: c.mountedOn,
                  version: req.version + 1,
                  updatedBy: actorIdOf(a),
                  updatedAt: new Date(),
                },
              );
            } catch (e) {
              if (e instanceof UniqueConstraintViolationException) throw nameTaken();
              throw e;
            }
            if (n === 0) throw staleCamera();
            const saved = await em.findOneOrFail(
              PlannedCameraRow,
              { id: row.id },
              { refresh: true },
            );
            return { out: cameraWire(saved, model), was: before };
          });
          await recordAudit(a, a.tenantID, {
            action: "planned_camera.changed",
            scopePath: v.scopePath,
            target: { type: "planned_camera", id: out.id },
            changes: [
              { field: "version", after: out.version, class: "public" },
              ...figureChanges(was, figures(out)),
            ],
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return out;
        },
      );
    }),
);

const REMOVED: { removed: true } = { removed: true };

export interface RemovePlannedCameraRequest {
  idempotencyKey: string;
  venueId: string;
  cameraId: string;
  /** The version the person saw. */
  version: number;
}

/**
 * `PUT /facilities/venues/:venueId/camera-plan/cameras/:cameraId/remove`: take a planned camera off the plan
 * (`facilities.manage` at the venue). A stale version is aborted. Nothing else is touched: a planned camera never
 * made a real one.
 */
export const removePlannedCamera = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/facilities/venues/:venueId/camera-plan/cameras/:cameraId/remove",
  },
  async (req: RemovePlannedCameraRequest): Promise<{ removed: true }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireCameraPlanOn(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "removePlannedCamera",
          key: req.idempotencyKey,
        },
        async () => {
          const all = await resourcesOf();
          const v = venueOr404(all, a, req.venueId);
          requirePermission(a, "facilities.manage", v.scopePath);
          checkVersion(req.version);
          const orm = await getOrm();
          const was = await withTenant(orm, a, async (em) => {
            const row = await cameraOr404(em, v.id, req.cameraId);
            if (row.version !== req.version) throw staleCamera();
            const before = figures(cameraWire(row, null));
            const n = await em.nativeDelete(PlannedCameraRow, {
              id: row.id,
              venueId: v.id,
              version: req.version,
            });
            if (n === 0) throw staleCamera();
            return before;
          });
          await recordAudit(a, a.tenantID, {
            action: "planned_camera.removed",
            scopePath: v.scopePath,
            target: { type: "planned_camera", id: req.cameraId },
            changes: figureChanges(was, null),
            reason: supportReason(a),
            idempotencyKey: req.idempotencyKey,
          });
          return REMOVED;
        },
      );
    }),
);
