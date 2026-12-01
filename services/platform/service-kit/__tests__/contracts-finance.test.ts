import type {
  BudgetView,
  CommerceBulkResult,
  ExpenseView,
  FinanceSetup,
  PayProfileView,
  PayRunSummary,
  PayRunView,
  PayslipView,
  RecurringExpenseView,
  StaffAchievementView,
  StaffBenefitView,
  StaffDocumentView,
  StaffExperienceView,
  StaffFile,
  VendorView,
} from "@academorix/api";
import type { ExpenseCategory } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import type { BudgetWire } from "../../../academorix/money/finance/src/modules/expense_planning/actions/budgets.action";
import type * as F from "../../../academorix/money/finance/src/modules/finance/functions/wire.function";

/*
 * Contract drift check for finance (type level, like contracts.test.ts): every `FinanceApi`
 * result must fit the wire type the endpoint returns, field for field.
 */

type Writable<T> = T extends string | number | boolean | null | undefined
  ? T
  : T extends (...args: never[]) => unknown
    ? T
    : T extends readonly (infer U)[]
      ? Writable<U>[]
      : T extends object
        ? { -readonly [K in keyof T]: Writable<T[K]> }
        : T;

type Fits<Contract, Wire> = [Writable<Contract>] extends [Wire] ? true : false;
const fits = <T extends true>(v: T) => v;

describe("finance wire types cover the client contract", () => {
  it("compiles", () => {
    expect([
      fits<Fits<FinanceSetup, F.FinanceSetupWire>>(true),
      fits<Fits<ExpenseView, F.ExpenseViewWire>>(true),
      fits<Fits<VendorView, F.VendorViewWire>>(true),
      fits<Fits<ExpenseCategory, F.ExpenseCategoryWire>>(true),
      fits<Fits<RecurringExpenseView, F.RecurringExpenseViewWire>>(true),
      fits<Fits<PayProfileView, F.PayProfileViewWire>>(true),
      fits<Fits<PayslipView, F.PayslipViewWire>>(true),
      fits<Fits<PayRunSummary, F.PayRunSummaryWire>>(true),
      fits<Fits<PayRunView, F.PayRunViewWire>>(true),
      fits<Fits<CommerceBulkResult, F.BulkResultWire>>(true),
      fits<Fits<StaffFile, F.StaffFileWire>>(true),
      fits<Fits<StaffDocumentView, F.StaffDocumentWire>>(true),
      fits<Fits<StaffExperienceView, F.StaffExperienceWire>>(true),
      fits<Fits<StaffBenefitView, F.StaffBenefitWire>>(true),
      fits<Fits<StaffAchievementView, F.StaffAchievementWire>>(true),
      fits<Fits<BudgetView, BudgetWire>>(true),
      // PayrollExportFile left the client when the pay run export became a queued job (#811).
    ]).toHaveLength(16);
  });
});
