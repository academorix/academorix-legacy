import assert from "node:assert/strict";
import { test } from "node:test";

import { crumbs, locate, NAV_ITEMS, titleKey, visibleSections } from "./nav.ts";

const ids = (caps: string[]) => visibleSections(caps).flatMap((s) => s.items.map((i) => i.id));

test("an operator without capabilities does not see the gated items", () => {
  const seen = ids([]);
  assert.ok(seen.includes("tenants"));
  assert.ok(seen.includes("health"));
  for (const hidden of ["invites", "tickets", "operators", "trail"])
    assert.ok(!seen.includes(hidden), hidden);
});

test("each capability shows exactly its items", () => {
  const support = ids(["support"]);
  assert.ok(support.includes("invites") && support.includes("tickets"));
  assert.ok(!support.includes("operators") && !support.includes("trail"));
  const roster = ids(["roster"]);
  assert.ok(roster.includes("operators") && roster.includes("trail"));
  assert.ok(!roster.includes("invites"));
  assert.equal(ids(["support", "roster"]).length, NAV_ITEMS.length);
});

test("a section left with no item is dropped", () => {
  assert.ok(!visibleSections([]).some((s) => s.id === "admin"));
  assert.ok(visibleSections(["roster"]).some((s) => s.id === "admin"));
});

test("every shipped route is in the model, once", () => {
  const paths = NAV_ITEMS.map((i) => i.to);
  assert.equal(new Set(paths).size, paths.length);
  for (const p of [
    "/",
    "/tenants",
    "/subscriptions",
    "/prices",
    "/payments",
    "/leads",
    "/invites",
    "/flags",
    "/releases",
    "/announcements",
    "/tickets",
    "/support",
    "/health",
    "/jobs",
    "/verification",
    "/operators",
    "/trail",
    "/ai/spend",
    "/ai/feedback",
  ])
    assert.ok(paths.includes(p), p);
});

test("a path finds its item; detail pages sit below their list", () => {
  assert.equal(locate("/")?.item.id, "dashboard");
  assert.equal(locate("/tenants")?.item.id, "tenants");
  assert.equal(locate("/tenants/")?.detail, false);
  const detail = locate("/tenants/ten_1");
  assert.equal(detail?.item.id, "tenants");
  assert.equal(detail?.detail, true);
  assert.equal(locate("/tickets/abc")?.item.id, "tickets");
  assert.equal(locate("/nowhere"), null);
});

test("the dashboard is never matched by another path", () => {
  assert.notEqual(locate("/tenantsx")?.item.id, "tenants");
  assert.equal(locate("/health")?.item.id, "health");
});

test("breadcrumbs run section, list, detail", () => {
  assert.deepEqual(crumbs("/"), [{ labelKey: "ops.nav.dashboard" }]);
  assert.deepEqual(crumbs("/leads"), [
    { labelKey: "ops.section.academies" },
    { labelKey: "ops.nav.leads" },
  ]);
  assert.deepEqual(crumbs("/tenants/ten_1"), [
    { labelKey: "ops.section.academies" },
    { labelKey: "ops.nav.tenants", to: "/tenants" },
    { labelKey: "ops.nav.detail" },
  ]);
  assert.deepEqual(crumbs("/nowhere"), []);
  assert.equal(titleKey("/health"), "ops.nav.health");
  assert.equal(titleKey("/nowhere"), null);
});
