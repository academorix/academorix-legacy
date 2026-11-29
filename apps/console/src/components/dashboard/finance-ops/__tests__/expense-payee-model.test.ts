import assert from "node:assert/strict";
import test from "node:test";

import { ownStaffPayee } from "../expense-payee-model.ts";

const setup = (viewExpenses: boolean, ids: string[]) => ({
  can: { viewExpenses },
  staff: ids.map((id) => ({ id })),
});

test("a claim for yourself starts on your own staff record (ACA-828)", () => {
  assert.equal(ownStaffPayee(setup(false, ["stf_1"])), "staff:stf_1");
});

test("no preset for someone who can view expenses, or when it is not one record", () => {
  assert.equal(ownStaffPayee(setup(true, ["stf_1"])), null);
  assert.equal(ownStaffPayee(setup(false, [])), null);
  assert.equal(ownStaffPayee(setup(false, ["stf_1", "stf_2"])), null);
  assert.equal(ownStaffPayee(undefined), null);
});
