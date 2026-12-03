/**
 * The card part a medical card read may send (D6, ACA-3195, CTO ruling R2 of 3 Dec).
 *
 * The scope decides: outside `full` and `emergency` NOTHING of the card leaves the server, an
 * emergency number included (before or after the on-duty window, another coach, staff who are not
 * on duty). Inside the window the on-duty coach (`emergency`) gets the emergency information (the
 * whole card only with the guardian's Medical sharing consent) with each contact's FULL number for
 * the call button plus `phoneMasked` for the screen: the mask is presentation only, and every read
 * is audited. Guardians, an adult athlete and medical staff (`full`) get the card as stored.
 */
import { cardForScope, contactsForDuty, type MedicalProfileDecision } from "@academorix/domain";

import type { CardFieldsWire } from "./wire.function";

/**
 * @param access - the server's decision for this read (`medicalProfileAccess`).
 * @param fields - the stored card's fields (empty when no card was saved).
 * @returns the fields this read may carry, or null when it may carry none.
 */
export function cardPartFor(
  access: Pick<MedicalProfileDecision, "scope" | "cardScope">,
  fields: CardFieldsWire,
): CardFieldsWire | null {
  if (access.scope !== "full" && access.scope !== "emergency") return null;
  const shown = cardForScope(fields, access.cardScope === "full" ? "full" : "emergency")!;
  return access.scope === "emergency" ? contactsForDuty(shown) : shown;
}
