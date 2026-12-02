import { newPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { LIVE_VIEW_RENEW_SECONDS, type RecordingGateDecision } from "@academorix/domain";
import { api } from "encore.dev/api";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { holdsAsStaff, tenantCaller } from "../../../../../../platform/service-kit/authz";
import { guard } from "../../../../../../platform/service-kit/errors";
import { idempotencyActor, idempotent } from "../../../../../../platform/service-kit/idempotency";
import { recordAudit } from "../../facilities/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  LiveViewRow,
  VenueCameraRow,
  type LiveViewRecord,
} from "../../../database/entities/entities";
import {
  camerasNow,
  coachOf,
  decideNow,
  endView,
  grantWays,
  held,
  liveViewNotFound,
  requireLiveViewOn,
  type CameraNow,
} from "./live-view-shared";
import type {
  LiveViewCameraWire,
  LiveViewCamerasWire,
  LiveViewEndWire,
  LiveViewWire,
} from "./live-view-wire";
import { getOrm } from "../../../database/orm";
import { gate } from "../../facilities/functions/gate.function";

/*
 * The coach live view, the coach's side (ACA-2833, Cameras 4; ADR 0081; DPIA section 9 and the recorder addendum
 * section 7). Behind `venue.cameras.available` + `venue.cameras` + `venue.cameras.liveView` (all off everywhere):
 * while any is off every endpoint answers `not_found` before anything is read.
 *
 * Coaches only: `cameras.live.view` is restricted (never reached by "*") and held by coaches on their own teams. A
 * caller who doesn't hold it, a support session, and a coach of another team are all told the camera (or the view)
 * does not exist. A camera opens only while the session in its space is armed (recording on, the consent gate arming
 * now), as a two-minute grant the app renews; each renewal is decided again and a hold ends the view. The audit holds
 * ids, the way and a reason word, never a name.
 */

const MAX_CAMERAS = 100;

/** The caller may watch at all: staff holding `cameras.live.view` (own teams), never in a support session. */
function requireWatcher(a: AuthData): void {
  if (a.actingFor || !holdsAsStaff(a, "cameras.live.view")) throw liveViewNotFound();
}

const wire = (
  v: LiveViewRecord,
  c: CameraNow,
  teamName: string | null,
  ways: LiveViewWire["ways"],
): LiveViewWire => ({
  viewId: v.id,
  cameraId: c.camera.id,
  cameraName: c.camera.name,
  sessionId: v.eventId,
  teamName,
  validUntil: v.validUntil.toISOString(),
  renewAfterSeconds: LIVE_VIEW_RENEW_SECONDS,
  ways,
});

/**
 * The cameras in front of the caller's own sessions now, each with whether it can be watched and, if not, why (the
 * coach's list). Only cameras whose running session is one the caller coaches.
 */
export const liveViewCameras = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/facilities/live-views" },
  async (): Promise<LiveViewCamerasWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireLiveViewOn(a);
      requireWatcher(a);
      const now = Date.now();
      const cameras = await withTenant(await getOrm(), a, (em) =>
        em.find(
          VenueCameraRow,
          { removedAt: null },
          { orderBy: { name: "asc", id: "asc" }, limit: MAX_CAMERAS },
        ),
      );
      const out: LiveViewCameraWire[] = [];
      const coached = new Map<string, { ok: boolean; teamName: string | null }>();
      const gates = new Map<string, RecordingGateDecision>();
      for (const c of await camerasNow(a, cameras, now)) {
        if (!c.session) continue;
        const coach = coached.get(c.session.id) ?? (await coachOf(a, c.session.id));
        coached.set(c.session.id, coach);
        if (!coach.ok) continue;
        const d = await decideNow(a, c, true, now, gates);
        out.push({
          cameraId: c.camera.id,
          cameraName: c.camera.name,
          venueName: c.venueName,
          spaceName: c.spaceName,
          sessionId: c.session.id,
          teamName: coach.teamName,
          startsAt: c.session.start,
          endsAt: c.session.end,
          open: d.open,
          hold: d.open ? null : d.hold,
          ways: d.open ? d.ways : [],
        });
      }
      return { cameras: out, at: new Date(now).toISOString() };
    }),
);

/** One camera now, if it exists and runs a session the caller coaches; else not_found (no existence leak). */
async function coachedCamera(
  a: AuthData & { tenantID: string },
  cameraId: string,
  now: number,
): Promise<{ c: CameraNow; teamName: string | null }> {
  const camera = tryFromPublicId("venueCamera", cameraId)
    ? await withTenant(await getOrm(), a, (em) =>
        em.findOne(VenueCameraRow, { id: cameraId, removedAt: null }),
      )
    : null;
  if (!camera) throw liveViewNotFound();
  const [c] = await camerasNow(a, [camera], now);
  if (!c || !c.session) throw liveViewNotFound();
  const coach = await coachOf(a, c.session.id);
  if (!coach.ok) throw liveViewNotFound();
  return { c, teamName: coach.teamName };
}

/**
 * Open a live view of one camera: the server checks the switches, that the caller coaches the session running in
 * its space, and that the session is armed now; then it hands the ways to play, venue first (a one-time ticket for
 * the recorder) and remote second (a provider playback address), for two minutes.
 */
export const openLiveView = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/facilities/cameras/:cameraId/live-view",
    sensitive: true,
  },
  async (req: { cameraId: string; idempotencyKey: string }): Promise<LiveViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireLiveViewOn(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "openLiveView",
          key: req.idempotencyKey,
        },
        async () => {
          requireWatcher(a);
          const now = Date.now();
          const { c, teamName } = await coachedCamera(a, req.cameraId, now);
          const d = await decideNow(a, c, true, now);
          if (!d.open) throw held(d.hold);
          const validUntil = new Date(d.validUntil);
          const ways = await grantWays(a, c, d.ways, validUntil, now);
          if (!ways.wire.length) throw held("no_way");
          const view = await withTenant(await getOrm(), a, async (em) => {
            const row = em.create(LiveViewRow, {
              id: newPublicId("cameraLiveView"),
              tenantId: a.tenantID,
              scopeId: c.camera.scopeId,
              scopePath: c.camera.scopePath,
              cameraId: c.camera.id,
              recorderId: c.camera.recorderId ?? null,
              eventId: d.sessionId,
              userId: a.userID,
              wayVenue: ways.wire.some((w) => w.way === "venue"),
              wayRemote: ways.wire.some((w) => w.way === "remote"),
              openedAt: new Date(now),
              validUntil,
              renewedAt: null,
              endedAt: null,
              endReason: null,
              ticketHash: ways.ticketHash,
              ticketExpiresAt: ways.ticketExpiresAt,
              ticketUsedAt: null,
              createdAt: new Date(now),
              updatedAt: new Date(now),
            });
            await em.flush();
            return row;
          });
          await recordAudit(a, a.tenantID, {
            action: "camera.live_view_opened",
            scopePath: c.camera.scopePath,
            target: { type: "venue_camera", id: c.camera.id, eventId: d.sessionId },
            changes: [
              { field: "viewId", after: view.id, class: "internal" },
              { field: "ways", after: ways.wire.map((w) => w.way).join(","), class: "internal" },
            ],
            reason: null,
            idempotencyKey: req.idempotencyKey,
          });
          return wire(view, c, teamName, ways.wire);
        },
      );
    }),
);

/** The caller's own open view, or not_found (a view is renewed and ended only by the coach who opened it). */
async function ownView(
  a: AuthData & { tenantID: string },
  viewId: string,
): Promise<LiveViewRecord> {
  const v = tryFromPublicId("cameraLiveView", viewId)
    ? await withTenant(await getOrm(), a, (em) => em.findOne(LiveViewRow, { id: viewId }))
    : null;
  if (!v || v.userId !== a.userID) throw liveViewNotFound();
  return v;
}

/**
 * Renew a live view for two more minutes, deciding everything again. A hold (a child without consent checked in, the
 * session ended, a switch went off, the camera dropped) ends the view and answers `facilities_live_view_held`.
 */
export const renewLiveView = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/facilities/live-views/:viewId/renew",
    sensitive: true,
  },
  async (req: { viewId: string; idempotencyKey: string }): Promise<LiveViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireLiveViewOn(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "renewLiveView",
          key: req.idempotencyKey,
        },
        async () => {
          requireWatcher(a);
          const v = await ownView(a, req.viewId);
          if (v.endedAt) throw held("ended");
          const now = Date.now();
          const person: { kind: "person"; a: AuthData; idempotencyKey: string } = {
            kind: "person",
            a,
            idempotencyKey: req.idempotencyKey,
          };
          const found = await coachedCamera(a, v.cameraId, now).catch(() => null);
          if (!found || found.c.session?.id !== v.eventId) {
            await endView(v, "no_session", person);
            throw held("no_session");
          }
          const { c, teamName } = found;
          const d = await decideNow(a, c, true, now);
          if (!d.open) {
            await endView(v, d.hold, person);
            throw held(d.hold);
          }
          const validUntil = new Date(d.validUntil);
          const ways = await grantWays(a, c, d.ways, validUntil, now);
          if (!ways.wire.length) {
            await endView(v, "no_way", person);
            throw held("no_way");
          }
          const renewed = await withTenant(await getOrm(), a, async (em) => {
            const row = await em.findOne(LiveViewRow, { id: v.id, endedAt: null });
            if (!row) return null;
            row.validUntil = validUntil;
            row.renewedAt = new Date(now);
            row.wayVenue = ways.wire.some((w) => w.way === "venue");
            row.wayRemote = ways.wire.some((w) => w.way === "remote");
            row.ticketHash = ways.ticketHash;
            row.ticketExpiresAt = ways.ticketExpiresAt;
            row.ticketUsedAt = null;
            row.updatedAt = new Date(now);
            await em.flush();
            return row;
          });
          if (!renewed) throw held("ended");
          return wire(renewed, c, teamName, ways.wire);
        },
      );
    }),
);

/** End a live view (the coach closed the player). Ending one that already ended answers `ended: false`. */
export const endLiveView = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/facilities/live-views/:viewId/end",
  },
  async (req: { viewId: string; idempotencyKey: string }): Promise<LiveViewEndWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("facilities", a.tenantID);
      await requireLiveViewOn(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "endLiveView",
          key: req.idempotencyKey,
        },
        async () => {
          requireWatcher(a);
          const v = await ownView(a, req.viewId);
          const ended = v.endedAt
            ? false
            : await endView(v, "ended", { kind: "person", a, idempotencyKey: req.idempotencyKey });
          return { viewId: v.id, ended };
        },
      );
    }),
);
