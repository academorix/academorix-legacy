import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { classifyError, failureSentence } from "#components/platform/errors";
import { ClaimRefused, claimOrThrow } from "../claim-result";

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
  it("is a refusal the toast words with the server's reason, not 'something went wrong'", async () => {
    const refused = { ok: [], failed: [{ id: "exp_1", message: "Already paid" }] };
    const e = await claimOrThrow(Promise.resolve(refused)).catch((x: unknown) => x);
    assert.ok(e instanceof ClaimRefused);
    assert.equal(classifyError(e), "validation");
    assert.equal(
      failureSentence(e, classifyError(e), (_k, fallback) => fallback),
      "Already paid",
    );
  });
});
