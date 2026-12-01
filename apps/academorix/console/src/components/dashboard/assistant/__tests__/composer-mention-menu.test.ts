import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MENTION_MIN_LETTERS,
  mentionInputAria,
  mentionMenuShown,
  mentionOptionId,
  nextMentionIndex,
} from "../composer-model.ts";

test("the @ menu shows only with an open mention and two letters", () => {
  assert.equal(MENTION_MIN_LETTERS, 2);
  assert.equal(mentionMenuShown(false, "om"), false);
  assert.equal(mentionMenuShown(true, ""), false);
  assert.equal(mentionMenuShown(true, "o"), false);
  assert.equal(mentionMenuShown(true, " o "), false);
  assert.equal(mentionMenuShown(true, "om"), true);
  assert.equal(mentionMenuShown(true, "U12 Girls"), true);
});

test("the arrow keys wrap at both ends", () => {
  assert.equal(nextMentionIndex(0, "ArrowDown", 3), 1);
  assert.equal(nextMentionIndex(2, "ArrowDown", 3), 0);
  assert.equal(nextMentionIndex(0, "ArrowUp", 3), 2);
  assert.equal(nextMentionIndex(1, "ArrowUp", 3), 0);
  // A highlight left over from a longer list starts from the list's end.
  assert.equal(nextMentionIndex(5, "ArrowDown", 3), 0);
  assert.equal(nextMentionIndex(0, "ArrowDown", 0), 0);
  assert.equal(nextMentionIndex(0, "ArrowUp", 1), 0);
});

test("each hit has its own id under the menu", () => {
  assert.equal(mentionOptionId(":r3:", 0), ":r3:-option-0");
  assert.notEqual(mentionOptionId(":r3:", 1), mentionOptionId(":r3:", 2));
});

test("the textarea names the menu and the highlighted hit only while the menu shows", () => {
  assert.deepEqual(mentionInputAria(false, "m", 0, 3), {
    "aria-autocomplete": "list",
    "aria-controls": undefined,
    "aria-activedescendant": undefined,
  });
  assert.deepEqual(mentionInputAria(true, "m", 1, 3), {
    "aria-autocomplete": "list",
    "aria-controls": "m",
    "aria-activedescendant": "m-option-1",
  });
  // Searching or no hits: the menu is named, no hit is.
  assert.deepEqual(mentionInputAria(true, "m", 0, 0), {
    "aria-autocomplete": "list",
    "aria-controls": "m",
    "aria-activedescendant": undefined,
  });
  // A stale highlight never points past the list.
  assert.equal(mentionInputAria(true, "m", 7, 2)["aria-activedescendant"], "m-option-1");
});
