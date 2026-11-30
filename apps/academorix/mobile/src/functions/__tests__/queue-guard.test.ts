import { describe, expect, it, vi } from "vitest";

import { confirmLeaveWithQueue, type GuardChoice } from "../queue-guard.function";

const unsent = [{ key: "k1" }, { key: "k2" }];
const deps = (choice: GuardChoice, flushed = { remaining: 0, conflicts: 0 }) => ({
  unsent,
  ask: vi.fn(async () => choice),
  flush: vi.fn(async () => flushed),
  discard: vi.fn(async (_key: string) => undefined),
  onStillUnsent: vi.fn(),
});

describe("confirmLeaveWithQueue (spec 054 11.6)", () => {
  it("lets the person go on without asking when nothing is queued", async () => {
    const d = { ...deps("cancel"), unsent: [] };
    await expect(confirmLeaveWithQueue(d)).resolves.toBe(true);
    expect(d.ask).not.toHaveBeenCalled();
  });

  it("cancel keeps the person here and the queue intact", async () => {
    const d = deps("cancel");
    await expect(confirmLeaveWithQueue(d)).resolves.toBe(false);
    expect(d.ask).toHaveBeenCalledWith(2);
    expect(d.discard).not.toHaveBeenCalled();
    expect(d.flush).not.toHaveBeenCalled();
  });

  it("discard drops every unsent entry, then continues", async () => {
    const d = deps("discard");
    await expect(confirmLeaveWithQueue(d)).resolves.toBe(true);
    expect(d.discard.mock.calls.map((c) => c[0])).toEqual(["k1", "k2"]);
  });

  it("send now continues once the queue is empty", async () => {
    const d = deps("send");
    await expect(confirmLeaveWithQueue(d)).resolves.toBe(true);
    expect(d.onStillUnsent).not.toHaveBeenCalled();
  });

  it("send now stays put and says how many are left when some could not be sent", async () => {
    const d = deps("send", { remaining: 1, conflicts: 1 });
    await expect(confirmLeaveWithQueue(d)).resolves.toBe(false);
    expect(d.onStillUnsent).toHaveBeenCalledWith(2);
  });

  it("a failed flush counts everything as still unsent", async () => {
    const d = { ...deps("send"), flush: vi.fn(async () => Promise.reject(new Error("offline"))) };
    await expect(confirmLeaveWithQueue(d)).resolves.toBe(false);
    expect(d.onStillUnsent).toHaveBeenCalledWith(2);
  });
});
