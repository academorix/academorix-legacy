import { describe, expect, it } from "vitest";

import { holdBackupCodes, takeHeldBackupCodes } from "../backup-codes-hold.function";

describe("backup codes handed to the backup-codes screen (ACA-2764)", () => {
  it("are taken once, then gone", () => {
    holdBackupCodes(["k7m2q-x9p4t", "a2b3c-d4e5f"]);
    expect(takeHeldBackupCodes()).toEqual(["k7m2q-x9p4t", "a2b3c-d4e5f"]);
    expect(takeHeldBackupCodes()).toEqual([]);
  });

  it("a later issue replaces an earlier one; the caller's array is copied", () => {
    const first = ["aaaaa-bbbbb"];
    holdBackupCodes(first);
    holdBackupCodes(["ccccc-ddddd"]);
    first.push("zzzzz-zzzzz");
    expect(takeHeldBackupCodes()).toEqual(["ccccc-ddddd"]);
  });
});
