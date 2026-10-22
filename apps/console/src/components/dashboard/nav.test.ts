import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { NAV, NAV_ITEMS, PAGE_TYPES, pageTypeOf } from "./nav";

/* Row 12.35, spec 051 §1–2: page-type classification and provider-neutral labels. */

describe("page-type classification", () => {
  it("classifies only real nav ids (no stale keys after a rename)", () => {
    const ids = new Set<string>(
      NAV.flatMap((e) => (e.kind === "group" ? [e.id, ...e.items.map((i) => i.id)] : [e.id])),
    );
    for (const id of Object.keys(PAGE_TYPES))
      assert.ok(ids.has(id), `PAGE_TYPES has unknown nav id "${id}"`);
  });

  it("defaults to crud and follows the spec's examples", () => {
    assert.equal(pageTypeOf("athletes"), "crud");
    assert.equal(pageTypeOf("calendar"), "workspace");
    assert.equal(pageTypeOf("studio"), "focused");
    assert.equal(pageTypeOf("settings"), "control-plane");
  });

  it("names Team load without a provider", () => {
    assert.equal(NAV_ITEMS.find((i) => i.id === "team-load")?.label, "Team load");
  });
});
