import { describe, expect, it, vi } from "vitest";

import { followCommunityStream } from "../community";

/*
 * Review 2026-11-12, F1: with the academy's `community` module off the server refuses
 * `/community/stream`, and a refused socket is retried forever. So nothing may open it then.
 */
const handlers = { event: () => undefined, live: () => undefined };

function fakeRealtime() {
  const off = vi.fn();
  const subscribe = vi.fn(() => off);
  const community = vi.fn(() => ({ subscribe }));
  return { realtime: { community } as never, community, subscribe, off };
}

describe("followCommunityStream", () => {
  it("opens no socket while the community module is off", () => {
    const r = fakeRealtime();
    const off = followCommunityStream(r.realtime, false, handlers);
    expect(r.community).not.toHaveBeenCalled();
    expect(r.subscribe).not.toHaveBeenCalled();
    expect(() => off()).not.toThrow();
  });

  it("subscribes once while it is on, and leaves on clean-up", () => {
    const r = fakeRealtime();
    const off = followCommunityStream(r.realtime, true, handlers);
    expect(r.subscribe).toHaveBeenCalledTimes(1);
    expect(r.subscribe).toHaveBeenCalledWith(handlers);
    off();
    expect(r.off).toHaveBeenCalledTimes(1);
  });

  it("does nothing without a realtime connection, or on a build with no stream", () => {
    expect(() => followCommunityStream(null, true, handlers)()).not.toThrow();
    const broken = {
      community: () => {
        throw new Error("no stream");
      },
    } as never;
    expect(() => followCommunityStream(broken, true, handlers)()).not.toThrow();
  });
});
