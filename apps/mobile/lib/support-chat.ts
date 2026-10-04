import type { Persona } from "@academorix/domain";

/*
 * Support chat on mobile (spec 046, criterion 6.10). The first release loads no Intercom
 * Messenger in the app: `mobileChatFlag()` is off, and no Intercom SDK is a dependency. When
 * the `support.chat.mobile` platform flag ships, the Messenger may load for Guardians only, and
 * only after the Guardian's consent is recorded.
 */

/** Whether the app may load the support chat Messenger. Pure — the caller supplies each input. */
export function mobileChatAllowed(input: {
  flagOn: boolean;
  guardianConsent: boolean;
  persona: Persona | "guardian" | null;
}): boolean {
  const guardian = input.persona === "family" || input.persona === "guardian";
  return input.flagOn === true && input.guardianConsent === true && guardian;
}

/** The `support.chat.mobile` flag. */
// INTEGRATION(049): support.chat.mobile (platform, default false)
export function mobileChatFlag(): boolean {
  return false;
}
