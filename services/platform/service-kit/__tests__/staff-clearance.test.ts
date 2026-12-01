import { describe, expect, it, vi } from "vitest";

import { blockedStaff, requireStaffCleared } from "../staff-clearance";

const answer = (blocked: Record<string, string>) =>
  vi.fn(async (req: { staffIds: string[] }) => ({
    staff: req.staffIds.map((staffId) => ({
      staffId,
      ok: !(staffId in blocked),
      blockedReason: blocked[staffId] ?? null,
    })),
  }));

describe("staff vetting gate", () => {
  it("asks nothing for an empty list", async () => {
    const ask = answer({});
    expect(await blockedStaff([], ask)).toEqual([]);
    expect(ask).not.toHaveBeenCalled();
  });

  it("dedupes and returns only the blocked staff", async () => {
    const ask = answer({ stf_b: "Bo can't be assigned: background check missing" });
    expect(await blockedStaff(["stf_a", "stf_b", "stf_a"], ask)).toEqual([
      { staffId: "stf_b", reason: "Bo can't be assigned: background check missing" },
    ]);
    expect(ask).toHaveBeenCalledWith({ staffIds: ["stf_a", "stf_b"] });
  });

  it("records the blocked attempt, then refuses with failed_precondition", async () => {
    const onBlocked = vi.fn(async () => {});
    await expect(
      requireStaffCleared(
        ["stf_b"],
        answer({ stf_b: "Bo can't be assigned: background check expired" }),
        onBlocked,
      ),
    ).rejects.toMatchObject({
      code: "failed_precondition",
      message: "Bo can't be assigned: background check expired",
    });
    expect(onBlocked).toHaveBeenCalledWith([
      { staffId: "stf_b", reason: "Bo can't be assigned: background check expired" },
    ]);
  });

  it("lets cleared staff through without an audit", async () => {
    const onBlocked = vi.fn(async () => {});
    await requireStaffCleared(["stf_a"], answer({}), onBlocked);
    expect(onBlocked).not.toHaveBeenCalled();
  });
});
