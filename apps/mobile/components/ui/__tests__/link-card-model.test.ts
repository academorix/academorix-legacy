import { describe, expect, it } from "vitest";

import {
  linkMetrics,
  linkPressKind,
  linkRole,
  linkRowDivider,
  linkSpokenLabel,
} from "../link-card-model";

describe("linkSpokenLabel", () => {
  it("is the title alone without a description", () => {
    expect(linkSpokenLabel("Wallet")).toBe("Wallet");
    expect(linkSpokenLabel("Wallet", "")).toBe("Wallet");
    expect(linkSpokenLabel("Wallet", null)).toBe("Wallet");
  });

  it("joins the title and the description with a comma by default", () => {
    expect(linkSpokenLabel("Wallet", "AED 40 credit")).toBe("Wallet, AED 40 credit");
  });

  it("joins with a full stop when asked", () => {
    expect(linkSpokenLabel("Wallet", "AED 40 credit", "period")).toBe("Wallet. AED 40 credit");
  });

  it("a screen's own label wins, even an empty one", () => {
    expect(linkSpokenLabel("Wallet", "AED 40 credit", "comma", "Open wallet")).toBe("Open wallet");
    expect(linkSpokenLabel("Wallet", "x", "comma", "")).toBe("");
  });
});

describe("linkRole", () => {
  it("an external link is a link, an internal one a button", () => {
    expect(linkRole(true)).toBe("link");
    expect(linkRole(false)).toBe("button");
  });
});

describe("linkPressKind", () => {
  it("a handler wins over href", () => {
    expect(linkPressKind({ hasHandler: true, hasHref: true })).toBe("handler");
    expect(linkPressKind({ hasHandler: true, hasHref: false })).toBe("handler");
  });

  it("href alone pushes", () => {
    expect(linkPressKind({ hasHandler: false, hasHref: true })).toBe("push");
  });

  it("neither does nothing", () => {
    expect(linkPressKind({ hasHandler: false, hasHref: false })).toBe("none");
  });
});

describe("linkMetrics", () => {
  it("the regular row is the commerce row: 40 pt tile, 18 pt chevron, one title line", () => {
    const m = linkMetrics("row", "regular");
    expect(m.tile).toContain("size-10");
    expect(m.chevronSize).toBe(18);
    expect(m.titleLines).toBe(1);
    expect(m.descriptionClass).toContain("text-xs");
  });

  it("the compact row is the safety row: 36 pt tile, 16 pt chevron, readable detail", () => {
    const m = linkMetrics("row", "compact");
    expect(m.tile).toContain("size-9");
    expect(m.chevronSize).toBe(16);
    expect(m.titleLines).toBeUndefined();
    expect(m.descriptionClass).toContain("text-sm");
  });

  it("only the regular card is the security card, with the capped font", () => {
    expect(linkMetrics("card", "regular").capFont).toBe(true);
    expect(linkMetrics("card", "regular").iconSize).toBe(20);
    expect(linkMetrics("card", "compact").capFont).toBe(false);
    expect(linkMetrics("card", "compact").tile).toContain("rounded-full");
  });

  it("every tile is at least 36 pt and never a bare colour", () => {
    for (const v of ["row", "card"] as const) {
      for (const s of ["regular", "compact"] as const) {
        expect(linkMetrics(v, s).tile).toMatch(/size-(9|10)/);
        expect(linkMetrics(v, s).tile).toContain("bg-surface-secondary");
      }
    }
  });
});

describe("linkRowDivider", () => {
  it("the first row of a card has no hairline on top", () => {
    expect(linkRowDivider(true)).toBe("");
    expect(linkRowDivider(false)).toBe("border-t border-border");
  });
});
