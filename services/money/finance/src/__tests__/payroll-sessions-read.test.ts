import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { finance, scheduling } from "~encore/clients";

import { coded } from "../../../../lib/errors";
import { idem } from "../../../../lib/testing";
import { makeWorld, type World } from "../../../commerce/src/__tests__/test-world";

/*
 * Payroll counts the sessions a coach delivered from scheduling's read of the whole pay period.
 * That read used to fall back to "no sessions" whenever it failed, so a pay run could be prepared
 * without any session pay. A period over scheduling's ceiling, or a schedule that can't be read,
 * now refuses with a message a person can act on, and nothing is saved.
 */

let W: World;
beforeAll(async () => {
  W = await makeWorld("payread");
});

afterEach(() => {
  vi.restoreAllMocks();
});

const runCount = async () => (await finance.payRuns({ authData: W.finance })).runs.length;

describe("payroll's read of the period's sessions", () => {
  it("over scheduling's ceiling: refused as too many sessions, never paid as none", async () => {
    vi.spyOn(scheduling, "sessionsBetween").mockRejectedValue(
      coded.resourceExhausted(
        "scheduling_too_many_sessions",
        "More than 5,000 sessions fall in this window. Ask for a shorter window or fewer teams.",
      ),
    );
    const before = await runCount();
    await expect(
      finance.payrollPreview({ month: "2026-06" }, { authData: W.finance }),
    ).rejects.toMatchObject({
      code: "resource_exhausted",
      message:
        "This month has more sessions than payroll can read at once (over 5,000). Contact support to run this month's pay.",
    });
    await expect(
      finance.preparePayRun({ idempotencyKey: idem(), month: "2026-06" }, { authData: W.owner }),
    ).rejects.toMatchObject({ code: "resource_exhausted" });
    expect(await runCount()).toBe(before);
  });

  it("a schedule that can't be read: try again, never paid as no sessions", async () => {
    vi.spyOn(scheduling, "sessionsBetween").mockRejectedValue(new Error("scheduling down"));
    const before = await runCount();
    await expect(
      finance.payrollPreview({ month: "2026-06" }, { authData: W.finance }),
    ).rejects.toMatchObject({
      code: "unavailable",
      message: "The schedule couldn't be read, so session pay can't be worked out. Try again.",
    });
    await expect(
      finance.preparePayRun({ idempotencyKey: idem(), month: "2026-06" }, { authData: W.owner }),
    ).rejects.toMatchObject({ code: "unavailable" });
    expect(await runCount()).toBe(before);
  });
});
