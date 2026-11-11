import assert from "node:assert/strict";
import { test } from "node:test";

import { answerBlocks } from "./answer-text-model";

test("paragraphs, lists and headings; nothing else is markup", () => {
  assert.deepEqual(
    answerBlocks(
      "# This week\nTwo players missed.\nBoth in U10.\n\n- Omar\n- Adam\n1. Call\n2) Book\n<b>x</b>",
    ),
    [
      { kind: "h", text: "This week" },
      { kind: "p", lines: ["Two players missed.", "Both in U10."] },
      { kind: "ul", items: ["Omar", "Adam"] },
      { kind: "ol", items: ["Call", "Book"] },
      { kind: "p", lines: ["<b>x</b>"] },
    ],
  );
});

test("blank text has no blocks", () => {
  assert.deepEqual(answerBlocks("\n\n  \n"), []);
});
