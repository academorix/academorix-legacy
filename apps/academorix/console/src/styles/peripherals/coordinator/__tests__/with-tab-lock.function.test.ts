/**
 * Purpose: unit tests of `withTabLock`: it returns the task's result, runs tasks of one name one at a time, releases
 *          the lock when the task throws, and lets tasks of different names run together.
 * Boundary: test only; uses the memory method.
 * Runtime: node (node:test)
 * Governing contract: ACA-2792 wave h3; ported from Stackra (see ../../NOTICE).
 */
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { MEMORY_ELECTIONS } from "../elect-in-memory.function";
import { ElectionMethod } from "../election-method.constant";
import { withTabLock } from "../with-tab-lock.function";

const memory = { method: ElectionMethod.Memory };

/** A promise and the function that resolves it. */
function deferred(): { readonly promise: Promise<void>; readonly resolve: () => void } {
  let resolve = (): void => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe("withTabLock", () => {
  afterEach(() => {
    MEMORY_ELECTIONS.clear();
  });

  it("returns the task's result and releases the lock", async () => {
    assert.equal(await withTabLock("settings", () => 42, memory), 42);
    assert.equal(MEMORY_ELECTIONS.has("settings"), false);
  });

  it("runs tasks of one name one at a time", async () => {
    const order: string[] = [];
    const gate = deferred();
    const first = withTabLock(
      "settings",
      async () => {
        order.push("first:start");
        await gate.promise;
        order.push("first:end");
      },
      memory,
    );
    const second = withTabLock("settings", () => order.push("second"), memory);
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
    assert.deepEqual(order, ["first:start"]);
    gate.resolve();
    await Promise.all([first, second]);
    assert.deepEqual(order, ["first:start", "first:end", "second"]);
  });

  it("releases the lock when the task throws", async () => {
    await assert.rejects(
      withTabLock(
        "settings",
        () => {
          throw new Error("broken");
        },
        memory,
      ),
      { message: "broken" },
    );
    assert.equal(await withTabLock("settings", () => "next", memory), "next");
  });

  it("lets tasks of different names run together", async () => {
    const gate = deferred();
    const held = withTabLock("settings", () => gate.promise, memory);
    assert.equal(await withTabLock("other", () => "free", memory), "free");
    gate.resolve();
    await held;
  });
});
