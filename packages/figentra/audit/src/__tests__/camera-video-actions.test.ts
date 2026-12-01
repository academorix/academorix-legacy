/**
 * The session-recording and data-platform audit actions (ACA-2630, r9-catalogues): the six
 * actions facilities and video-analysis record must be in the catalogue, or the audit-append
 * subscriber rejects them ("unknown audit action") and the event is lost.
 */
import { describe, expect, it } from "vitest";

import { AUDIT_ACTIONS, AUDIT_TARGET_LABELS } from "../core/log/actions";

const CAMERA = ["camera.pitch_marked", "camera.session_video_decided"] as const;
const VIDEO_MATCH = [
  "video_match.filed_from_session",
  "video_match.periods_set",
  "video_match.recomputed",
  "video_match.tracking_file_deleted",
] as const;

describe("session recording and data platform audit actions", () => {
  it("names a session's recording as a record kind", () => {
    expect(AUDIT_TARGET_LABELS.camera_session_video).toBe("Session recording");
  });

  it("keeps the camera actions under facilities", () => {
    expect(AUDIT_ACTIONS["camera.pitch_marked"]).toMatchObject({
      module: "facilities",
      target: "venue_camera",
      verb: "update",
    });
    expect(AUDIT_ACTIONS["camera.session_video_decided"]).toMatchObject({
      module: "facilities",
      target: "camera_session_video",
      verb: "transition",
    });
  });

  it("keeps the match video actions on the match video, under development", () => {
    for (const action of VIDEO_MATCH)
      expect(AUDIT_ACTIONS[action]).toMatchObject({
        module: "development",
        target: "video_match",
      });
    expect(AUDIT_ACTIONS["video_match.tracking_file_deleted"].verb).toBe("delete");
  });

  it("is a write, never a read for the access log, at the standard retention", () => {
    for (const action of [...CAMERA, ...VIDEO_MATCH]) {
      expect(AUDIT_ACTIONS[action].verb).not.toBe("view");
      expect(AUDIT_ACTIONS[action].retention).toBe("standard");
    }
  });
});
