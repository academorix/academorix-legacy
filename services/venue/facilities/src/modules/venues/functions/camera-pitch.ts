import { tryFromPublicId, withTenant } from "@academorix/db";
import { cameraPitchShare } from "@academorix/domain";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../platform/service-kit/authz";
import { coded, guard } from "../../../../../../platform/service-kit/errors";
import { recordAudit } from "../../facilities/functions/audit-publish.function";
import { VenueCameraRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * A camera's pitch marks (Cameras 2, ACA-2831; board VenueCameras "sees 78% of the pitch"): the sport's landmarks
 * marked on the camera's own picture, and the share of the pitch they say it sees (`cameraPitchShare`, every sport
 * through `sport()`). They come from a coach's calibration of a match video that is this camera's recording of a
 * session: video-analysis hands them over as the coach (the tenant from the coach's session; the coach of the
 * fixture, which video-analysis checked), and the cameras list shows the share. Landmark keys and shares of the frame
 * only: never a picture. Marks the share can't be read from (too few, on one line, not fitting one picture) are kept
 * with no share, so the list says nothing rather than a wrong number.
 */

const notFound = () => coded.notFound("facilities_camera_not_found", "camera not found");

export const recordCameraPitch = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/facilities/camera-pitch",
    tags: ["writes-as-caller"],
  },
  async (req: {
    cameraId: string;
    sportKey: string;
    points: { landmark: string; u: number; v: number }[];
    lengthM: number;
    widthM: number;
  }): Promise<{ cameraId: string; pitchShare: number | null }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!tryFromPublicId("venueCamera", req.cameraId)) throw notFound();
      const pitch = { lengthM: Number(req.lengthM), widthM: Number(req.widthM) };
      if (
        !(pitch.lengthM >= 10 && pitch.lengthM <= 150 && pitch.widthM >= 5 && pitch.widthM <= 100)
      )
        throw coded.invalidArgument(
          "facilities_camera_pitch_invalid",
          "The pitch size is outside 10-150 x 5-100 m",
        );
      const sportKey = String(req.sportKey).slice(0, 40);
      const points = (req.points ?? []).slice(0, 16).map((p) => ({
        landmark: String(p.landmark).slice(0, 40),
        u: Number(p.u),
        v: Number(p.v),
      }));
      if (points.some((p) => !Number.isFinite(p.u) || !Number.isFinite(p.v)))
        throw coded.invalidArgument(
          "facilities_camera_pitch_invalid",
          "A mark is outside the picture",
        );
      const share = cameraPitchShare(sportKey, points, pitch);
      const saved = await withTenant(await getOrm(), a, async (em) => {
        const c = await em.findOne(
          VenueCameraRow,
          { id: req.cameraId, removedAt: null },
          { filters: { scope: false } },
        );
        if (!c) return null;
        const now = new Date();
        c.pitchMarks = points;
        c.pitchSport = sportKey;
        c.pitchLengthM = pitch.lengthM;
        c.pitchWidthM = pitch.widthM;
        c.pitchShare = share;
        c.pitchMarkedAt = now;
        c.pitchMarkedBy = a.userID;
        c.updatedAt = now;
        c.version += 1;
        await em.flush();
        return { scopePath: c.scopePath };
      });
      if (!saved) throw notFound();
      await recordAudit(a, a.tenantID, {
        action: "camera.pitch_marked",
        scopePath: saved.scopePath,
        target: { type: "venue_camera", id: req.cameraId },
        changes: [
          { field: "marks", after: points.length, class: "internal" },
          { field: "pitchShare", after: share, class: "internal" },
        ],
      });
      return { cameraId: req.cameraId, pitchShare: share };
    }),
);
