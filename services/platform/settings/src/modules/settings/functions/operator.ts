import type { AuthData } from "../../../../../../lib/auth-data";
import { operatorFactorSatisfied } from "../../../../../../lib/support-access";

/*
 * The Operator Flag (spec 046): `AuthData.operator` is true only for a user on the support
 * operator roster, never from a tenant role. Platform-scope and operator-only settings — reads
 * and writes — also need a second factor on this sign-in and no Impersonation Session
 * (criterion 5.3, `operatorFactorSatisfied`); without one the caller is treated as a member.
 */
export function isOperator(a: AuthData): boolean {
  return operatorFactorSatisfied(a);
}
