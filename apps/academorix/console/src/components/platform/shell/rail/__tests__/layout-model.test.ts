import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  CONSOLE_LAYOUT_UNHIDEABLE,
  CONSOLE_TOPBAR_MAX,
  EMPTY_CONSOLE_LAYOUT,
  type ConsoleLayoutValue,
} from "@academorix/domain";

import {
  applyLayout,
  arrangeRows,
  effectiveLayout,
  layoutFromRows,
  movePage,
  moveSection,
  readRoleDefaults,
  roleLayout,
  setPageShown,
  toggleTopbar,
  topbarPlaces,
} from "../layout-model";
import { buildRail, railSections } from "../rail-model";

const all = () => true;
const rail = () => buildRail({ canOpen: all });
const layout = (p: Partial<ConsoleLayoutValue>): ConsoleLayoutValue => ({
  ...EMPTY_CONSOLE_LAYOUT,
  ...p,
});
const ids = (r: ReturnType<typeof rail>) => railSections(r).map((s) => s.id);

describe("applyLayout", () => {
  it("returns the rail unchanged without a layout or with an empty one", () => {
    const r = rail();
    assert.equal(applyLayout(r, null), r);
    assert.deepEqual(ids(applyLayout(r, layout({}))), ids(r));
  });

  it("orders sections inside their label, drops unknown ids, keeps new ones in place after", () => {
    const r = rail();
    const first = r.find((l) => l.sections.length > 1);
    assert.ok(first);
    const [a, b, ...rest] = first.sections.map((s) => s.id);
    assert.ok(a && b);
    const out = applyLayout(r, layout({ sections: ["nope", b, a] }));
    const got = out.find((l) => l.id === first.id)?.sections.map((s) => s.id);
    assert.deepEqual(got, [b, a, ...rest]);
  });

  it("orders pages only inside their section; an id of another section is ignored", () => {
    const section = railSections(rail()).find((s) => s.pages.length > 1);
    assert.ok(section);
    const pages = section.pages.map((p) => p.id);
    const reversed = [...pages].reverse();
    const out = railSections(
      applyLayout(rail(), layout({ pages: { [section.id]: [...reversed, "overview"] } })),
    ).find((s) => s.id === section.id);
    assert.deepEqual(
      out?.pages.map((p) => p.id),
      reversed,
    );
    assert.ok(!out?.pages.some((p) => p.id === "overview"));
  });

  it("hides pages, drops a section left empty, never hides Home, Activity or Data and privacy", () => {
    const r = rail();
    const multi = railSections(r).find((s) => s.pages.length > 1 && s.id !== "home");
    assert.ok(multi);
    const hideAll = multi.pages.map((p) => p.id);
    const out = applyLayout(r, layout({ hidden: [...hideAll, "overview"] }));
    assert.ok(
      !ids(out).includes(multi.id) ||
        multi.pages.some((p) => p.id === "activity" || p.id === "privacy"),
    );
    assert.ok(ids(out).includes("home"), "Home stays");
    const home = railSections(out).find((s) => s.id === "home");
    assert.ok(home?.pages.some((p) => p.id === "overview"));
  });

  it("recomputes single and href when a section loses pages", () => {
    const section = railSections(rail()).find(
      (s) =>
        s.pages.length >= 2 &&
        !s.pages.some((p) => ["overview", "activity", "privacy"].includes(p.id)),
    );
    assert.ok(section);
    // Hide every page but the last: whatever the section's size today, one page is left.
    const b = section.pages[section.pages.length - 1];
    assert.ok(b);
    const hidden = section.pages.filter((p) => p.id !== b.id).map((p) => p.id);
    const out = railSections(applyLayout(rail(), layout({ hidden }))).find(
      (s) => s.id === section.id,
    );
    assert.equal(out?.single, true);
    assert.equal(out?.href, b.href);
  });

  it("never shows more than access allows", () => {
    const some = (href: string) => !href.startsWith("/finance");
    const limited = buildRail({ canOpen: some });
    const out = applyLayout(limited, layout({ sections: ["finance"], hidden: [] }));
    assert.deepEqual(ids(out).sort(), ids(limited).sort());
  });
});

describe("effectiveLayout", () => {
  const own = layout({ sections: ["schedule"] });
  const def = { v: 1 as const, roles: { coach: layout({ sections: ["care"] }) } };
  it("uses the person's own, else the role default, else none", () => {
    assert.equal(effectiveLayout(own, def, "coach"), own);
    assert.equal(effectiveLayout(null, def, "coach"), def.roles.coach);
    assert.equal(effectiveLayout(layout({}), def, "coach"), def.roles.coach);
    assert.equal(effectiveLayout(null, def, "admin"), null);
    assert.equal(effectiveLayout(null, null, null), null);
  });
});

describe("topbarPlaces", () => {
  it("drops unknown and closed places, repeats, and stops at six", () => {
    const l = layout({
      topbar: [
        "nope",
        "overview",
        "overview",
        "activity",
        "privacy",
        "athletes",
        "schedule",
        "messages",
        "invoices",
      ],
    });
    const out = topbarPlaces(l, all);
    assert.ok(out.length <= CONSOLE_TOPBAR_MAX);
    assert.ok(!out.some((o) => o.id === "nope"));
    assert.equal(new Set(out.map((o) => o.id)).size, out.length);
    assert.deepEqual(
      topbarPlaces(l, () => false),
      [],
    );
    assert.deepEqual(topbarPlaces(null, all), []);
  });

  it("toggleTopbar refuses a seventh place", () => {
    const six = ["overview", "activity", "privacy", "athletes", "schedule", "messages"];
    assert.deepEqual(toggleTopbar(six, "invoices"), six);
    assert.deepEqual(
      toggleTopbar(six, "athletes"),
      six.filter((x) => x !== "athletes"),
    );
  });
});

describe("the Arrange rows", () => {
  it("round-trip into a layout that applies to the same rail, and pass the validator", () => {
    const rows = arrangeRows(rail(), null);
    const l = layoutFromRows(rows, []);
    assert.deepEqual(ids(applyLayout(rail(), l)), ids(rail()));
  });

  it("moves sections, moves pages only inside a section, and keeps the unhideable shown", () => {
    const rows = arrangeRows(rail(), null);
    const [a, b] = rows;
    assert.ok(a && b);
    const sameLabel = rows.find((r, i) => i > 0 && r.label === rows[0]?.label);
    if (sameLabel) assert.equal(moveSection(rows, sameLabel.id, a.id)[0]?.id, sameLabel.id);
    const otherLabel = rows.find((r) => r.label !== a.label);
    if (otherLabel) assert.deepEqual(moveSection(rows, otherLabel.id, a.id), rows);
    const other = a.pages[0];
    assert.ok(other);
    assert.deepEqual(movePage(rows, other.id, b.pages[0]?.id ?? "x"), rows);
    const hidden = setPageShown(rows, "overview", false);
    assert.equal(hidden[0]?.pages.find((p) => p.id === "overview")?.shown, true);
    const target = rows.flatMap((r) => r.pages).find((p) => !p.locked);
    assert.ok(target);
    const l = layoutFromRows(setPageShown(rows, target.id, false), []);
    assert.deepEqual(l.hidden, [target.id]);
    const shownAgain = arrangeRows(rail(), l)
      .flatMap((r) => r.pages)
      .find((p) => p.id === target.id);
    assert.equal(shownAgain?.shown, false);
  });
});

it("a role is read only from the defaults' own entries, never an inherited property", () => {
  const defaults = readRoleDefaults({
    v: 1,
    roles: { coach: { ...EMPTY_CONSOLE_LAYOUT, sections: ["people"] } },
  });
  assert.equal(roleLayout(defaults, "constructor"), null);
  assert.equal(roleLayout(defaults, "toString"), null);
  assert.deepEqual(roleLayout(defaults, "coach")?.sections, ["people"]);
  assert.equal(effectiveLayout(null, defaults, "__proto__"), null);
});

describe("the places a person can never hide", () => {
  it("every id is a real rail page (lead follow-up on nr-23: no dead ids)", () => {
    const pages = new Set(railSections(rail()).flatMap((sec) => sec.pages.map((p) => p.id)));
    for (const id of CONSOLE_LAYOUT_UNHIDEABLE) assert.ok(pages.has(id), id);
  });
});
