import assert from "node:assert/strict";
import { test } from "node:test";

import {
  policyBlocks,
  policyInline,
  policyTextBlocks,
  prefixLines,
  wrapSelection,
} from "../policy-markup.function.ts";

const safe = (a: string) => /^(https:\/\/|\/)/.test(a);

test("bold and a safe link become parts; an unsafe link is only its words", () => {
  assert.deepEqual(
    policyInline("Read **this** and [the terms](/terms) or [x](javascript:alert(1))", safe),
    [
      { kind: "text", text: "Read " },
      { kind: "bold", text: "this" },
      { kind: "text", text: " and " },
      { kind: "link", text: "the terms", href: "/terms" },
      { kind: "text", text: " or " },
      { kind: "text", text: "x" },
      { kind: "text", text: ")" },
    ],
  );
});

test("heading lines, list lines and text make three kinds of block", () => {
  assert.deepEqual(
    policyBlocks("### Cancelling\nWrite to us.\n- one\n- two", safe).map((b) => b.kind),
    ["h", "p", "ul"],
  );
});

test("a blank line starts a new paragraph", () => {
  assert.equal(policyTextBlocks("First.\n\nSecond.\n\n", safe).length, 2);
});

test("the toolbar wraps the selection, or a placeholder when nothing is selected", () => {
  assert.deepEqual(wrapSelection("a b c", 2, 3, "**", "**", "word"), {
    value: "a **b** c",
    from: 4,
    to: 5,
  });
  assert.equal(wrapSelection("", 0, 0, "[", "](https://)", "link").value, "[link](https://)");
});

test("a prefix goes once on each selected line, never on an empty one", () => {
  assert.equal(prefixLines("a\n\nb", 0, 4, "- ").value, "- a\n\n- b");
  assert.equal(prefixLines("- a", 0, 3, "- ").value, "- a");
});
