import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { NAV_ITEMS } from "../../../dashboard/nav";

import {
  buildRail,
  countText,
  newMenuRows,
  pageCount,
  pinnedRows,
  railPosition,
  readPinned,
  togglePin,
} from "./rail-model";

const all = () => true;

describe("buildRail", () => {
  it("holds the three labels in order, Settings off the rail, Analytics hidden while it has no page", () => {
    const rail = buildRail({ canOpen: all });
    assert.deepEqual(
      rail.map((l) => l.id),
      ["today", "people-teams", "business"],
    );
    const ids = rail.flatMap((l) => l.sections.map((s) => s.id));
    assert.deepEqual(ids.slice(0, 3), ["home", "schedule", "attendance"]);
    assert.ok(!ids.includes("settings"));
    assert.ok(!ids.includes("analytics"));
    assert.ok(ids.includes("reports"));
  });

  it("hides a page that cannot be opened, then its section, then its label", () => {
    const hideMoney = buildRail({ canOpen: (h) => !h.startsWith("/finance") });
    const money = hideMoney.flatMap((l) => l.sections).find((s) => s.id === "money");
    assert.equal(money, undefined);
    const none = buildRail({ canOpen: () => false });
    assert.equal(none.length, 0);
    const onlyInvoices = buildRail({ canOpen: (h) => h === "/finance/invoices" });
    assert.deepEqual(
      onlyInvoices.flatMap((l) => l.sections.map((s) => [s.id, s.single])),
      [["money", true]],
    );
  });

  it("keeps a page's tabs the person may open", () => {
    const rail = buildRail({ canOpen: (h) => h !== "/commerce/wallets" });
    const payments = rail
      .flatMap((l) => l.sections)
      .flatMap((s) => s.pages)
      .find((p) => p.id === "payments");
    assert.deepEqual(payments?.itemIds, ["payments", "exceptions"]);
  });

  it("puts a count on the page and the sum on its section", () => {
    const rail = buildRail({
      canOpen: all,
      counts: { registrations: 7, invoices: 0, messages: 3 },
    });
    const sections = rail.flatMap((l) => l.sections);
    assert.deepEqual(sections.find((s) => s.id === "enrollment")?.count, {
      value: 7,
      word: "waiting",
      look: "for-you",
    });
    assert.equal(sections.find((s) => s.id === "money")?.count, null);
    assert.equal(sections.find((s) => s.id === "messages")?.count?.word, "unread");
  });
});

describe("counts", () => {
  it("draws nothing for zero or no data and caps at 99+", () => {
    assert.equal(pageCount("invoices", {}), null);
    assert.equal(pageCount("invoices", { invoices: 0 }), null);
    assert.equal(pageCount("invoices", { invoices: 4 })?.look, "overdue");
    assert.equal(pageCount("athletes", { invoices: 4 }), null);
    assert.equal(countText(120), "99+");
    assert.equal(countText(7), "7");
  });
});

describe("railPosition", () => {
  it("finds the section and rail page of a tab and of a deep address", () => {
    assert.deepEqual(railPosition("/commerce/wallets"), {
      itemId: "wallets",
      pageId: "payments",
      sectionId: "money",
    });
    assert.equal(railPosition("/reports", "?tab=saved")?.itemId, "reports-saved");
    assert.equal(railPosition("/reports", "?tab=saved")?.pageId, "reports");
    assert.equal(railPosition("/nowhere"), null);
  });
});

describe("pinned pages", () => {
  it("drops unknown, repeated and forbidden ids and keeps the order", () => {
    const rows = pinnedRows(
      ["teams", "gone", "teams", "invoices"],
      (h) => h !== "/finance/invoices",
    );
    assert.deepEqual(
      rows.map((r) => r.id),
      ["teams"],
    );
  });

  it("reads only the { v: 1, ids } shape", () => {
    assert.deepEqual(readPinned({ v: 1, ids: ["teams", "nope"] }), ["teams"]);
    assert.deepEqual(readPinned({ v: 2, ids: ["teams"] }), []);
    assert.deepEqual(readPinned(null), []);
  });

  it("toggles, appends and stops at twelve", () => {
    assert.deepEqual(togglePin(["teams"], "invoices"), ["teams", "invoices"]);
    assert.deepEqual(togglePin(["teams", "invoices"], "teams"), ["invoices"]);
    const twelve = NAV_ITEMS.slice(0, 12).map((i) => i.id);
    const extra = NAV_ITEMS[12]!.id;
    assert.deepEqual(togglePin(twelve, extra), twelve);
  });
});

describe("newMenuRows", () => {
  it("lists each create action in nav order and respects access", () => {
    const rows = newMenuRows(all);
    assert.ok(rows.length >= 5);
    assert.equal(rows[0]?.href, "/people/athletes/new");
    assert.ok(
      newMenuRows((h) => !h.startsWith("/people")).every((r) => !r.href.startsWith("/people")),
    );
  });
});
