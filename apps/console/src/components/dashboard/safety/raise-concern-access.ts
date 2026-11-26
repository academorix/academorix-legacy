/*
 * Who is shown "Raise a concern" (ACA-2205). The SERVER decides: `safeguarding.concern.raise` is a permission of the
 * caller's own grants (owner and admin through "*", branch manager, front desk, finance and coaches by name), asked
 * through `useCan` (@academorix/tenancy), never a role list written in the console. The module switch `raiseConcern`
 * can still turn the whole feature off. A caller the server would refuse (a viewer) sees no button.
 */
export function showRaiseConcern(input: { moduleOn: boolean; mayRaise: boolean }): boolean {
  return input.moduleOn && input.mayRaise;
}
