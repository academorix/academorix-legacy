import assert from "node:assert/strict";
import { test } from "node:test";

import { crumbs, locate, NAV_ITEMS, titleKey, visibleSections } from "./nav.ts";

const ids = (caps: string[]) => visibleSections(caps).flatMap((s) => s.items.map((i) => i.id));

test("an operator without capabilities does not see the gated items", () => {
  const seen = ids([]);
  assert.ok(seen.includes("tenants"));
  assert.ok(seen.includes("health"));
  // Change history is for every operator (its trail source alone needs `roster`).
  assert.ok(seen.includes("history"));
  assert.ok(seen.includes("flags"));
  for (const hidden of ["invites", "tickets", "operators", "announcements"])
    assert.ok(!seen.includes(hidden), hidden);
});

test("each capability shows exactly its items", () => {
  const support = ids(["support"]);
  assert.ok(support.includes("invites") && support.includes("tickets"));
  // `support` no longer carries the platform status: that is `platform_config`.
  assert.ok(!support.includes("operators") && !support.includes("announcements"));
  const roster = ids(["roster"]);
  assert.ok(roster.includes("operators"));
  assert.ok(!roster.includes("invites") && !roster.includes("announcements"));
  const config = ids(["platform_config"]);
  assert.ok(config.includes("announcements"));
  assert.ok(!config.includes("operators") && !config.includes("tickets"));
  // `billing` gates actions on an academy's page, not a navigation item.
  assert.deepEqual(ids(["billing"]), ids([]));
  // The website content capability shows Words, Templates and Policy templates, and nothing else.
  const website = ids(["website_content"]);
  assert.ok(
    website.includes("words") && website.includes("templates") && website.includes("policies"),
  );
  assert.ok(!website.includes("operators") && !website.includes("invites"));
  assert.ok(!ids(["support", "roster", "platform_config"]).includes("words"));
  assert.equal(
    ids(["support", "roster", "platform_config", "website_content"]).length,
    NAV_ITEMS.length,
  );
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
    "/history",
    "/website/words",
    "/website/templates",
    "/website/policies",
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

test("the website pages are named in full in the breadcrumb and the tab", () => {
  assert.deepEqual(crumbs("/website/words"), [
    { labelKey: "ops.section.website" },
    { labelKey: "ops.words.title" },
  ]);
  assert.equal(titleKey("/website/templates"), "ops.templates.title");
  assert.equal(locate("/website/words")?.section.id, "website");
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
