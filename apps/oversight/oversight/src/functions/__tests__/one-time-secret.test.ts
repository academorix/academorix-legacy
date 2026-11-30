import assert from "node:assert/strict";
import { test } from "node:test";

import {
  NO_SECRET,
  secretOf,
  secretReducer,
  type SecretState,
} from "../one-time-secret.function.ts";

const SECRET = "ak_sample_0123456789";
const open = (): SecretState => secretReducer(NO_SECRET, { type: "show", secret: SECRET });

test("a secret that came opens the dialog, an empty one opens nothing", () => {
  assert.deepEqual(open(), { phase: "open", secret: SECRET, copied: false, confirmClose: false });
  assert.equal(secretOf(open()), SECRET);
  assert.deepEqual(secretReducer(NO_SECRET, { type: "show", secret: "" }), NO_SECRET);
  assert.equal(secretOf(NO_SECRET), null);
});

test("closing before the copy asks first, and closing again drops the secret", () => {
  const asked = secretReducer(open(), { type: "ask_close" });
  assert.equal(asked.phase, "open");
  assert.equal(asked.phase === "open" && asked.confirmClose, true);
  const gone = secretReducer(asked, { type: "ask_close" });
  assert.deepEqual(gone, NO_SECRET);
  assert.equal(JSON.stringify(gone).includes(SECRET), false);
});

test("keeping it open after the question starts over", () => {
  const asked = secretReducer(open(), { type: "ask_close" });
  const kept = secretReducer(asked, { type: "keep" });
  assert.equal(kept.phase === "open" && kept.confirmClose, false);
  assert.equal(secretOf(kept), SECRET);
});

test("once copied, closing closes at once and the secret is gone from the state", () => {
  const copied = secretReducer(open(), { type: "copied" });
  assert.equal(copied.phase === "open" && copied.copied, true);
  const gone = secretReducer(copied, { type: "ask_close" });
  assert.deepEqual(gone, NO_SECRET);
  assert.equal(secretOf(gone), null);
});

test("copying while the question is shown takes the question away", () => {
  const asked = secretReducer(open(), { type: "ask_close" });
  const copied = secretReducer(asked, { type: "copied" });
  assert.equal(copied.phase === "open" && copied.confirmClose, false);
});

test("close drops the secret whatever the state, and nothing brings it back", () => {
  assert.deepEqual(secretReducer(open(), { type: "close" }), NO_SECRET);
  assert.deepEqual(secretReducer(NO_SECRET, { type: "close" }), NO_SECRET);
  for (const type of ["copied", "ask_close", "keep"] as const)
    assert.deepEqual(secretReducer(NO_SECRET, { type }), NO_SECRET);
});

test("a second secret replaces the first and starts unconfirmed", () => {
  const copied = secretReducer(open(), { type: "copied" });
  const next = secretReducer(copied, { type: "show", secret: "ak_other_999" });
  assert.deepEqual(next, {
    phase: "open",
    secret: "ak_other_999",
    copied: false,
    confirmClose: false,
  });
});
