import { guestMayHoldRole, isOrganizationGuest } from "@academorix/domain";

/*
 * The grant rule for guests of an organization that requires single sign-on (option A, FIG-88),
 * pure so it is tested on its own; org-guests.ts reads the policy and the domains and applies it.
 */

/** The refusal's words (the console shows the server's message). */
export const GUEST_ROLE_REFUSED =
  "this organization requires single sign-on: someone outside its verified domains can be a viewer only";

/** The problem with giving `role` to `email` in such an organization, or null (pure). */
export function guestGrantProblem(input: {
  ssoRequired: boolean;
  verifiedDomains: readonly string[];
  email: string | null;
  role: string;
}): string | null {
  if (!input.ssoRequired || guestMayHoldRole(input.role)) return null;
  return isOrganizationGuest(input.email, input.verifiedDomains) ? GUEST_ROLE_REFUSED : null;
}
