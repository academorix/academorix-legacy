import { describe, expect, it } from "vitest";

import { limitedShare, SHARE_MISS_LIMIT } from "../actions/api-shares.action";
import type { ShareSnapshotWire } from "../functions/wire.function";

/*
 * `GET /public/shares/:token` counts only misses per address: a guesser is refused, valid links
 * fetched through the landing Worker's shared egress are not counted.
 */

// Distinct per test: a random pick could hand the second test the address the first one spent.
let next = Math.floor(Math.random() * 250);
const ip = () => `203.0.113.${next++ % 250}`;
const SNAPSHOT = { kind: "test" } as unknown as ShareSnapshotWire;
const miss = async () => null;
const found = async () => SNAPSHOT;

describe("limitedShare", () => {
  it("refuses an address with resource_exhausted once its misses are spent", async () => {
    const addr = ip();
    const now = Date.now();
    for (let i = 0; i < SHARE_MISS_LIMIT.max; i++)
      expect(await limitedShare(`t${i}`, addr, miss, now)).toBeNull();
    await expect(limitedShare("valid", addr, found, now)).rejects.toMatchObject({
      code: "resource_exhausted",
    });
    // the next window starts fresh
    expect(await limitedShare("valid", addr, found, now + SHARE_MISS_LIMIT.windowMs)).toBe(
      SNAPSHOT,
    );
  });

  it("valid links never count against the address", async () => {
    const addr = ip();
    const now = Date.now();
    for (let i = 0; i < SHARE_MISS_LIMIT.max * 2; i++)
      expect(await limitedShare("valid", addr, found, now)).toBe(SNAPSHOT);
  });

  it("an address-less test call is not limited", async () => {
    const now = Date.now();
    for (let i = 0; i <= SHARE_MISS_LIMIT.max; i++)
      expect(await limitedShare(`t${i}`, "unknown", miss, now)).toBeNull();
  });
});
