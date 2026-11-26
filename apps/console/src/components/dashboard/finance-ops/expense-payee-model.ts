/*
 * ACA-828 (F42): a person who cannot view expenses files a claim for themselves only; the server
 * refuses any other payee (`finance_claim_for_yourself_only`). The form then starts on their own
 * staff record when the server lists exactly one (the server decides who that is, rule 5).
 */
export function ownStaffPayee(
  setup: { can: { viewExpenses: boolean }; staff: readonly { id: string }[] } | null | undefined,
): string | null {
  if (!setup || setup.can.viewExpenses || setup.staff.length !== 1) return null;
  return `staff:${setup.staff[0]!.id}`;
}
