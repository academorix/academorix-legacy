import { describe, expect, it } from "vitest";

import { chunkReadTargets, readTogether } from "../functions/batch-reads.function";

/*
 * Pure (ACA-2249): how a written chunk of the emergency hand-off schedules its reads. They used to
 * run one after another (addresses, then digits, then the claim, then the push labels); now they
 * start together, the claim runs meanwhile, and only the sends wait for them. Every read is still
 * one call for the chunk, for exactly the recipients it was for before.
 */

/** A read that starts when called and ends when the test says so. */
function gated<T>(value: T) {
  let release!: () => void;
  let started = false;
  const done = new Promise<void>((r) => (release = r));
  return {
    read: async () => {
      started = true;
      await done;
      return value;
    },
    started: () => started,
    release: () => release(),
  };
}

describe("readTogether", () => {
  it("starts every read at once: none waits for another to end", async () => {
    const a = gated("contacts");
    const b = gated("labels");
    let settled = false;
    const all = readTogether([a.read, b.read]).then(() => (settled = true));
    await Promise.resolve();
    expect(a.started()).toBe(true);
    expect(b.started()).toBe(true);
    a.release();
    await new Promise((r) => setTimeout(r, 0));
    expect(settled).toBe(false); // still waiting on the other read
    b.release();
    await all;
    expect(settled).toBe(true);
  });

  it("never rejects: a read that rejects, or throws before its first await, leaves the others running", async () => {
    const slow = gated("digits");
    const all = readTogether([
      async () => {
        throw new Error("identity down");
      },
      () => {
        throw new Error("thrown at once");
      },
      slow.read,
    ]);
    expect(slow.started()).toBe(true);
    slow.release();
    await expect(all).resolves.toBeUndefined();
  });

  it("settles at once with nothing to read", async () => {
    await expect(readTogether([])).resolves.toBeUndefined();
  });
});

describe("chunkReadTargets", () => {
  const row = (recipientUserId: string, mails: boolean, emergencyPush: boolean) => ({
    recipientUserId,
    mails,
    emergencyPush,
  });

  it("addresses for an email due now, labels for an emergency push due now, each recipient once, in chunk order", () => {
    expect(
      chunkReadTargets([
        row("usr_b", true, true),
        row("usr_a", true, false),
        row("usr_c", false, true),
        row("usr_b", true, true), // a second notification of the same recipient
        row("usr_d", false, false), // inbox only (or deferred): nothing is read for it
      ]),
    ).toEqual({ mailed: ["usr_b", "usr_a"], pushed: ["usr_b", "usr_c"] });
  });

  it("nothing for a chunk with no email and no emergency push due", () => {
    expect(chunkReadTargets([row("usr_a", false, false)])).toEqual({ mailed: [], pushed: [] });
    expect(chunkReadTargets([])).toEqual({ mailed: [], pushed: [] });
  });
});
