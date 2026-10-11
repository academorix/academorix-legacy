import { useFlag } from "@academorix/api/react";
import type { Persona } from "@academorix/domain";

/*
 * Support chat on mobile (spec 046, criterion 6.10). The app loads no Intercom Messenger unless
 * the platform flag `support.chat.mobile` is on (FLAG_CATALOGUE: off everywhere by default, an
 * operator flips it) — and then for Guardians only, after the Guardian's consent is recorded.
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

/** The `support.chat.mobile` platform flag from the Member Config (catalogue default: off). */
export const useMobileChatFlag = (): boolean => useFlag("support.chat.mobile");
