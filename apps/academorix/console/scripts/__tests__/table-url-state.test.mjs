#!/usr/bin/env node
/* Launch feedback #44 / #55: a table's search, filters, sort and page live in the URL. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  claimUrl,
  readUrlState,
  releaseUrl,
  writeUrlState,
} from "../../src/components/dashboard/crud/url-state.ts";

test("round-trips search, filters, sort and page, keeping other params", () => {
  const state = {
    search: "ahmed",
    filters: { status: "active", team: "all" },
    sort: { column: "name", direction: "descending" },
    page: 3,
  };
  const out = writeUrlState(new URLSearchParams("tab=list&q=old&f.gone=x"), state);
  assert.equal(out.get("tab"), "list");
  assert.equal(out.get("f.gone"), null);
  assert.equal(out.get("f.team"), null, "all is never written");
  assert.deepEqual(readUrlState(out, ["status", "team"]), {
    search: "ahmed",
    filters: { status: "active" },
    sort: { column: "name", direction: "descending" },
    page: 3,
  });
});

test("ignores unknown filters, a bad sort and a bad page", () => {
  const s = readUrlState(new URLSearchParams("f.other=1&sort=name.up&page=-2"), ["status"]);
  assert.deepEqual(s, { search: "", filters: {}, sort: undefined, page: 1 });
});

test("only the first table on a page owns the URL", () => {
  const a = Symbol("a");
  const b = Symbol("b");
  assert.ok(claimUrl(a));
  assert.ok(!claimUrl(b));
  releaseUrl(a);
  assert.ok(claimUrl(b));
  releaseUrl(b);
});
