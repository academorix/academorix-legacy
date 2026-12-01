/**
 * @file guardian-return-model.ts
 * @description What the console says up front when staff open a guardian's return (ACA-2769 k2
 * ADDITIONS (1), CTO 1 Dec 2026). The server decides the case (`confirmTier` on people's
 * readmission payload) and the console only maps it to words and a link: it never works out who
 * may confirm (AGENTS.md rule 5).
 *
 * Purpose: one place for the case → notice mapping, pinned by guardian-return-model.test.ts.
 * Boundary: pure; no permission, name or reason.
 */
import type { GuardianReturnConfirmTier } from "@academorix/api";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

/** Settings → Safeguarding: where a safeguarding lead is assigned (as the community card links). */
export const SAFEGUARDING_SETTINGS_PATH = "/settings/safeguarding";

/** The notice the confirm surface shows, or null for a return the normal permission confirms. */
export interface GuardianReturnTierNotice {
  kind: "info" | "warning";
  /** Catalogue key of the one sentence. */
  messageKey: AcademorixMessageKey;
  /** The one action: a link and its catalogue key, when there is something to do elsewhere. */
  action: { to: string; labelKey: AcademorixMessageKey } | null;
}

/**
 * The confirm surface's notice for the server's case.
 *
 * @param tier - `confirmTier` from the readmission payload.
 * @returns The notice, or null for `standard`.
 */
export function guardianReturnTierNotice(
  tier: GuardianReturnConfirmTier,
): GuardianReturnTierNotice | null {
  switch (tier) {
    case "safeguarding_lead":
      return {
        kind: "info",
        messageKey: "console.people.guardianReturn.tier.safeguardingLead",
        action: null,
      };
    case "no_safeguarding_lead":
      return {
        kind: "warning",
        messageKey: "console.people.guardianReturn.tier.noSafeguardingLead",
        action: {
          to: SAFEGUARDING_SETTINGS_PATH,
          labelKey: "console.people.guardianReturn.tier.noSafeguardingLead.action",
        },
      };
    default:
      return null;
  }
}
