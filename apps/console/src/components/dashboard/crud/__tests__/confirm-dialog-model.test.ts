import assert from "node:assert/strict";
import { test } from "node:test";

import { confirmLook, runConfirm } from "../confirm-dialog-model";

test("danger (and no tone) is the red key with the danger icon; default is the neutral secondary", () => {
  assert.deepEqual(confirmLook("danger"), { iconStatus: "danger", confirmVariant: "danger" });
  assert.deepEqual(confirmLook(undefined), { iconStatus: "danger", confirmVariant: "danger" });
  assert.deepEqual(confirmLook("default"), { iconStatus: "accent", confirmVariant: "secondary" });
});

test("waits (busy on, then off), then closes when the work ends well", async () => {
  const busy: boolean[] = [];
  let done = 0;
  const outcome = await runConfirm(async () => {}, {
    onBusy: (b) => busy.push(b),
    onDone: () => (done += 1),
  });
  assert.equal(outcome, "closed");
  assert.deepEqual(busy, [true, false]);
  assert.equal(done, 1);
});

test("stays open when the work throws, without an unhandled rejection", async () => {
  const busy: boolean[] = [];
  let done = 0;
  const outcome = await runConfirm(() => Promise.reject(new Error("refused")), {
    onBusy: (b) => busy.push(b),
    onDone: () => (done += 1),
  });
  assert.equal(outcome, "stayed");
  assert.deepEqual(busy, [true, false]);
  assert.equal(done, 0);
});

test("a synchronous confirm also closes", async () => {
  let done = 0;
  const outcome = await runConfirm(() => {}, { onBusy: () => {}, onDone: () => (done += 1) });
  assert.equal(outcome, "closed");
  assert.equal(done, 1);
});
