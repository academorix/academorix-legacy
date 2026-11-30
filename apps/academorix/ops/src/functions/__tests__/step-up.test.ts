import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createStepUpStore,
  onOperatorSessionRefused,
  operatorSessionRefused,
} from "../step-up.function.ts";

test("step-up: a request opens the dialog and waits for the answer", async () => {
  const s = createStepUpStore();
  let changes = 0;
  s.subscribe(() => changes++);
  assert.equal(s.pending(), false);
  const asked = s.request();
  assert.equal(s.pending(), true);
  assert.equal(changes, 1);
  s.settle(true);
  assert.equal(await asked, true);
  assert.equal(s.pending(), false);
  assert.equal(changes, 2);
});

test("step-up: writes refused while the dialog is open share one answer", async () => {
  const s = createStepUpStore();
  let changes = 0;
  s.subscribe(() => changes++);
  const a = s.request();
  const b = s.request();
  assert.equal(changes, 1);
  s.settle(false);
  assert.deepEqual(await Promise.all([a, b]), [false, false]);
  // The next refusal asks again.
  const c = s.request();
  assert.equal(s.pending(), true);
  s.settle(true);
  assert.equal(await c, true);
});

test("step-up: settling with nothing pending does nothing; unsubscribe stops the notices", () => {
  const s = createStepUpStore();
  let changes = 0;
  const off = s.subscribe(() => changes++);
  s.settle(true);
  assert.equal(changes, 0);
  off();
  void s.request();
  assert.equal(changes, 0);
});

test("a refused operator session notifies the shell", () => {
  let n = 0;
  const off = onOperatorSessionRefused(() => n++);
  operatorSessionRefused();
  off();
  operatorSessionRefused();
  assert.equal(n, 1);
});
