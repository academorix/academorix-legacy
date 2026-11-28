import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  ACADEMY_PAGES,
  closeTarget,
  indexTarget,
  pageOfItem,
  resolveAddress,
  rowHref,
  rowIdFromHash,
  searchPages,
  showsSectionTabs,
  visibleAcademyPages,
  youHref,
} from "./model";

const registryIds = [
  ...readFileSync(
    new URL("../../dashboard/settings/registry.ts", import.meta.url),
    "utf8",
  ).matchAll(/^\s{4}id: "([^"]+)",$/gm),
].map((m) => m[1]!);

describe("the window map (plan 6.3)", () => {
  it("reads all 37 registry items", () => {
    assert.equal(registryIds.length, 37);
  });

  it("places every registry item on exactly one Academy page", () => {
    for (const id of registryIds) {
      const homes = ACADEMY_PAGES.filter((p) => p.items.includes(id));
      assert.equal(homes.length, 1, `${id} is on ${homes.length} pages`);
    }
  });

  it("names no item the registry does not have", () => {
    for (const p of ACADEMY_PAGES)
      for (const id of p.items) assert.ok(registryIds.includes(id), `${id} is not a registry id`);
  });

  it("finds an item's page", () => {
    assert.equal(pageOfItem("users"), "roles");
    assert.equal(pageOfItem("security"), "roles");
    assert.equal(pageOfItem("integrations"), "apps");
    assert.equal(pageOfItem("nope"), null);
  });
});

describe("addresses (plan 6.4)", () => {
  const itemIdOf = (p: string) => (p.startsWith("/settings/general") ? "general" : undefined);

  it("opens an old settings address on its page", () => {
    assert.deepEqual(resolveAddress("/settings/general/numbering", itemIdOf), {
      window: "academy",
      page: "general",
      item: "general",
    });
  });

  it("opens /me addresses on Your settings", () => {
    assert.deepEqual(resolveAddress("/me", itemIdOf), { window: "you", page: "profile" });
    assert.deepEqual(resolveAddress("/me/security", itemIdOf), { window: "you", page: "security" });
    assert.deepEqual(resolveAddress("/me/notifications", itemIdOf), {
      window: "you",
      page: "notifications",
    });
  });

  it("opens the You addresses and falls back to Profile for an unknown one", () => {
    assert.deepEqual(resolveAddress(youHref("appearance"), itemIdOf), {
      window: "you",
      page: "appearance",
    });
    assert.deepEqual(resolveAddress("/settings/you/zzz", itemIdOf), {
      window: "you",
      page: "profile",
    });
  });

  it("treats /settings as the index and other paths as not settings", () => {
    assert.deepEqual(resolveAddress("/settings/", itemIdOf), { window: "index" });
    assert.equal(resolveAddress("/people/athletes", itemIdOf), null);
  });
});

describe("what the person may see", () => {
  it("drops pages with no visible item and keeps the order", () => {
    const ids = new Set(["users", "general", "appearance"]);
    const v = visibleAcademyPages(ids, () => true);
    assert.deepEqual(
      v.map((p) => p.page.id),
      ["general", "roles"],
    );
    assert.deepEqual(v[0]!.items, ["general", "appearance"]);
  });

  it("an empty set is an empty list: the person sees Your settings only", () => {
    assert.deepEqual(
      visibleAcademyPages(new Set(), () => true),
      [],
    );
  });

  it("keeps a link only when its page opens", () => {
    const v = visibleAcademyPages(new Set(["structure"]), (n) => n === "seasons");
    assert.deepEqual(
      v[0]!.links.map((l) => l.navId),
      ["seasons"],
    );
  });

  it("lands /settings on Account for an owner and General otherwise", () => {
    const all = new Set(["organization", "general"]);
    assert.equal(indexTarget(true, all, "organization"), "/settings/organization");
    assert.equal(indexTarget(false, new Set(["general"]), "general"), "/settings/general");
    assert.equal(indexTarget(false, new Set(["sports"]), "sports"), "/settings/sports");
    assert.equal(indexTarget(false, new Set(), null), null);
  });
});

describe("search", () => {
  const pages = [
    {
      id: "roles",
      label: "Roles and permissions",
      items: [
        { id: "users", texts: ["Staff & access", "passkey"] },
        { id: "security", texts: ["Security", "sso"] },
      ],
    },
    { id: "money", label: "Money", items: [{ id: "payments", texts: ["Payments", "stripe"] }] },
  ];

  it("shows everything for an empty query", () => {
    const r = searchPages("  ", pages);
    assert.equal(r.items.size, 3);
  });

  it("matches an item's keywords and keeps only its page", () => {
    const r = searchPages("stripe", pages);
    assert.deepEqual([...r.items], ["payments"]);
    assert.deepEqual([...r.pages], ["money"]);
  });

  it("keeps all items of a page whose name matches", () => {
    const r = searchPages("roles", pages);
    assert.deepEqual([...r.items], ["users", "security"]);
  });

  it("returns nothing for a miss", () => {
    assert.equal(searchPages("zzz", pages).items.size, 0);
  });
});

describe("the found row", () => {
  it("reads the row from the hash", () => {
    assert.equal(rowIdFromHash("#setting-members.week"), "setting-members.week");
    assert.equal(rowIdFromHash("#"), null);
    assert.equal(rowIdFromHash(""), null);
  });

  it("builds the address that carries the row", () => {
    assert.equal(
      rowHref("/settings/appearance", "setting-a b"),
      "/settings/appearance#setting-a%20b",
    );
    assert.equal(rowIdFromHash("#setting-a%20b"), "setting-a b");
  });
});

describe("closing", () => {
  it("returns to the last console page", () => {
    assert.equal(closeTarget("/people/athletes?q=a"), "/people/athletes?q=a");
  });
  it("never returns into the window itself", () => {
    assert.equal(closeTarget("/settings/general"), "/");
    assert.equal(closeTarget("/me/security"), "/");
    assert.equal(closeTarget(null), "/");
    assert.equal(closeTarget("//evil.example"), "/");
  });
});

describe("section tabs (ACA-2644)", () => {
  const branding = ACADEMY_PAGES.find((p) => p.id === "branding")?.items ?? [];

  it("leaves the window's tab row out where the section draws its own tabs", () => {
    assert.equal(showsSectionTabs(branding, "branding"), false);
  });

  it("keeps the row on the page's other sections and on every other page", () => {
    assert.equal(showsSectionTabs(branding, "email-branding"), true);
    assert.equal(showsSectionTabs(branding, null), true);
    const general = ACADEMY_PAGES.find((p) => p.id === "general")?.items ?? [];
    assert.equal(showsSectionTabs(general, "organization"), true);
  });

  it("never shows a row for a page of one section", () => {
    assert.equal(showsSectionTabs(["plan"], "plan"), false);
  });
});
