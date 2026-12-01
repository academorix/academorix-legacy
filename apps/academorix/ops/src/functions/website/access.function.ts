import { useSupportSession } from "@academorix/api/react";

import { WEBSITE_CAPABILITY } from "@/functions/nav.function";

/*
 * Whether this operator holds the roster capability `website` (change anything under Website).
 * Presentation only: hide the controls, show the board's "no permission" state. Prefer the
 * server's own `canEdit` that every Website list answers (promotions, statuses, providers,
 * catalogue) and `canApprove` on a promotion or a price version; use this where a screen has
 * none yet. The server refuses a write without the capability whatever a screen shows
 * (AGENTS.md rule 5).
 */
export function useHasWebsiteCapability(): boolean {
  const session = useSupportSession();
  return session.data?.capabilities.includes(WEBSITE_CAPABILITY) ?? false;
}
