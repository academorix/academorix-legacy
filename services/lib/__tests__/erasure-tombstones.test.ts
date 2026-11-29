import { newPublicId, fromPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";

import {
  parseTombstone,
  TOMBSTONE_KEEP_DAYS,
  tombstoneAction,
  tombstoneKey,
  type ErasureTombstone,
} from "../erasure-tombstones";

/*
 * Legal v2.2 T09: a database restored from a backup taken before an academy's erasure must not bring
 * its data back for good. The tombstone outlives the restore; the sweep erases the academy again.
 */

const DAY = 86_400_000;
const now = new Date("2027-03-01T12:00:00Z");
const tenantId = newPublicId("tenant");
const t: ErasureTombstone = {
  tenantId,
  closingAt: "2027-01-01T00:00:00.000Z",
  erasingSince: "2027-01-31T00:00:00.000Z",
  source: "owner",
};

describe("erasure tombstones", () => {
  it("live outside every academy's own prefix", () => {
    const key = tombstoneKey(tenantId);
    expect(key).toBe(`erasure-tombstones/${fromPublicId("tenant", tenantId)}.json`);
    expect(key.startsWith(`${fromPublicId("tenant", tenantId)}/`)).toBe(false);
  });

  it("read back only when they are tombstones of the academy their name says", () => {
    const key = tombstoneKey(tenantId);
    expect(parseTombstone(key, JSON.stringify(t))).toEqual(t);
    expect(parseTombstone(key, "not json")).toBeNull();
    expect(parseTombstone(key, JSON.stringify({ ...t, erasingSince: "never" }))).toBeNull();
    expect(
      parseTombstone(key, JSON.stringify({ ...t, tenantId: newPublicId("tenant") })),
    ).toBeNull();
    expect(parseTombstone("erasure-tombstones/readme.txt", JSON.stringify(t))).toBeNull();
    expect(parseTombstone(key, JSON.stringify({ ...t, closingAt: 5, source: 7 }))).toEqual({
      ...t,
      closingAt: null,
      source: "owner",
    });
  });

  it("an academy a restore brought back is erased again", () => {
    for (const status of ["active", "setup", "suspended", "closing"])
      expect(tombstoneAction(t, { status, erasedAt: null }, now)).toBe("replay");
  });

  it("is kept while erasing and until backups older than the erasure have rolled off", () => {
    expect(tombstoneAction(t, { status: "erasing", erasedAt: null }, now)).toBe("keep");
    const erasedAt = new Date("2027-02-01T00:00:00Z");
    expect(tombstoneAction(t, { status: "erased", erasedAt }, now)).toBe("keep");
    const later = new Date(erasedAt.getTime() + TOMBSTONE_KEEP_DAYS * DAY);
    expect(tombstoneAction(t, { status: "erased", erasedAt }, later)).toBe("remove");
    expect(TOMBSTONE_KEEP_DAYS).toBeGreaterThan(90);
  });

  it("an academy tenancy no longer holds is left alone", () => {
    expect(tombstoneAction(t, null, now)).toBe("keep");
  });
});
