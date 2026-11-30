import assert from "node:assert/strict";
import { test } from "node:test";

import {
  termDraftActions,
  termDraftChip,
  termDraftTextProblem,
} from "../term-draft-editor-model.ts";

test("a draft can be kept or discarded, not shared; edits block keep and share", () => {
  assert.deepEqual(termDraftActions("draft", false), {
    edit: true,
    keep: true,
    discard: true,
    restore: false,
    share: false,
  });
  assert.equal(termDraftActions("draft", true).keep, false);
  assert.equal(termDraftActions("kept", false).share, true);
  assert.equal(termDraftActions("kept", true).share, false);
});

test("shared is closed, discarded can only be restored", () => {
  assert.deepEqual(termDraftActions("shared", false), {
    edit: false,
    keep: false,
    discard: false,
    restore: false,
    share: false,
  });
  const d = termDraftActions("discarded", false);
  assert.equal(d.restore, true);
  assert.equal(d.edit, false);
});

test("chips and text rules", () => {
  assert.equal(termDraftChip("shared"), "published");
  assert.equal(termDraftChip("discarded"), "inactive");
  assert.equal(termDraftChip("draft"), "pending");
  assert.equal(termDraftTextProblem("  "), "empty");
  assert.equal(termDraftTextProblem("x".repeat(2001)), "tooLong");
  assert.equal(termDraftTextProblem("ok"), null);
});
