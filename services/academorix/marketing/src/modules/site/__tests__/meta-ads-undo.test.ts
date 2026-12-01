import { describe, expect, it } from "vitest";

import { undoMetaMade, type MetaMade } from "../actions/meta-ads-undo";

/*
 * Undoing a half-made Boost advert (ACA-2630): newest first, every object asked for, a refused
 * delete never stops the rest. Pure: the Graph delete is a recording stub.
 */

const made = (...kinds: MetaMade["kind"][]): MetaMade[] =>
  kinds.map((kind, i) => ({ kind, id: String(120_000_000_001 + i) }));

describe("undoMetaMade", () => {
  it("deletes the ad, creative, ad set and campaign, newest first", async () => {
    const all = made("campaign", "adset", "adcreative", "ad");
    const deleted: string[] = [];
    const asked = await undoMetaMade(all, async (id) => {
      deleted.push(id);
    });
    const newestFirst = [...all].reverse().map((m) => m.id);
    expect(deleted).toEqual(newestFirst);
    expect(asked).toEqual(newestFirst);
  });

  it("deletes only what was made when a middle step failed (the ad never existed)", async () => {
    const some = made("campaign", "adset", "adcreative");
    const deleted: string[] = [];
    await undoMetaMade(some, async (id) => {
      deleted.push(id);
    });
    expect(deleted).toEqual([some[2]?.id, some[1]?.id, some[0]?.id]);
  });

  it("keeps going when Meta refuses one delete or the delete throws at once", async () => {
    const all = made("campaign", "adset", "adcreative", "ad");
    const deleted: string[] = [];
    await expect(
      undoMetaMade(all, (id) => {
        if (id === all[3]?.id) throw new Error("thrown before any promise");
        if (id === all[1]?.id) return Promise.reject(new Error("Meta refused"));
        deleted.push(id);
        return Promise.resolve();
      }),
    ).resolves.toEqual([all[3]?.id, all[2]?.id, all[1]?.id, all[0]?.id]);
    expect(deleted).toEqual([all[2]?.id, all[0]?.id]);
  });

  it("asks nothing when nothing was made", async () => {
    let calls = 0;
    expect(
      await undoMetaMade([], async () => {
        calls++;
      }),
    ).toEqual([]);
    expect(calls).toBe(0);
  });
});
