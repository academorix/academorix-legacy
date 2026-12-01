import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  assertUniqueNavIds,
  currentNavItem,
  NAV,
  NAV_ITEMS,
  NAV_SECTIONS,
  PAGE_TYPES,
  pageTypeOf,
  railPageOf,
  sectionItemIds,
  sectionOf,
} from "../nav";

/* Row 12.35, spec 051 §1–2: page-type classification and provider-neutral labels. */

describe("nav ids", () => {
  // The check runs at boot in development only; this runs it on every test run (ACA-1364: a group
  // "workforce" beside an item "workforce" crashed the dev console before the item was renamed).
  it("keeps groups and items in one id space with no duplicate", () => {
    assert.doesNotThrow(() => assertUniqueNavIds(NAV));
    assert.throws(
      () =>
        assertUniqueNavIds([
          {
            kind: "group",
            id: "dup",
            label: "Group",
            pictogram: "coach",
            items: [
              {
                id: "dup",
                label: "Item",
                href: "/dup",
                pictogram: "report",
                module: "M8",
                status: "live",
              },
            ],
          },
        ]),
      /duplicate nav id "dup"/,
    );
  });
});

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
    assert.equal(currentNavItem("/reports")?.id, "reports");
    assert.equal(currentNavItem("/reports", "?tab=saved")?.id, "reports-saved");
    assert.equal(currentNavItem("/reports", "?tab=overview")?.id, "reports");
    assert.equal(currentNavItem("/reports/onboarding", "?tab=saved")?.id, "onboarding-funnel");
  });
});

describe("the section layer", () => {
  it("puts every destination in exactly one section", () => {
    const seen = new Map<string, string>();
    for (const s of NAV_SECTIONS)
      for (const id of sectionItemIds(s)) {
        assert.ok(!seen.has(id), `"${id}" is in both "${seen.get(id)}" and "${s.id}"`);
        seen.set(id, s.id);
      }
    for (const item of NAV_ITEMS)
      assert.ok(seen.has(item.id), `"${item.id}" (${item.href}) has no section`);
    for (const id of seen.keys())
      assert.ok(
        NAV_ITEMS.some((i) => i.id === id),
        `section lists unknown item "${id}"`,
      );
  });

  it("keeps every address (sections only point at items; no href is defined here)", () => {
    assert.equal(NAV_ITEMS.find((i) => i.id === "invoices")?.href, "/finance/invoices");
    assert.equal(NAV_ITEMS.find((i) => i.id === "reports-saved")?.href, "/reports?tab=saved");
    assert.equal(currentNavItem("/finance/payments")?.id, "payments");
  });

  it("reads the section from the item, not from the address", () => {
    assert.equal(sectionOf("wallets")?.id, "money");
    assert.equal(railPageOf("wallets")?.id, "payments");
    assert.equal(sectionOf("reports-saved")?.id, "reports");
    assert.equal(sectionOf("marketing-reports")?.id, "marketing");
    assert.equal(sectionOf(currentNavItem("/people/athletes/new")?.id ?? "")?.id, "people");
  });

  it("holds the three labels in order and keeps Settings off them", () => {
    const rail = NAV_SECTIONS.filter((s) => s.rail !== null).map((s) => s.id);
    assert.deepEqual(rail.slice(0, 3), ["home", "schedule", "attendance"]);
    assert.equal(NAV_SECTIONS.find((s) => s.id === "settings")?.rail, null);
    assert.equal(NAV_SECTIONS.find((s) => s.id === "reports")?.rail, "business");
  });
});
