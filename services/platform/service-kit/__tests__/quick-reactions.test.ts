import { describe, expect, it } from "vitest";

import {
  QUICK_REACTIONS_FLAG,
  academyRootOf,
  checkedQuickReactions,
  quickReactionsOn,
  quickReactionsRow,
  quickReactionsWire,
  requireQuickReactionsOn,
} from "../quick-reactions";

/* Academy quick reactions (L3, ACA-1839): the shared server rule, without the Encore runtime. */

const store = (on: boolean) => async () => ({ on, source: "store" as const });

describe("the flag", () => {
  it("is comms.quickReactions and opens only on a store answer", async () => {
    expect(QUICK_REACTIONS_FLAG).toBe("comms.quickReactions");
    expect(await quickReactionsOn(store(true))).toBe(true);
    expect(await quickReactionsOn(store(false))).toBe(false);
    // The catalogue default served while the store is unreadable is not an answer.
    expect(await quickReactionsOn(async () => ({ on: true, source: "defaults" as const }))).toBe(
      false,
    );
    expect(
      await quickReactionsOn(async () => {
        throw new Error("config unreachable");
      }),
    ).toBe(false);
  });

  it("refuses with comms_quick_reactions_off while it is off", async () => {
    await expect(requireQuickReactionsOn(store(false))).rejects.toMatchObject({
      code: "failed_precondition",
    });
    await expect(requireQuickReactionsOn(store(true))).resolves.toBeUndefined();
  });
});

describe("the checked change", () => {
  it("keeps exactly three different reactions from the list, trimmed", () => {
    expect(checkedQuickReactions([" ⚽", "👏", "🏆 "])).toEqual(["⚽", "👏", "🏆"]);
  });

  it("refuses anything else as invalid_argument", () => {
    for (const bad of [
      [],
      ["⚽"],
      ["⚽", "👏", "🏆", "🔥"],
      ["⚽", "⚽", "🏆"],
      ["⚽", "👏", "🦄"],
      null,
    ])
      expect(() => checkedQuickReactions(bad), JSON.stringify(bad)).toThrow(
        expect.objectContaining({ code: "invalid_argument" }),
      );
  });
});

describe("the view, the row and the academy root", () => {
  it("builds the wire view from what is stored", () => {
    expect(quickReactionsWire("messaging", null, false)).toMatchObject({
      surface: "messaging",
      reactions: ["👍", "❤️", "😂"],
      count: 3,
      isDefault: true,
      canManage: false,
    });
    expect(quickReactionsWire("community", ["⚽", "👏", "🏆"], true)).toMatchObject({
      reactions: ["⚽", "👏", "🏆"],
      isDefault: false,
      canManage: true,
    });
  });

  it("stores a tenant row for the key", () => {
    expect(quickReactionsRow("community.quickReactions", "ten_1", ["⚽", "👏", "🏆"])).toEqual({
      layer: "tenant",
      tenantId: "ten_1",
      key: "community.quickReactions",
      value: ["⚽", "👏", "🏆"],
    });
  });

  it("checks an academy-wide setting at the academy root, never a branch", () => {
    expect(academyRootOf({ grantedPaths: ["academy.branch1.u10"] })).toBe("academy");
    expect(academyRootOf({ grantedPaths: [] })).toBe("academy");
  });
});
