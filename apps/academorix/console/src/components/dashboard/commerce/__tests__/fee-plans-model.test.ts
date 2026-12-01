import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { liftRowActions } from "#components/dashboard/crud/bulk-from-rows.ts";
import type { RowAction } from "#components/dashboard/crud/types.ts";
import { bulkToggleConfirm, plansSwitchingOff } from "../fee-plans-model.ts";

type Plan = { id: string; active: boolean };
const plans: Plan[] = [
  { id: "p1", active: true },
  { id: "p2", active: false },
  { id: "p3", active: true },
];
const words = (off: number) => ({ title: `Switch off ${off}?`, body: "", confirmLabel: "Switch" });

describe("fee plans bulk toggle (ACA-1221)", () => {
  it("counts the plans a toggle would switch off", () => {
    assert.equal(plansSwitchingOff(plans), 2);
    assert.equal(plansSwitchingOff([plans[1]!]), 0);
  });

  it("asks with the count only when it switches plans off", () => {
    assert.equal(bulkToggleConfirm(plans, words)?.title, "Switch off 2?");
    assert.equal(bulkToggleConfirm([plans[1]!], words), undefined);
  });

  it("lifted onto the bulk bar, it confirms switch-off and flips every selected plan", async () => {
    const flipped: string[] = [];
    const toggle: RowAction<Plan> = {
      id: "toggle",
      label: "Switch on or off",
      onAction: () => {},
      bulk: {
        confirm: (rows) => bulkToggleConfirm(rows, words),
        write: async (p) => {
          flipped.push(p.id);
        },
      },
    };
    const [a] = liftRowActions([toggle], plans, [], {
      run: async (rows, write) => {
        for (const r of rows) await write(r);
      },
      confirm: () => ({ title: "generic", body: "", confirmLabel: "" }),
      noneApply: "none",
    });
    assert.equal(a!.id, "toggle");
    assert.equal(a!.confirm!(plans)?.title, "Switch off 2?");
    assert.equal(a!.confirm!([plans[1]!]), undefined);
    await a!.onAction(plans);
    assert.deepEqual(flipped, ["p1", "p2", "p3"]);
  });
});
