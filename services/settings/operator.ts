import type { AuthData } from "../lib/auth-data";

/*
 * INTEGRATION(046): the Operator Flag. Spec 046 adds `AuthData.operator` (true only for a user
 * on the operator roster, never from a tenant role) and sets it in the authHandler. This
 * branch declares the optional field in lib/auth-data.ts under 046's name; nothing sets it
 * yet, so every platform-scope / operator-only write is refused in every environment.
 */
export function isOperator(a: AuthData): boolean {
  return a.operator === true;
}
