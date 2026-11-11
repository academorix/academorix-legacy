/*
 * Stable error codes: platform services (services/platform/**) and the shared guards in services/lib
 * (backlog K1). Spread into ERROR_CODES (error-codes.ts). Codes are never renamed once a client
 * reads them. Each starts with its service. A code that ends in a bare kind (for example
 * `tenancy_invalid_argument`) covers a refusal whose wording comes from a domain rule at run time.
 * First generated from the refusal's English wording; the message itself is unchanged.
 */
export const PLATFORM_ERROR_CODES = [
  // shared guards (services/lib)
  "operator_not_in_session",
  "support_session_financial_refused",
  "staff_not_cleared",
  "seed_not_available",
  "seed_review_purge_only",
] as const;
