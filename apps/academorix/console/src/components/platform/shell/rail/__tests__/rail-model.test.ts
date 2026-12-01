import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { NAV_ITEMS } from "../../../../dashboard/nav";

import {
  buildRail,
  countText,
  layoutRail,
  mergeNewEntries,
  movePin,
  newMenuRows,
  onNowSessions,
  panelSection,
  RAIL_STYLES,
  railSections,
  readRailStyle,
  pageCount,
  pinnedRows,
  railPosition,
  readPinned,
  togglePin,
} from "../rail-model";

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
    const hideMoney = buildRail({
      canOpen: (h) => !h.startsWith("/finance") && !h.startsWith("/commerce"),
    });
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
    assert.deepEqual(payments?.itemIds, ["payments", "payouts", "exceptions"]);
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

describe("mergeNewEntries", () => {
  it("replaces a page's fixed entry with its declared create actions, in place", () => {
    const rows = newMenuRows(all);
    const merged = mergeNewEntries(rows, [
      { id: "register", creates: "athletes" },
      { id: "quick-add", creates: "athletes" },
    ]);
    assert.deepEqual(
      merged.slice(0, 2).map((e) => e.key),
      ["athletes:register", "athletes:quick-add"],
    );
    assert.equal(merged.length, rows.length + 1);
    assert.ok(merged.slice(2).every((e) => e.row));
  });

  it("keeps every fixed entry when nothing is declared, and appends an unknown page last", () => {
    const rows = newMenuRows(all);
    assert.deepEqual(
      mergeNewEntries(rows, []).map((e) => e.row?.href),
      rows.map((r) => r.href),
    );
    const last = mergeNewEntries(rows, [{ id: "new", creates: "nowhere" }]).at(-1);
    assert.equal(last?.actionId, "new");
  });
});

describe("the three styles from one model", () => {
  const pagesOf = (g: ReturnType<typeof layoutRail>) =>
    g.flatMap((x) => x.sections.map((s) => [s.id, s.pages.map((p) => p.id)]));

  it("lists the same sections and pages in every style", () => {
    const labels = buildRail({ canOpen: all });
    const grouped = pagesOf(layoutRail("grouped", labels));
    assert.ok(grouped.length > 5);
    for (const style of RAIL_STYLES) {
      assert.deepEqual(pagesOf(layoutRail(style, labels)), grouped, style);
    }
    assert.equal(layoutRail("grouped", labels).length, 3);
    assert.equal(layoutRail("two-level", labels)[0]?.label, null);
  });

  it("follows access in every style", () => {
    const labels = buildRail({
      canOpen: (h) => !h.startsWith("/finance") && !h.startsWith("/commerce"),
    });
    for (const style of RAIL_STYLES) {
      const ids = layoutRail(style, labels).flatMap((g) => g.sections.map((s) => s.id));
      assert.ok(!ids.includes("money"), style);
    }
  });

  it("reads the stored style and falls back to Grouped", () => {
    assert.equal(readRailStyle("two-level"), "two-level");
    assert.equal(readRailStyle("workspace"), "workspace");
    assert.equal(readRailStyle("nope"), "grouped");
    assert.equal(readRailStyle(undefined), "grouped");
  });

  it("picks the panel's section: chosen, then current, then first", () => {
    const sections = railSections(buildRail({ canOpen: all }));
    assert.equal(panelSection(sections, "teams", { sectionId: "money" })?.id, "teams");
    assert.equal(panelSection(sections, null, { sectionId: "money" })?.id, "money");
    assert.equal(panelSection(sections, "gone", null)?.id, sections[0]?.id);
    assert.equal(panelSection([], null, null), null);
  });
});

describe("workspace helpers", () => {
  it("moves a pin to the place of the one it is dropped on", () => {
    assert.deepEqual(movePin(["a", "b", "c"], "a", "c"), ["b", "c", "a"]);
    assert.deepEqual(movePin(["a", "b", "c"], "c", "a"), ["c", "a", "b"]);
    assert.deepEqual(movePin(["a", "b"], "a", "x"), ["a", "b"]);
  });

  it("counts sessions on now and finds the next start", () => {
    const now = Date.parse("2026-11-17T10:00:00Z");
    const ev = (a: string, b: string, status?: string) => ({
      startsAt: `2026-11-17T${a}:00Z`,
      endsAt: `2026-11-17T${b}:00Z`,
      ...(status ? { status } : {}),
    });
    assert.deepEqual(
      onNowSessions(
        [
          ev("09:30", "10:30"),
          ev("09:00", "11:00", "cancelled"),
          ev("12:00", "13:00"),
          ev("11:00", "12:00"),
        ],
        now,
      ),
      { live: 1, nextAt: "2026-11-17T11:00:00Z" },
    );
    assert.deepEqual(onNowSessions([], now), { live: 0, nextAt: null });
  });
});
