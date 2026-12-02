import assert from "node:assert/strict";
import { test } from "node:test";

import {
  aboutAccess,
  crumbs,
  isReadOnlyItem,
  locate,
  NAV_ITEMS,
  NAV_SECTIONS,
  titleKey,
  visibleSections,
} from "../nav.function.ts";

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
  // Operator recovery requests (ACA-2707): platform_config only.
  assert.ok(config.includes("recoveryRequests"));
  assert.ok(!ids(["roster"]).includes("recoveryRequests"));
  assert.ok(!ids([]).includes("recoveryRequests"));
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
    "/sales-path",
    "/invites",
    "/flags",
    "/settings",
    "/starter-policies",
    "/notification-copy",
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
    "/ai/video-runs",
    "/website",
    "/website/pages",
    "/website/promotions",
    "/website/approvals",
    "/website/prices",
    "/website/status",
    "/website/providers",
    "/website/structure",
    "/website/redirects",
    "/website/activity",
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

const websiteIds = [
  "websiteOverview",
  "websitePages",
  "websitePromotions",
  "websiteApprovals",
  "websitePrices",
  "websiteStatus",
  "websiteProviders",
  "websiteStructure",
  "websiteRedirects",
  "websiteActivity",
];

// The sites lane's three screens (Words, Templates, Policies) sit before Activity; they need the
// roster capability `website_content`, so an operator without it does not see them.
const sitesLaneIds = ["words", "templates", "policies"];

test("Website is one collapsible group after Revenue: ten pages read by every operator, and the sites lane's three", () => {
  const order = NAV_SECTIONS.map((s) => s.id);
  assert.equal(order.indexOf("website"), order.indexOf("revenue") + 1);
  const website = NAV_SECTIONS.find((s) => s.id === "website");
  assert.ok(website?.group);
  assert.deepEqual(
    website.items.map((i) => i.id),
    [...websiteIds.slice(0, -1), ...sitesLaneIds, "websiteActivity"],
  );
  // No capability: the group and every page are still there (reads are open to every operator).
  assert.deepEqual(
    ids([]).filter((i) => i.startsWith("website")),
    websiteIds,
  );
  assert.deepEqual(
    ids(["website"]).filter((i) => i.startsWith("website")),
    websiteIds,
  );
});

test("without the website capability Approvals is read only; nothing else is", () => {
  const items = NAV_SECTIONS.flatMap((s) => s.items);
  const approvals = items.find((i) => i.id === "websiteApprovals");
  assert.ok(approvals);
  assert.equal(approvals.badge, "approvals");
  assert.equal(isReadOnlyItem(approvals, []), true);
  assert.equal(isReadOnlyItem(approvals, ["support", "roster"]), true);
  assert.equal(isReadOnlyItem(approvals, ["website"]), false);
  for (const item of items.filter((i) => i.id !== "websiteApprovals"))
    assert.equal(isReadOnlyItem(item, []), false, item.id);
});

test("Website paths find their own item; the overview does not swallow the others", () => {
  assert.equal(locate("/website")?.item.id, "websiteOverview");
  assert.equal(locate("/website")?.detail, false);
  assert.equal(locate("/website/pages")?.item.id, "websitePages");
  assert.equal(locate("/website/pages/")?.detail, false);
  const page = locate("/website/pages/product/schedule");
  assert.equal(page?.item.id, "websitePages");
  assert.equal(page?.detail, true);
  assert.equal(locate("/website/promotions/new")?.item.id, "websitePromotions");
  assert.equal(locate("/website/promotions/pro_1")?.detail, true);
  assert.equal(locate("/website/nowhere")?.item.id, "websiteOverview");
  assert.deepEqual(crumbs("/website/approvals"), [
    { labelKey: "ops.section.website" },
    { labelKey: "ops.nav.websiteApprovals" },
  ]);
  assert.deepEqual(crumbs("/website/promotions/pro_1"), [
    { labelKey: "ops.section.website" },
    { labelKey: "ops.nav.websitePromotions", to: "/website/promotions" },
    { labelKey: "ops.nav.detail" },
  ]);
  assert.equal(titleKey("/website/status"), "ops.nav.websiteStatus");
});

test("About this page: every page outside Website names its text in the shared catalogue", () => {
  for (const section of NAV_SECTIONS)
    for (const item of section.items) {
      // Website keeps its words in its own bundles (an `about` per page, AGENTS.md rule 5), apart
      // from Words, Templates and Policy templates, which are shared-catalogue screens.
      const bundled = section.id === "website" && !item.cap;
      if (bundled) assert.equal(item.aboutKey, undefined, item.id);
      else assert.ok(item.aboutKey, item.id);
    }
});

test("About this page says who may open a page and who may change it", () => {
  const item = (id: string) => {
    const found = NAV_ITEMS.find((i) => i.id === id);
    assert.ok(found, id);
    return found;
  };
  assert.deepEqual(aboutAccess(item("tenants"), []), { kind: "all" });
  assert.deepEqual(aboutAccess(item("operators"), ["roster"]), { kind: "cap", cap: "roster" });
  assert.deepEqual(aboutAccess(item("websiteApprovals"), []), {
    kind: "readOnly",
    cap: "website",
  });
  assert.deepEqual(aboutAccess(item("websiteApprovals"), ["website"]), { kind: "all" });
});
