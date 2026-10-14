import type { SocketHandlers } from "@academorix/collaboration";
import { describe, expect, it, vi } from "vitest";

import { createMessageFeed, parseMessageFrame } from "./messaging-feed";

function fakeOpener() {
  const sent: object[] = [];
  let h: SocketHandlers | null = null;
  const close = vi.fn();
  const open = (_path: string, handlers: SocketHandlers) => {
    h = handlers;
    return { send: (m: object) => void sent.push(m), close };
  };
  return { open, sent, close, server: () => h! };
}

describe("message feed", () => {
  describe("parseMessageFrame", () => {
    it("accepts a message frame", () => {
      const f = parseMessageFrame({
        t: "message",
        threadId: "thr_123",
        messageId: "msg_456",
        at: "2026-10-14T10:00:00Z",
      });
      expect(f).toEqual({
        kind: "message",
        threadId: "thr_123",
        messageId: "msg_456",
        at: "2026-10-14T10:00:00Z",
      });
    });

    it("accepts a read frame", () => {
      const f = parseMessageFrame({ t: "read", threadId: "thr_123", at: "2026-10-14T10:00:00Z" });
      expect(f).toEqual({
        kind: "read",
        threadId: "thr_123",
        messageId: undefined,
        at: "2026-10-14T10:00:00Z",
      });
    });

    it("rejects hello and ping", () => {
      expect(parseMessageFrame({ t: "hello", threadId: "", at: "" })).toBeNull();
      expect(parseMessageFrame({ t: "ping", threadId: "", at: "" })).toBeNull();
    });

    it("rejects malformed frames", () => {
      expect(parseMessageFrame(null)).toBeNull();
      expect(parseMessageFrame({})).toBeNull();
      expect(parseMessageFrame({ t: "message" })).toBeNull();
      expect(parseMessageFrame({ t: "message", threadId: 123, at: "" })).toBeNull();
      expect(parseMessageFrame({ t: "message", threadId: "", at: "" })).toBeNull();
      expect(parseMessageFrame({ t: "unknown", threadId: "thr_123", at: "" })).toBeNull();
    });
  });

  describe("feed lifecycle", () => {
    it("opens on the first subscriber and closes after the last", () => {
      const o = fakeOpener();
      const feed = createMessageFeed(o.open);

      const off1 = feed.subscribe({ frame: vi.fn(), reconnected: vi.fn() });
      expect(o.close).not.toHaveBeenCalled();

      const off2 = feed.subscribe({ frame: vi.fn(), reconnected: vi.fn() });
      expect(o.close).not.toHaveBeenCalled();

      off1();
      expect(o.close).not.toHaveBeenCalled();

      off2();
      expect(o.close).toHaveBeenCalled();
    });

    it("calls reconnected on a reconnect", () => {
      const o = fakeOpener();
      const feed = createMessageFeed(o.open);
      const reconnected = vi.fn();
      feed.subscribe({ frame: vi.fn(), reconnected });

      o.server().onOpen();
      expect(reconnected).not.toHaveBeenCalled();

      o.server().onOpen();
      expect(reconnected).toHaveBeenCalled();
    });

    it("delivers message and read frames to subscribers", () => {
      const o = fakeOpener();
      const feed = createMessageFeed(o.open);
      const frames: unknown[] = [];
      feed.subscribe({ frame: (f) => frames.push(f), reconnected: vi.fn() });

      o.server().onMessage({ t: "hello", threadId: "", at: "" });
      o.server().onMessage({ t: "message", threadId: "thr_1", messageId: "msg_1", at: "t1" });
      o.server().onMessage({ t: "ping", threadId: "", at: "" });
      o.server().onMessage({ t: "read", threadId: "thr_1", at: "t2" });

      expect(frames).toEqual([
        { kind: "message", threadId: "thr_1", messageId: "msg_1", at: "t1" },
        { kind: "read", threadId: "thr_1", messageId: undefined, at: "t2" },
      ]);
    });
  });
});
