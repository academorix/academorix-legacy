import assert from "node:assert/strict";
import { test } from "node:test";

import { safeHref } from "../links.function.ts";

test("an https address and a local address pass", () => {
  assert.equal(safeHref("https://academorix.com/en"), "https://academorix.com/en");
  assert.equal(safeHref("http://localhost:4081/en"), "http://localhost:4081/en");
  assert.equal(safeHref("http://localhost/en"), "http://localhost/en");
});

test("a relative path, other schemes, other http hosts and nothing are refused", () => {
  for (const bad of [
    "/website/pages",
    "//evil.test/x",
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    "data:text/html,<p>x</p>",
    "blob:https://x.test/1",
    "file:///etc/passwd",
    "http://example.test/",
    "http://localhost.evil.test/",
    "",
    null,
    undefined,
  ]) {
    assert.equal(safeHref(bad), null, String(bad));
  }
});
