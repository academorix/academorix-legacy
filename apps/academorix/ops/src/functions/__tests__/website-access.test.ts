import assert from "node:assert/strict";
import { test } from "node:test";

import { accessMailto } from "../website-access.function.ts";

test("the mail carries the subject and the body, encoded, to the administrator", () => {
  const href = accessMailto(
    "omar@academorix.example",
    "Website access",
    "Hello Omar,\n\nPlease & thanks",
  );
  const url = new URL(href);
  assert.equal(url.protocol, "mailto:");
  assert.equal(url.pathname, "omar@academorix.example");
  assert.equal(url.searchParams.get("subject"), "Website access");
  assert.equal(url.searchParams.get("body"), "Hello Omar,\n\nPlease & thanks");
});
