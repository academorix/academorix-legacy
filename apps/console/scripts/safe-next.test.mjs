#!/usr/bin/env node
/* CON-028: `?next=` keeps a same-app path's query string and still refuses every other origin. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { safeNext } from "../src/lib/safe-next.ts";

test("same-app paths keep their query string", () => {
  assert.equal(safeNext("/athletes?tab=guardians"), "/athletes?tab=guardians");
  assert.equal(safeNext("/?welcome=1"), "/?welcome=1");
  assert.equal(safeNext("/people/athletes"), "/people/athletes");
  assert.equal(safeNext("/invite/accept?token=abc.def"), "/invite/accept?token=abc.def");
});

test("other origins and the sign-in page itself go home", () => {
  for (const evil of [
    "https://evil.example.com/x",
    "//evil.example.com",
    "/\\evil.example.com",
    "javascript:alert(1)",
    "%2F%2Fevil.example.com",
    "/sign-in",
    "/sign-in?next=/x",
    "/athletes?x=<script>",
    "/athletes#frag",
    null,
    "",
  ])
    assert.equal(safeNext(evil), "/", String(evil));
});
