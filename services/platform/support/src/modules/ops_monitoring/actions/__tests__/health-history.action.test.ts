import { describe, expect, it, beforeAll } from "vitest";
import { support } from "~encore/clients";

import { supportWorld, type SupportWorld } from "../../../../contracts/testing/test-world";

/*
 * Backlog I3: the hourly health sample and its history. Operators only (academy members get
 * not_found, as for every operator read); one row per hour (a second sample replaces it); counts
 * and the platform state word only.
 */
describe("ops health history (I3)", () => {
  let W: SupportWorld;
  beforeAll(async () => {
    W = await supportWorld("suphh");
  });

  it("academy members get not_found", async () => {
    await expect(support.operatorHealthHistory({}, { authData: W.owner })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("a sample is kept once per hour and reads back for an operator, counts only", async () => {
    const first = await support.sampleHealth();
    const again = await support.sampleHealth();
    expect(again.sampledAt).toBe(first.sampledAt);
    const { samples } = await support.operatorHealthHistory({ days: 1 }, { authData: W.operator });
    const mine = samples.filter((s) => s.sampledAt === first.sampledAt);
    expect(mine).toHaveLength(1);
    expect(Object.keys(mine[0]!).sort()).toEqual(
      [
        "failedDeliveries",
        "failedJobs",
        "openTickets",
        "overdueQueued",
        "platform",
        "sampledAt",
      ].sort(),
    );
  });
});
