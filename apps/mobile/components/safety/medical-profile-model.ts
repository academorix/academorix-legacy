import type { MedicalProfileView } from "@academorix/api";
import type { MedicalCard } from "@academorix/domain";

/**
 * The card the profile screen shows: the profile's card with the athlete and version, stamped
 * with the moment the screen read it (`readAt`, an ISO time passed in so this stays pure). The
 * profile carries no edit time, so `updatedAt` is the read time and the view says "Shown as of".
 */
export function medicalCardFromProfile(p: MedicalProfileView, readAt: string): MedicalCard | null {
  return p.profile
    ? {
        ...p.profile.card,
        athleteId: p.athleteId,
        updatedAt: readAt,
        updatedBy: "usr_system",
        version: p.profile.cardVersion,
      }
    : null;
}

/**
 * Whether a card was ever saved. The server answers a card that was never saved as a card, not as
 * null: version 0, empty lists, an epoch `updatedAt` (services/care/medical). So "no card yet" is
 * `null` OR version 0, and the first-run panel shows for both.
 */
export function hasMedicalCard(card: MedicalCard | null): card is MedicalCard {
  return card !== null && card.version > 0;
}
