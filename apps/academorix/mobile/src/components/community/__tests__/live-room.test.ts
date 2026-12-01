import { describe, expect, it } from "vitest";

import { readSource } from "@/src/components/pilot-states/contract";

import { liveRoomId } from "../live-room";

/*
 * COM-14, walkthrough defect 7: a "live now" push opened during the arrival journey must never
 * crash the live room. The room only mounts with a usable id and the community on; anything else
 * is a calm message with a way back; a failure while drawing is caught by the route's boundary.
 */
describe("liveRoomId", () => {
  it("accepts one server-shaped id", () => {
    expect(liveRoomId("live_01HZX")).toBe("live_01HZX");
    expect(liveRoomId(["live_01HZX"])).toBe("live_01HZX");
  });

  it("refuses a missing, empty, repeated or malformed id", () => {
    expect(liveRoomId(undefined)).toBeNull();
    expect(liveRoomId(null)).toBeNull();
    expect(liveRoomId("")).toBeNull();
    expect(liveRoomId([])).toBeNull();
    expect(liveRoomId(["a", "b"])).toBeNull();
    expect(liveRoomId("../../notifications")).toBeNull();
    expect(liveRoomId("live 1")).toBeNull();
    expect(liveRoomId("x".repeat(101))).toBeNull();
  });
});

describe("the live room route", () => {
  const src = readSource("src/app/community/live/[id].tsx");

  it("reads the id through liveRoomId and mounts the room only with it", () => {
    expect(src).toContain("liveRoomId(id)");
    expect(src).not.toContain("id as Id<");
    expect(src).toMatch(/liveId === null/);
    expect(src).toContain("<LiveRoom liveId=");
  });

  it("answers a switched-off community and a bad id with a calm message, not a throw", () => {
    expect(src).toContain('testID="community.live.off"');
    expect(src).toContain('testID="community.live.invalid"');
    expect(src).toMatch(/if \(!on\)/);
  });

  it("exports an ErrorBoundary with try again and go back", () => {
    expect(src).toMatch(/export function ErrorBoundary\(/);
    expect(src).toContain("community.live.failed.retry");
    expect(src).toContain("community.live.failed.back");
  });

  it("leaves the push-tap logic to deep-link (no live special case there)", () => {
    expect(readSource("src/components/deep-link-runtime/deep-link-runtime.tsx")).not.toMatch(
      /community\/live/,
    );
  });

  it("the route's error boundary reports the failure with a value-free context", () => {
    const route = readSource("src/app/community/live/[id].tsx");
    expect(route).toContain('reportError(error, { area: "community.live" })');
  });
});
