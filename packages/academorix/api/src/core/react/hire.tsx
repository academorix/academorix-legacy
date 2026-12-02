/*
 * Venue income (V24): hire terms, the extras catalogue, quotes and events and parties packages (ACA-1498) (`../hire`,
 * services/academy/facilities).
 *
 * Generated: the hooks come from `generated/hooks/hire.ts` (`pnpm academorix gen hooks`, registry rows `facilities.*Hire*`); this
 * file keeps the names screens import. A write refreshes its own resource (hireTerms, hireExtras or hireQuotes), the
 * facilities lists (a space goes for hire or off it) and the audit log. Quotes hold the hirer's name, email and phone:
 * their reads are `specialCategory` (never cached, gcTime 0). Every write takes the `version` the person saw; `aborted`
 * means someone changed it first: reload and try again.
 */

export {
  useApprovePackageQuoteMutation as useApprovePackageQuote,
  useCreateHireExtraMutation as useCreateHireExtra,
  useCreateHirePackageMutation as useCreateHirePackage,
  useCreateHireQuoteMutation as useCreateHireQuote,
  useHireExtras,
  useHirePackages,
  useHireQuote,
  useHireQuotes,
  useHireTerms,
  useReplaceHireQuoteMutation as useReplaceHireQuote,
  useSendPackagePayLinkMutation as useSendPackagePayLink,
  useSetHireExtraActiveMutation as useSetHireExtraActive,
  useSetHirePackageActiveMutation as useSetHirePackageActive,
  useSetHireQuoteStatusMutation as useSetHireQuoteStatus,
  useSetHireTermsMutation as useSetHireTerms,
  useSetHireTermsOffMutation as useSetHireTermsOff,
  useUpdateHireExtraMutation as useUpdateHireExtra,
  useUpdateHirePackageMutation as useUpdateHirePackage,
  useWithdrawPackagePayLinkMutation as useWithdrawPackagePayLink,
} from "../generated/hooks/hire";
