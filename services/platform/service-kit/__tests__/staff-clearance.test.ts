import { describe, expect, it, vi } from "vitest";
import { NO_ADULT_IN_CHARGE_MESSAGE } from "@academorix/domain";

import {
  blockedStaff,
  noAdultAudit,
  requireAdultInCharge,
  requireStaffCleared,
} from "../staff-clearance";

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

// ACA-1372 (CTO ruling 27 Nov, final 2 Dec): staff under 18 and volunteers are never the only
// adult in charge of a session; safety answers `canLead` per staff member.
describe("an adult in charge", () => {
  const leads = (canLead: Record<string, boolean | undefined>) =>
    vi.fn(async (req: { staffIds: string[] }) => ({
      staff: req.staffIds.map((staffId) => ({
        staffId,
        ok: true,
        blockedReason: null,
        ...(canLead[staffId] === undefined ? {} : { canLead: canLead[staffId] }),
      })),
    }));

  it("refuses a session whose staff are all under 18 or volunteers, after recording it", async () => {
    const onRefused = vi.fn(async () => {});
    await expect(
      requireAdultInCharge(
        ["stf_y", "stf_v", "stf_y"],
        leads({ stf_y: false, stf_v: false }),
        onRefused,
      ),
    ).rejects.toMatchObject({
      code: "failed_precondition",
      message: NO_ADULT_IN_CHARGE_MESSAGE,
    });
    expect(onRefused).toHaveBeenCalledWith(["stf_y", "stf_v"]);
  });

  it("lets a session through with one adult employee among them", async () => {
    const onRefused = vi.fn(async () => {});
    await requireAdultInCharge(["stf_y", "stf_a"], leads({ stf_y: false, stf_a: true }), onRefused);
    expect(onRefused).not.toHaveBeenCalled();
  });

  it("counts an answer without canLead as no (fails closed)", async () => {
    await expect(requireAdultInCharge(["stf_a"], leads({}), async () => {})).rejects.toMatchObject({
      code: "failed_precondition",
    });
  });

  it("asks nothing for an empty list (a session needs a coach first)", async () => {
    const ask = leads({});
    await requireAdultInCharge([], ask, async () => {});
    expect(ask).not.toHaveBeenCalled();
  });

  it("audits the rule with ids and counts only", () => {
    expect(noAdultAudit("acad.u10", "session", ["stf_y", "stf_v"])).toEqual({
      action: "staff.assignment_blocked",
      scopePath: "acad.u10",
      target: { type: "staff", id: "stf_y" },
      changes: [
        { field: "assignment", after: "session", class: "public" },
        { field: "blockedStaff", after: 2, class: "public" },
        { field: "rule", after: "adult_in_charge", class: "public" },
      ],
      reason: NO_ADULT_IN_CHARGE_MESSAGE,
    });
  });
});
