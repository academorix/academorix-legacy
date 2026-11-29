import type { PayAdjustmentId, PayRunId } from "@academorix/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import type {
  ExpenseQuery,
  FinanceOverviewInput,
  LedgerExportInput,
  PayrollExportFormat,
} from "../finance";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";
import { useFollowJobs } from "./notifications";

import { useBudgetsFor, usePayrollPreviewFor } from "../generated/hooks/finance";
import { endpointKeys } from "../generated/query-keys";

/*
 * Finance-ops hooks (expenses, payroll, P&L). Every key sits under "finance"; money
 * writes also refresh "commerce" (the wallet page's ledger summary reads the same ledger).
 *
 * Generated (ACA-183): 10 reads and 17 writes come from `generated/hooks/finance.ts`
 * (`pnpm gen:hooks`; resource "finance" in services/endpoints.json, the "finance" domain of
 * hooks.config.json). Each read is keyed ["finance", <name>, params]; every write refreshes
 * "finance" and "commerce". This file keeps the names and arguments screens import.
 *
 * Stays here, with its reason:
 *   - `useRemovePayAdjustment`: a second client method on the registry's one adjust endpoint
 *     (`finance.adjustPayRun` is the add; the registry holds an endpoint once).
 *   - `useExportPayRun`, `useExportLedgerJournal`: an export queued on a press; the run export
 *     also follows its job in the notification centre and refreshes the run when it finishes.
 */

export const financeKeys = {
  all: ["finance"] as const,
  setup: endpointKeys.finance.financeSetup(),
  expenses: (q?: ExpenseQuery) => endpointKeys.finance.expenses(q ?? {}),
  recurring: endpointKeys.finance.recurringExpenses(),
  profiles: endpointKeys.finance.payProfiles(),
  preview: (month: string) => endpointKeys.finance.payrollPreviewFor({ month }),
  runs: endpointKeys.finance.payRuns(),
  run: (id: string) => endpointKeys.finance.payRun(id),
  overview: (q: FinanceOverviewInput) => endpointKeys.finance.financeOverview(q),
  budgets: (period?: string) => endpointKeys.finance.budgetsFor(period ? { period } : {}),
  staffFile: (staffId: string) => endpointKeys.finance.staffFile(staffId),
};

export {
  useExpenses,
  useFinanceOverview,
  useFinanceSetup,
  usePayProfiles,
  usePayRun,
  usePayRuns,
  useRecurringExpenses,
  useStaffFile,
  useSaveBudgetMutation as useSaveBudget,
  useSubmitExpenseMutation as useSubmitExpense,
  useDecideExpensesMutation as useDecideExpenses,
  usePayExpensesMutation as usePayExpenses,
  useSaveVendorMutation as useSaveVendor,
  useSaveExpenseCategoryMutation as useSaveExpenseCategory,
  useSaveRecurringExpenseMutation as useSaveRecurringExpense,
  useSavePayProfileMutation as useSavePayProfile,
  usePreparePayRunMutation as usePreparePayRun,
  useAddPayAdjustmentMutation as useAddPayAdjustment,
  useApprovePayRunMutation as useApprovePayRun,
  useMarkPayRunPaidMutation as useMarkPayRunPaid,
  useSaveStaffDocumentMutation as useSaveStaffDocument,
  useSaveStaffExperienceMutation as useSaveStaffExperience,
  useSaveStaffBenefitMutation as useSaveStaffBenefit,
  useSaveStaffAchievementMutation as useSaveStaffAchievement,
  useArchiveStaffFileEntryMutation as useArchiveStaffFileEntry,
} from "../generated/hooks/finance";

/** The payroll preview of a month; idle until a month is picked. */
export const usePayrollPreview = (month: string | null) =>
  usePayrollPreviewFor(month ? { month } : null);

export const useBudgets = (period?: string, enabled = true) =>
  useBudgetsFor(period ? { period } : undefined, enabled);

function useFinanceMutation<I, O>(fn: (input: I) => Promise<O>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: financeKeys.all });
      void qc.invalidateQueries({ queryKey: ["commerce"] });
    },
  });
}

/**
 * Queues the ledger journal export (row 20.14; audited server-side) — a mutation so it runs on
 * press, not on mount. Answers the job; the notification centre shows it, then offers the file.
 */
export const useExportLedgerJournal = () => {
  const api = useApi();
  const follow = useFollowJobs();
  return useMutation({
    mutationFn: (input: LedgerExportInput) => api.exportLedgerJournal(input),
    onSuccess: () => follow(),
  });
};

export const useRemovePayAdjustment = () => {
  const api = useApi();
  return useFinanceMutation((input: { runId: PayRunId; adjustmentId: PayAdjustmentId }) =>
    api.removePayAdjustment({ ...input, idempotencyKey: newIdempotencyKey() }),
  );
};

/**
 * Queues the bank CSV / WPS SIF (row 20.14): answers the job at once; the worker moves the run
 * to exported and the notification centre offers the file (the member's alone, kept one day).
 * The run's reads refresh again when the job finishes.
 */
export const useExportPayRun = () => {
  const api = useApi();
  const follow = useFollowJobs();
  return useFinanceMutation(async (input: { runId: PayRunId; format: PayrollExportFormat }) => {
    const queued = await api.exportPayRun({ ...input, idempotencyKey: newIdempotencyKey() });
    void follow();
    return queued;
  });
};
