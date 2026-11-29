import type {
  ExpenseId,
  PayAdjustmentId,
  PayAdjustmentKind,
  PayRunId,
  Id,
} from "@academorix/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type {
  ArchiveStaffFileEntryInput,
  ExpenseQuery,
  FinanceOverviewInput,
  LedgerExportInput,
  SaveBudgetInput,
  PayrollExportFormat,
  SavePayProfileInput,
  SaveRecurringExpenseInput,
  SaveVendorInput,
  SaveCategoryInput,
  SaveStaffAchievementInput,
  SaveStaffBenefitInput,
  SaveStaffDocumentInput,
  SaveStaffExperienceInput,
  SubmitExpenseInput,
} from "../money/finance";
import { newIdempotencyKey } from "../core/idempotency";
import { useApi } from "./api-context";
import { useFollowJobs } from "./notifications";

/*
 * Finance-ops hooks (expenses, payroll, P&L). Every key sits under "finance"; money
 * writes also refresh "commerce" (the wallet page's ledger summary reads the same ledger).
 */

export const financeKeys = {
  all: ["finance"] as const,
  setup: ["finance", "setup"] as const,
  expenses: (q?: ExpenseQuery) => ["finance", "expenses", q ?? {}] as const,
  recurring: ["finance", "recurring"] as const,
  profiles: ["finance", "profiles"] as const,
  preview: (month: string) => ["finance", "preview", month] as const,
  runs: ["finance", "runs"] as const,
  run: (id: string) => ["finance", "run", id] as const,
  overview: (q: FinanceOverviewInput) => ["finance", "overview", q] as const,
  budgets: (period?: string) => ["finance", "budgets", period ?? "all"] as const,
  staffFile: (staffId: string) => ["finance", "staff-file", staffId] as const,
};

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

export const useFinanceSetup = () => {
  const api = useApi();
  return useQuery({ queryKey: financeKeys.setup, queryFn: () => api.financeSetup() });
};

export const useExpenses = (q?: ExpenseQuery, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: financeKeys.expenses(q),
    queryFn: () => api.adminExpenses(q),
    enabled,
  });
};

export const useRecurringExpenses = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: financeKeys.recurring,
    queryFn: () => api.recurringExpenses(),
    enabled,
  });
};

export const usePayProfiles = (enabled = true) => {
  const api = useApi();
  return useQuery({ queryKey: financeKeys.profiles, queryFn: () => api.payProfiles(), enabled });
};

export const usePayrollPreview = (month: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: financeKeys.preview(month ?? ""),
    queryFn: () => api.payrollPreview({ month: month! }),
    enabled: !!month,
  });
};

export const usePayRuns = (enabled = true) => {
  const api = useApi();
  return useQuery({ queryKey: financeKeys.runs, queryFn: () => api.payRuns(), enabled });
};

export const usePayRun = (id: PayRunId | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: financeKeys.run(id ?? ""),
    queryFn: () => api.payRun(id!),
    enabled: !!id,
  });
};

export const useFinanceOverview = (q: FinanceOverviewInput, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: financeKeys.overview(q),
    queryFn: () => api.financeOverview(q),
    enabled,
  });
};

export const useBudgets = (period?: string, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: financeKeys.budgets(period),
    queryFn: () => api.budgets(period ? { period } : {}),
    enabled,
  });
};

/** Saving a budget refreshes the overview's budget-vs-actual (everything under "finance"). */
export const useSaveBudget = () => {
  const api = useApi();
  return useFinanceMutation((input: Omit<SaveBudgetInput, "idempotencyKey">) =>
    api.saveBudget(withKey(input)),
  );
};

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

export const useSubmitExpense = () => {
  const api = useApi();
  return useFinanceMutation((input: SubmitExpenseInput) => api.submitExpense(input));
};

export const useDecideExpenses = () => {
  const api = useApi();
  return useFinanceMutation(
    (input: { expenseIds: readonly ExpenseId[]; approve: boolean; note?: string }) =>
      api.decideExpenses({ ...input, idempotencyKey: newIdempotencyKey() }),
  );
};

export const usePayExpenses = () => {
  const api = useApi();
  return useFinanceMutation((input: { expenseIds: readonly ExpenseId[] }) =>
    api.payExpenses({ ...input, idempotencyKey: newIdempotencyKey() }),
  );
};

export const useSaveVendor = () => {
  const api = useApi();
  return useFinanceMutation((input: SaveVendorInput) => api.saveVendor(input));
};

export const useSaveExpenseCategory = () => {
  const api = useApi();
  return useFinanceMutation((input: SaveCategoryInput) => api.saveExpenseCategory(input));
};

export const useSaveRecurringExpense = () => {
  const api = useApi();
  return useFinanceMutation((input: SaveRecurringExpenseInput) => api.saveRecurringExpense(input));
};

export const useSavePayProfile = () => {
  const api = useApi();
  return useFinanceMutation((input: SavePayProfileInput) => api.savePayProfile(input));
};

export const usePreparePayRun = () => {
  const api = useApi();
  return useFinanceMutation((input: { month: string; idempotencyKey: string }) =>
    api.preparePayRun(input),
  );
};

export const useAddPayAdjustment = () => {
  const api = useApi();
  return useFinanceMutation(
    (input: {
      runId: PayRunId;
      staffId: Id<"staff">;
      kind: PayAdjustmentKind;
      label: string;
      amountMinor: number;
      idempotencyKey: string;
    }) => api.addPayAdjustment(input),
  );
};

export const useRemovePayAdjustment = () => {
  const api = useApi();
  return useFinanceMutation((input: { runId: PayRunId; adjustmentId: PayAdjustmentId }) =>
    api.removePayAdjustment({ ...input, idempotencyKey: newIdempotencyKey() }),
  );
};

export const useApprovePayRun = () => {
  const api = useApi();
  return useFinanceMutation((input: { runId: PayRunId }) =>
    api.approvePayRun({ ...input, idempotencyKey: newIdempotencyKey() }),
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

export const useMarkPayRunPaid = () => {
  const api = useApi();
  return useFinanceMutation((input: { runId: PayRunId }) =>
    api.markPayRunPaid({ ...input, idempotencyKey: newIdempotencyKey() }),
  );
};

// --- the staff file (Staff 360 / Coach 360) ------------------------------------------------

export const useStaffFile = (staffId: Id<"staff"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: financeKeys.staffFile(staffId ?? ""),
    queryFn: () => api.staffFile(staffId!),
    enabled: !!staffId,
  });
};

/** Writes take the input without a key; each call gets its own idempotency key. */
const withKey = <I,>(i: I) => ({ ...i, idempotencyKey: newIdempotencyKey() });

export const useSaveStaffDocument = () => {
  const api = useApi();
  return useFinanceMutation((input: Omit<SaveStaffDocumentInput, "idempotencyKey">) =>
    api.saveStaffDocument(withKey(input)),
  );
};

export const useSaveStaffExperience = () => {
  const api = useApi();
  return useFinanceMutation((input: Omit<SaveStaffExperienceInput, "idempotencyKey">) =>
    api.saveStaffExperience(withKey(input)),
  );
};

export const useSaveStaffBenefit = () => {
  const api = useApi();
  return useFinanceMutation((input: Omit<SaveStaffBenefitInput, "idempotencyKey">) =>
    api.saveStaffBenefit(withKey(input)),
  );
};

export const useSaveStaffAchievement = () => {
  const api = useApi();
  return useFinanceMutation((input: Omit<SaveStaffAchievementInput, "idempotencyKey">) =>
    api.saveStaffAchievement(withKey(input)),
  );
};

export const useArchiveStaffFileEntry = () => {
  const api = useApi();
  return useFinanceMutation((input: Omit<ArchiveStaffFileEntryInput, "idempotencyKey">) =>
    api.archiveStaffFileEntry(withKey(input)),
  );
};
