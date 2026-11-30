import type { SocketHandlers } from "@academorix/collaboration";
import { describe, expect, it, vi } from "vitest";

import { createCommunityFeed, parseCommunityFrame } from "../community-stream";

function fakeOpener() {
  const paths: string[] = [];
  let h: SocketHandlers | null = null;
  const close = vi.fn();
  const open = (path: string, handlers: SocketHandlers) => {
    paths.push(path);
    h = handlers;
    return { send: () => undefined, close };
  };
  return { open, paths, close, server: () => h! };
}

describe("community stream", () => {
  it("parses notice frames and ignores hello, ping and junk", () => {
    expect(
      parseCommunityFrame({ t: "comment", targetType: "live", targetId: "clv_1", at: "x" }),
    ).toEqual({ kind: "comment", targetType: "live", targetId: "clv_1" });
    expect(parseCommunityFrame({ t: "post", targetType: "post", targetId: "cpo_1" })).toEqual({
      kind: "post",
      targetType: "post",
      targetId: "cpo_1",
    });
    expect(parseCommunityFrame({ t: "hello" })).toBeNull();
    expect(parseCommunityFrame({ t: "ping" })).toBeNull();
    expect(parseCommunityFrame({ t: "comment", targetType: "comment", targetId: "x" })).toBeNull();
    expect(parseCommunityFrame({ t: "comment", targetType: "post", targetId: "" })).toBeNull();
    expect(parseCommunityFrame("nope")).toBeNull();
  });

  it("shares one socket, reports live state and closes after the last subscriber", () => {
    const o = fakeOpener();
    const feed = createCommunityFeed(o.open);
    const a = { event: vi.fn(), live: vi.fn() };
    const b = { event: vi.fn(), live: vi.fn() };
    const offA = feed.subscribe(a);
    const offB = feed.subscribe(b);
    expect(o.paths).toEqual(["/community/stream"]);
    expect(feed.isLive()).toBe(false);

    o.server().onOpen();
    expect(feed.isLive()).toBe(true);
    expect(a.live).toHaveBeenCalledWith(true);
    const late = { event: vi.fn(), live: vi.fn() };
    const offLate = feed.subscribe(late);
    expect(late.live).toHaveBeenCalledWith(true); // joined an open socket
    offLate();
    expect(o.paths).toHaveLength(1);

    o.server().onMessage({ t: "reaction", targetType: "post", targetId: "cpo_1" });
    o.server().onMessage({ t: "ping" });
    expect(b.event).toHaveBeenCalledTimes(1);
    expect(b.event).toHaveBeenCalledWith({
      kind: "reaction",
      targetType: "post",
      targetId: "cpo_1",
    });

    o.server().onClose({ final: true });
    expect(a.live).toHaveBeenLastCalledWith(false);
    expect(feed.isLive()).toBe(false);

    offA();
    expect(o.close).not.toHaveBeenCalled();
    offB();
    expect(feed.isLive()).toBe(false);
  });
});
