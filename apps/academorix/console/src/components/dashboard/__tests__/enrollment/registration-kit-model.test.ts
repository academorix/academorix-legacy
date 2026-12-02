/**
 * The Kit section's rules (ACA-2888): which requests are offered a hand-out, the branches and items
 * the shelf offers, the whole-number quantities typed, the hand-out they make, and how the lines
 * already handed out read after a decline or a withdrawal.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { RegistrationKitLine, ShopStockLevel } from "@academorix/api";

import {
  handOutDraft,
  itemKey,
  kitGoesBack,
  kitLineState,
  kitLinesNewestFirst,
  kitOffered,
  kitSummary,
  MAX_KIT_LINES,
  MAX_KIT_QUANTITY,
  parseQuantity,
  quantityProblem,
  shelfBranches,
  shelfItems,
} from "../../enrollment/registration-kit-model";

const level = (
  product: string,
  variant: string | null,
  scope: string,
  onHand: number,
  o: Partial<ShopStockLevel> = {},
): ShopStockLevel => ({
  productId: `prd_${product}`,
  productName: product,
  variant,
  scopeId: scope,
  scopeName: scope === "scp_a" ? "Dubai" : "Abu Dhabi",
  onHand,
  lowAt: null,
  low: false,
  version: 1,
  updatedAt: "2026-12-01T10:00:00Z",
  ...o,
});

const line = (o: Partial<RegistrationKitLine> = {}): RegistrationKitLine => ({
  movementId: "mov_1",
  registrationId: "rgn_1",
  athleteId: null,
  productId: "prd_shirt",
  productName: "Shirt",
  variant: "M",
  scopeId: "scp_a",
  quantity: 1,
  byUserId: "usr_1",
  issuedAt: "2026-12-01T10:00:00Z",
  reversalMovementId: null,
  reversedAt: null,
  ...o,
});

describe("which requests are offered kit", () => {
  it("offers open and accepted requests, not declined or withdrawn ones", () => {
    for (const s of ["submitted", "in_review", "waitlisted", "accepted"] as const)
      assert.equal(kitOffered(s), true, s);
    for (const s of ["declined", "withdrawn"] as const) assert.equal(kitOffered(s), false, s);
  });

  it("puts the kit of a declined or withdrawn request back", () => {
    assert.equal(kitGoesBack("declined"), true);
    assert.equal(kitGoesBack("withdrawn"), true);
    assert.equal(kitGoesBack("accepted"), false);
    assert.equal(kitGoesBack("submitted"), false);
  });
});

describe("the shelf", () => {
  const levels = [
    level("Shirt", "M", "scp_a", 4),
    level("Shirt", "S", "scp_a", 2),
    level("Shirt", "L", "scp_a", 0),
    level("Socks", null, "scp_a", 80, { low: false }),
    level("Shirt", "M", "scp_b", 1),
    level("Ball", null, "scp_c", 0, { scopeName: "Sharjah" }),
  ];

  it("lists the branches with something in stock, by name", () => {
    const branches = shelfBranches(levels);
    assert.deepEqual(
      branches.map((b) => [b.name, b.itemCount]),
      [
        ["Abu Dhabi", 1],
        ["Dubai", 3],
      ],
    );
  });

  it("leaves out a branch whose shelf is empty", () => {
    assert.equal(
      shelfBranches(levels).some((b) => b.scopeId === "scp_c"),
      false,
    );
    assert.deepEqual(shelfBranches([]), []);
  });

  it("lists one branch's items in stock by product then size, capped at the per-item limit", () => {
    const items = shelfItems(levels, "scp_a");
    assert.deepEqual(
      items.map((i) => [i.productName, i.variant, i.max]),
      [
        ["Shirt", "M", 4],
        ["Shirt", "S", 2],
        ["Socks", null, MAX_KIT_QUANTITY],
      ],
    );
    assert.deepEqual(shelfItems(levels, null), []);
  });

  it("keys an item by product and size", () => {
    assert.notEqual(
      itemKey({ productId: "p", variant: "M" }),
      itemKey({ productId: "p", variant: null }),
    );
    assert.equal(
      itemKey({ productId: "p", variant: null }),
      itemKey({ productId: "p", variant: null }),
    );
  });
});

describe("typed quantities", () => {
  const shirtM = shelfItems([level("Shirt", "M", "scp_a", 4)], "scp_a")[0];

  it("reads a whole number, blank as zero, anything else as not a number", () => {
    assert.equal(parseQuantity("3"), 3);
    assert.equal(parseQuantity(" 12 "), 12);
    assert.equal(parseQuantity(""), 0);
    assert.equal(parseQuantity(undefined), 0);
    for (const bad of ["1.5", "-1", "1e2", "two", "3 4"])
      assert.equal(parseQuantity(bad), null, bad);
    // Arabic-Indic (٣) and Persian (۱۲) digits count as the numbers they are.
    assert.equal(parseQuantity("٣"), 3);
    assert.equal(parseQuantity("۱۲"), 12);
  });

  it("refuses a fraction and more than the shelf holds", () => {
    assert.equal(quantityProblem(shirtM, "2"), null);
    assert.equal(quantityProblem(shirtM, "4"), null);
    assert.equal(quantityProblem(shirtM, ""), null);
    assert.equal(quantityProblem(shirtM, "2.5"), "notWhole");
    assert.equal(quantityProblem(shirtM, "5"), "tooMany");
  });

  it("caps an item at the per-item limit however full the shelf is", () => {
    const socks = shelfItems([level("Socks", null, "scp_a", 500)], "scp_a")[0];
    assert.equal(quantityProblem(socks, String(MAX_KIT_QUANTITY)), null);
    assert.equal(quantityProblem(socks, String(MAX_KIT_QUANTITY + 1)), "tooMany");
  });
});

describe("the hand-out typed quantities make", () => {
  const shelf = shelfItems(
    [
      level("Shirt", "M", "scp_a", 4),
      level("Shirt", "S", "scp_a", 2),
      level("Socks", null, "scp_a", 9),
    ],
    "scp_a",
  );
  const key = (productName: string, variant: string | null) =>
    shelf.find((i) => i.productName === productName && i.variant === variant)!.key;

  it("is not ready with nothing typed", () => {
    const d = handOutDraft(shelf, {});
    assert.equal(d.ready, false);
    assert.equal(d.total, 0);
    assert.deepEqual(d.items, []);
  });

  it("sends only the lines with a quantity, a size only where the item has one", () => {
    const d = handOutDraft(shelf, {
      [key("Shirt", "M")]: "2",
      [key("Shirt", "S")]: "",
      [key("Socks", null)]: "3",
    });
    assert.equal(d.ready, true);
    assert.equal(d.total, 5);
    assert.deepEqual(d.items, [
      { productId: "prd_Shirt", variant: "M", quantity: 2 },
      { productId: "prd_Socks", quantity: 3 },
    ]);
  });

  it("blocks the hand-out while a line is wrong and names which", () => {
    const d = handOutDraft(shelf, { [key("Shirt", "M")]: "9", [key("Socks", null)]: "1" });
    assert.equal(d.ready, false);
    assert.deepEqual(d.problems, { [key("Shirt", "M")]: "tooMany" });
    assert.equal(d.items.length, 1);
  });

  it("refuses more different items than one hand-out may carry", () => {
    const many = shelfItems(
      Array.from({ length: MAX_KIT_LINES + 1 }, (_, i) => level(`Item ${i}`, null, "scp_a", 5)),
      "scp_a",
    );
    const typed = Object.fromEntries(many.map((i) => [i.key, "1"]));
    const d = handOutDraft(many, typed);
    assert.equal(d.tooManyLines, true);
    assert.equal(d.ready, false);
    const ok = handOutDraft(many.slice(0, MAX_KIT_LINES), typed);
    assert.equal(ok.tooManyLines, false);
    assert.equal(ok.ready, true);
  });
});

describe("the kit a request holds", () => {
  it("reads a line as handed out until its reversal is written", () => {
    assert.equal(kitLineState(line()), "handedOut");
    assert.equal(kitLineState(line({ reversedAt: "2026-12-01T12:00:00Z" })), "putBack");
  });

  it("sums what is out and what went back", () => {
    const lines = [
      line({ quantity: 2 }),
      line({ movementId: "mov_2", quantity: 3, reversedAt: "2026-12-01T12:00:00Z" }),
    ];
    assert.deepEqual(kitSummary(lines, "accepted"), { handedOut: 2, putBack: 3, goingBack: 0 });
  });

  it("counts a closed request's unreversed lines as going back", () => {
    const lines = [line({ quantity: 2 }), line({ movementId: "mov_2", quantity: 1 })];
    assert.deepEqual(kitSummary(lines, "declined"), { handedOut: 3, putBack: 0, goingBack: 3 });
    assert.deepEqual(kitSummary(lines, "withdrawn"), { handedOut: 3, putBack: 0, goingBack: 3 });
    assert.deepEqual(kitSummary([], "declined"), { handedOut: 0, putBack: 0, goingBack: 0 });
  });

  it("lists the newest line first", () => {
    const older = line({ movementId: "mov_1", issuedAt: "2026-12-01T09:00:00Z" });
    const newer = line({ movementId: "mov_2", issuedAt: "2026-12-01T11:00:00Z" });
    assert.deepEqual(
      kitLinesNewestFirst([older, newer]).map((l) => l.movementId),
      ["mov_2", "mov_1"],
    );
  });
});
