/* V6: the pure rule behind `held-rule.ts` (no Encore imports, unit-testable). */

/** What the rule needs of tenancy's summary (`tenantSummaries`). */
export interface LiveFacts {
  sandbox: boolean;
  setupMode: boolean;
}

/**
 * Hold when the academy is in setup mode. An academy we can't read is held too: sending an email
 * to a family early can't be taken back, holding can.
 */
export function shouldHoldInvites(summary: LiveFacts | undefined | null): boolean {
  if (!summary) return true;
  return summary.setupMode === true;
}
