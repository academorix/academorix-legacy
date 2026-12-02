import { describe, expect, it } from "vitest";

import { confirmLook, runConfirm } from "../confirm-dialog-model";

describe("confirmation rules", () => {
  it("danger (and no tone) is the red key with the danger icon; default is the neutral secondary", () => {
    expect(confirmLook("danger")).toEqual({ iconStatus: "danger", confirmVariant: "danger" });
    expect(confirmLook(undefined)).toEqual({ iconStatus: "danger", confirmVariant: "danger" });
    expect(confirmLook("default")).toEqual({ iconStatus: "accent", confirmVariant: "secondary" });
  });

  it("waits (busy on, then off), then closes when the work ends well", async () => {
    const busy: boolean[] = [];
    let done = 0;
    const outcome = await runConfirm(async () => {}, {
      onBusy: (b) => busy.push(b),
      onDone: () => (done += 1),
    });
    expect(outcome).toBe("closed");
    expect(busy).toEqual([true, false]);
    expect(done).toBe(1);
  });

  it("stays open when the work throws, without an unhandled rejection", async () => {
    const busy: boolean[] = [];
    let done = 0;
    const outcome = await runConfirm(() => Promise.reject(new Error("refused")), {
      onBusy: (b) => busy.push(b),
      onDone: () => (done += 1),
    });
    expect(outcome).toBe("stayed");
    expect(busy).toEqual([true, false]);
    expect(done).toBe(0);
  });

  it("a synchronous confirm also closes", async () => {
    let done = 0;
    const outcome = await runConfirm(() => {}, { onBusy: () => {}, onDone: () => (done += 1) });
    expect(outcome).toBe("closed");
    expect(done).toBe(1);
  });
});
