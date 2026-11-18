import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { claimOrThrow } from "./claim-result";

describe("claimOrThrow (X13: a refused claim is not approved or paid)", () => {
  it("passes an accepted claim through", async () => {
    const r = { ok: ["exp_1"], failed: [] };
    assert.deepEqual(await claimOrThrow(Promise.resolve(r)), r);
  });
  it("throws the server's words when the claim was refused", async () => {
    await assert.rejects(
      claimOrThrow(Promise.resolve({ ok: [], failed: [{ id: "exp_1", message: "Already paid" }] })),
      /Already paid/,
    );
  });
  it("names each distinct reason once", async () => {
    await assert.rejects(
      claimOrThrow(
        Promise.resolve({
          ok: [],
          failed: [
            { id: "a", message: "Over the limit" },
            { id: "b", message: "Over the limit" },
          ],
        }),
      ),
      (e: Error) => e.message === "Over the limit",
    );
  });
});
