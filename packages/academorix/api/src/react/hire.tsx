/*
 * Venue income (V24): hire terms, the extras catalogue and quotes (`../hire`, services/venue/facilities).
 *
 * Generated: the hooks come from `generated/hooks/hire.ts` (`pnpm academorix gen hooks`, registry rows `facilities.*Hire*`); this
 * file keeps the names screens import. A write refreshes its own resource (hireTerms, hireExtras or hireQuotes), the
 * facilities lists (a space goes for hire or off it) and the audit log. Quotes hold the hirer's name, email and phone:
 * their reads are `sensitive` (never cached, gcTime 0). Every write takes the `version` the person saw; `aborted`
 * means someone changed it first: reload and try again.
 */

export {
  useCreateHireExtraMutation as useCreateHireExtra,
  useCreateHireQuoteMutation as useCreateHireQuote,
  useHireExtras,
  useHireQuote,
  useHireQuotes,
  useHireTerms,
  useReplaceHireQuoteMutation as useReplaceHireQuote,
  useSetHireExtraActiveMutation as useSetHireExtraActive,
  useSetHireQuoteStatusMutation as useSetHireQuoteStatus,
  useSetHireTermsMutation as useSetHireTerms,
  useSetHireTermsOffMutation as useSetHireTermsOff,
  useUpdateHireExtraMutation as useUpdateHireExtra,
} from "../generated/hooks/hire";
