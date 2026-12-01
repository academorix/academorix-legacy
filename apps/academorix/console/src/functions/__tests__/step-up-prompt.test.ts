import assert from "node:assert/strict";
import test from "node:test";

import { createStepUpPrompt } from "../step-up-prompt.ts";

test("asking opens the dialog; the answer closes it and resolves every waiting request", async () => {
  const p = createStepUpPrompt();
  let changes = 0;
  p.subscribe(() => {
    changes += 1;
  });
  assert.equal(p.isOpen(), false);
  const first = p.ask();
  const second = p.ask();
  assert.equal(first, second);
  assert.equal(p.isOpen(), true);
  p.answer(true);
  assert.equal(await first, true);
  assert.equal(await second, true);
  assert.equal(p.isOpen(), false);
  assert.equal(changes, 2);
});

test("a closed dialog answers no; the first answer wins", async () => {
  const p = createStepUpPrompt();
  const asked = p.ask();
  p.answer(false);
  p.answer(true);
  assert.equal(await asked, false);
  // Nothing open: an answer changes nothing, and the next ask opens a new dialog.
  p.answer(true);
  const again = p.ask();
  assert.equal(p.isOpen(), true);
  p.answer(true);
  assert.equal(await again, true);
});

test("unsubscribing stops the updates", () => {
  const p = createStepUpPrompt();
  let changes = 0;
  const stop = p.subscribe(() => {
    changes += 1;
  });
  stop();
  void p.ask();
  p.answer(false);
  assert.equal(changes, 0);
});
