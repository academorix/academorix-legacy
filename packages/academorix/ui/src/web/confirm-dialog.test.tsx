import { describe, expect, it, vi } from "vitest";

import { confirmLook, runConfirm } from "./confirm-dialog-model";

describe("confirmLook", () => {
  it("a dangerous confirm is the red key with the danger icon; a plain one is the neutral secondary", () => {
    expect(confirmLook("danger")).toEqual({ iconStatus: "danger", confirmVariant: "danger" });
    expect(confirmLook("neutral")).toEqual({ iconStatus: "accent", confirmVariant: "secondary" });
  });
});

describe("runConfirm", () => {
  it("waits (busy on, then off), then closes when the work ends well", async () => {
    const busy = vi.fn();
    const done = vi.fn();
    const outcome = await runConfirm(async () => {}, { onBusy: busy, onDone: done });
    expect(outcome).toBe("closed");
    expect(busy.mock.calls).toEqual([[true], [false]]);
    expect(done).toHaveBeenCalledOnce();
  });

  it("stays open when the work throws: the caller shows the error, nothing closes", async () => {
    const busy = vi.fn();
    const done = vi.fn();
    const outcome = await runConfirm(
      () => {
        throw new Error("refused");
      },
      { onBusy: busy, onDone: done },
    );
    expect(outcome).toBe("stayed");
    expect(busy.mock.calls).toEqual([[true], [false]]);
    expect(done).not.toHaveBeenCalled();
  });

  it("a synchronous confirm also closes", async () => {
    const done = vi.fn();
    expect(await runConfirm(() => {}, { onBusy: () => {}, onDone: done })).toBe("closed");
    expect(done).toHaveBeenCalledOnce();
  });
});
