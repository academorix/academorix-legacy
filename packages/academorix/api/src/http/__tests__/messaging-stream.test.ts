import type { SocketHandlers } from "@academorix/collaboration";
import { describe, expect, it, vi } from "vitest";

import { createMessagingFeed, parseMessagingFrame } from "../messaging-stream";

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

describe("messaging stream", () => {
  it("parses message / read frames and ignores hello, ping and junk", () => {
    expect(parseMessagingFrame({ t: "message", threadId: "thr_1", messageId: "msg_1" })).toEqual({
      kind: "message",
      threadId: "thr_1",
      messageId: "msg_1",
    });
    expect(parseMessagingFrame({ t: "read", threadId: "thr_1", at: "x" })).toEqual({
      kind: "read",
      threadId: "thr_1",
    });
    expect(parseMessagingFrame({ t: "hello", threadId: "" })).toBeNull();
    expect(parseMessagingFrame({ t: "ping", threadId: "" })).toBeNull();
    expect(parseMessagingFrame({ t: "message", threadId: "" })).toBeNull();
    expect(parseMessagingFrame("nope")).toBeNull();
  });

  it("shares one socket, reports live state and closes after the last subscriber", () => {
    const o = fakeOpener();
    const feed = createMessagingFeed(o.open);
    const a = { event: vi.fn(), live: vi.fn() };
    const b = { event: vi.fn(), live: vi.fn() };
    const offA = feed.subscribe(a);
    const offB = feed.subscribe(b);
    expect(o.paths).toEqual(["/messaging/stream"]);
    expect(feed.isLive()).toBe(false);

    o.server().onOpen();
    expect(feed.isLive()).toBe(true);
    expect(a.live).toHaveBeenCalledWith(true);
    const late = { event: vi.fn(), live: vi.fn() };
    const offLate = feed.subscribe(late);
    expect(late.live).toHaveBeenCalledWith(true); // joined an open socket
    offLate();
    expect(o.paths).toHaveLength(1);

    o.server().onMessage({ t: "message", threadId: "thr_1", messageId: "msg_1" });
    o.server().onMessage({ t: "ping", threadId: "", at: "" });
    expect(b.event).toHaveBeenCalledTimes(1);
    expect(b.event).toHaveBeenCalledWith({
      kind: "message",
      threadId: "thr_1",
      messageId: "msg_1",
    });

    o.server().onClose({ final: true });
    expect(feed.isLive()).toBe(false);
    expect(a.live).toHaveBeenLastCalledWith(false);

    offA();
    expect(o.close).not.toHaveBeenCalled();
    offB();
    expect(feed.isLive()).toBe(false);
  });
});
