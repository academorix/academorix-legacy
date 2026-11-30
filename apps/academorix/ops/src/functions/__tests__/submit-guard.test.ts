import assert from "node:assert/strict";
import { test } from "node:test";

import { createSubmitGuard } from "../submit-guard.function.ts";

test("a second submit while the first is in flight never reaches the server", async () => {
  const g = createSubmitGuard();
  let calls = 0;
  let release!: () => void;
  const first = g.run(
    () =>
      new Promise<string>((r) => {
        calls += 1;
        release = () => r("signed in");
      }),
  );
  // onComplete and Enter in the same render: the second sees the first at once.
  assert.equal(g.busy, true);
  const second = await g.run(async () => {
    calls += 1;
    return "again";
  });
  assert.equal(second, undefined);
  release();
  assert.equal(await first, "signed in");
  assert.equal(calls, 1);
  assert.equal(g.busy, false);
});

test("the guard is released after a refusal, so the corrected code can be sent", async () => {
  const g = createSubmitGuard();
  await assert.rejects(
    g.run(async () => {
      throw new Error("invalid_code");
    }),
    /invalid_code/,
  );
  assert.equal(g.busy, false);
  assert.equal(await g.run(async () => "ok"), "ok");
});
