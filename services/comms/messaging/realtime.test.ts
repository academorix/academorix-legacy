import { describe, expect, it, vi } from "vitest";

import { roomOf } from "./realtime";

describe("messaging realtime rooms", () => {
  it("keys a room by tenant and user so a socket only hears its own caller", () => {
    expect(roomOf("t1", "u1")).not.toBe(roomOf("t2", "u1"));
    expect(roomOf("t1", "u1")).not.toBe(roomOf("t1", "u2"));
  });

  it("nudge publishes once per distinct recipient, ids only", async () => {
    vi.resetModules();
    const publish = vi.fn(async () => ({ seq: 1, fannedOut: true }));
    vi.doMock("../../lib/realtime/relay", () => ({
      RoomRelay: class {
        publish = publish;
      },
    }));
    vi.doMock("./cache", () => ({ relaySeq: {}, relayLog: {} }));
    const { nudge } = await import("./realtime");
    await nudge("t1", ["u1", "u2", "u1"], "thr_1");
    expect(publish).toHaveBeenCalledTimes(2);
    expect(publish).toHaveBeenCalledWith("t1:u1", { threadId: "thr_1" });
  });
});
