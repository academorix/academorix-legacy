import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { currentNavItem, NAV, NAV_ITEMS, PAGE_TYPES, pageTypeOf } from "./nav";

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

describe("currentNavItem", () => {
  it("matches a tab sub-item by its query, else the page itself", () => {
    assert.equal(currentNavItem("/reports")?.id, "reports-overview");
    assert.equal(currentNavItem("/reports", "?tab=saved")?.id, "reports-saved");
    assert.equal(currentNavItem("/reports", "?tab=overview")?.id, "reports-overview");
    assert.equal(currentNavItem("/reports/onboarding", "?tab=saved")?.id, "onboarding-funnel");
  });
});
