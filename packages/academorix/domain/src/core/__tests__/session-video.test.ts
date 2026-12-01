import { describe, expect, it } from "vitest";

import { sportVideo, videoLandmarks } from "../video/sport-video";
import {
  cameraPitchShare,
  pickSessionSource,
  PITCH_SHARE_WHOLE,
  pitchSharePercent,
  SESSION_VIDEO_SETTLE_MS,
  SESSION_VIDEO_WAIT_MAX_MS,
  seesWholePitch,
  sessionVideoReadiness,
  sessionVideoRetainUntil,
  sessionVideoRetryAt,
  type SessionVideoSource,
} from "../facilities/session-video";

const END = Date.parse("2026-11-30T18:00:00Z");
const MIN = 60_000;

describe("sessionVideoReadiness", () => {
  const base = { sessionEndsAt: END, stillRecording: false, pendingUploads: false, sources: 1 };

  it("waits until the recording has settled after the end", () => {
    expect(sessionVideoReadiness({ ...base, now: END })).toBe("wait");
    expect(sessionVideoReadiness({ ...base, now: END + SESSION_VIDEO_SETTLE_MS - 1 })).toBe("wait");
    expect(sessionVideoReadiness({ ...base, now: END + SESSION_VIDEO_SETTLE_MS })).toBe("file");
  });

  it("waits while a camera still records or a recorder still holds files, then files what is there", () => {
    const later = END + SESSION_VIDEO_SETTLE_MS + MIN;
    expect(sessionVideoReadiness({ ...base, now: later, stillRecording: true })).toBe("wait");
    expect(sessionVideoReadiness({ ...base, now: later, pendingUploads: true })).toBe("wait");
    const waited = END + SESSION_VIDEO_WAIT_MAX_MS;
    expect(sessionVideoReadiness({ ...base, now: waited, pendingUploads: true })).toBe("file");
    expect(sessionVideoReadiness({ ...base, now: waited, stillRecording: true })).toBe("file");
  });

  it("says nothing was recorded once settled with no source", () => {
    const later = END + SESSION_VIDEO_SETTLE_MS;
    expect(sessionVideoReadiness({ ...base, now: later, sources: 0 })).toBe("nothing");
    expect(sessionVideoReadiness({ ...base, now: later, sources: 0, pendingUploads: true })).toBe(
      "wait",
    );
  });
});

describe("pickSessionSource", () => {
  const src = (over: Partial<SessionVideoSource>): SessionVideoSource => ({
    cameraId: "vcm_a",
    kind: "recorder",
    startedAt: END - 60 * MIN,
    endedAt: END,
    pitchShare: null,
    ...over,
  });

  it("has nothing to pick from nothing", () => {
    expect(pickSessionSource([])).toBeNull();
  });

  it("takes the camera that recorded the most of the session", () => {
    const short = src({ cameraId: "vcm_short", startedAt: END - 20 * MIN, pitchShare: 1 });
    const long = src({ cameraId: "vcm_long", pitchShare: 0.6 });
    expect(pickSessionSource([short, long])?.cameraId).toBe("vcm_long");
  });

  it("then the one that sees the most of the pitch, a marked camera before an unmarked one", () => {
    const a = src({ cameraId: "vcm_a", pitchShare: 0.78, endedAt: END - 20_000 });
    const b = src({ cameraId: "vcm_b", pitchShare: 1 });
    const c = src({ cameraId: "vcm_c", pitchShare: null });
    expect(pickSessionSource([c, a, b])?.cameraId).toBe("vcm_b");
    expect(pickSessionSource([c, a])?.cameraId).toBe("vcm_a");
  });

  it("is the same whatever the order (earliest start, then id)", () => {
    const a = src({ cameraId: "vcm_a" });
    const b = src({ cameraId: "vcm_b" });
    const early = src({ cameraId: "vcm_z", startedAt: END - 60 * MIN - 5_000 });
    expect(pickSessionSource([b, a])?.cameraId).toBe("vcm_a");
    expect(pickSessionSource([a, b])?.cameraId).toBe("vcm_a");
    expect(pickSessionSource([a, early, b])?.cameraId).toBe("vcm_z");
  });
});

describe("retention and retries", () => {
  it("keeps the raw copy 30 days from the recording, never from the copy", () => {
    const recorded = Date.parse("2026-11-01T10:00:00Z");
    expect(new Date(sessionVideoRetainUntil(recorded)).toISOString()).toBe(
      "2026-12-01T10:00:00.000Z",
    );
  });

  it("tries again later and later, at most six hours apart", () => {
    expect(sessionVideoRetryAt(0, END) - END).toBe(5 * MIN);
    expect(sessionVideoRetryAt(1, END) - END).toBe(10 * MIN);
    expect(sessionVideoRetryAt(9, END) - END).toBe(6 * 60 * MIN);
  });
});

describe("pitch share words", () => {
  it("rounds to a whole percent inside 0 to 100", () => {
    expect(pitchSharePercent(0.7812)).toBe(78);
    expect(pitchSharePercent(1.4)).toBe(100);
    expect(pitchSharePercent(-1)).toBe(0);
    expect(pitchSharePercent(Number.NaN)).toBe(0);
  });

  it("calls a share of 98% or more the whole pitch", () => {
    expect(seesWholePitch(PITCH_SHARE_WHOLE)).toBe(true);
    expect(seesWholePitch(0.97)).toBe(false);
  });
});

/** Image points of landmarks seen through a pitch → image map. */
function marks(
  sportKey: string,
  toImage: (xM: number, yM: number) => { u: number; v: number },
  keys: readonly string[],
) {
  const at = new Map(videoLandmarks(sportKey).map((l) => [l.key, l]));
  return keys.flatMap((k) => {
    const l = at.get(k);
    if (!l) return [];
    const p = toImage(l.xM, l.yM);
    return [{ landmark: k, u: p.u, v: p.v }];
  });
}

describe("cameraPitchShare", () => {
  const { lengthM: L, widthM: W } = sportVideo("football").pitch;

  it("sees the whole pitch when the frame holds every corner", () => {
    // Straight down from above, the pitch filling the middle of the frame.
    const toImage = (x: number, y: number) => ({ u: 0.1 + (0.8 * x) / L, v: 0.1 + (0.8 * y) / W });
    const pts = marks("football", toImage, [
      "corner_far_left",
      "corner_far_right",
      "corner_near_right",
      "corner_near_left",
    ]);
    expect(cameraPitchShare("football", pts)).toBe(1);
  });

  it("sees half the pitch when the frame ends at the halfway line", () => {
    const toImage = (x: number, y: number) => ({ u: x / (0.5 * L), v: y / W });
    const pts = marks("football", toImage, [
      "corner_far_left",
      "corner_near_left",
      "halfway_far",
      "halfway_near",
      "centre_spot",
    ]);
    expect(cameraPitchShare("football", pts)).toBeCloseTo(0.5, 2);
  });

  it("works through a perspective view, cutting off what lies beyond the horizon", () => {
    // A camera behind the near touchline looking across: far points rise towards a horizon at v = 0.2. The frame
    // holds the pitch from x = 0 to 78% of its length.
    const seen = 0.78 * L;
    const toImage = (x: number, y: number) => {
      const depth = 1 + (W - y) / W; // 1 at the near touchline, 2 at the far one
      return { u: x / seen / depth + 0.5 - 0.5 / depth, v: 0.2 + 0.8 / depth };
    };
    const pts = marks("football", toImage, [
      "corner_far_left",
      "corner_near_left",
      "halfway_far",
      "halfway_near",
      "centre_spot",
    ]).filter((p) => p.u >= 0 && p.u <= 1 && p.v >= 0 && p.v <= 1);
    const share = cameraPitchShare("football", pts);
    expect(share).not.toBeNull();
    expect(share ?? 0).toBeGreaterThan(0.4);
    expect(share ?? 1).toBeLessThan(0.98);
  });

  it("uses the sport's own landmarks and pitch size (any sport, no sport-key branch)", () => {
    const { lengthM, widthM } = sportVideo("basketball").pitch;
    const toImage = (x: number, y: number) => ({
      u: 0.05 + (0.9 * x) / lengthM,
      v: 0.05 + (0.9 * y) / widthM,
    });
    const pts = marks("basketball", toImage, [
      "corner_far_left",
      "corner_far_right",
      "corner_near_right",
      "corner_near_left",
    ]);
    expect(cameraPitchShare("basketball", pts)).toBe(1);
  });

  it("refuses marks it can't use", () => {
    const toImage = (x: number, y: number) => ({ u: 0.1 + (0.8 * x) / L, v: 0.1 + (0.8 * y) / W });
    const three = marks("football", toImage, [
      "corner_far_left",
      "corner_far_right",
      "centre_spot",
    ]);
    expect(cameraPitchShare("football", three)).toBeNull();
    const line = marks("football", toImage, [
      "corner_far_left",
      "halfway_far",
      "corner_far_right",
      "centre_spot",
    ]);
    expect(cameraPitchShare("football", line)).toBeNull();
  });

  it("refuses marks that don't fit one picture (a landmark clicked in the wrong place)", () => {
    const toImage = (x: number, y: number) => ({ u: 0.1 + (0.8 * x) / L, v: 0.1 + (0.8 * y) / W });
    const pts = marks("football", toImage, [
      "corner_far_left",
      "corner_far_right",
      "corner_near_right",
      "corner_near_left",
      "centre_spot",
    ]).map((p) => (p.landmark === "centre_spot" ? { ...p, u: 0.15, v: 0.85 } : p));
    expect(cameraPitchShare("football", pts)).toBeNull();
  });
});
