import type { MedicalCardView, MedicalProfileView } from "@academorix/api";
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

/**
 * Whether the "no medical card yet" panel shows (MB-4). The server says so itself: `empty: true`
 * when the caller may read the card and nobody has saved one. A server that predates `empty`
 * falls back to the version-0 rule above. Never shown when access is denied (that is "Locked").
 */
export function isMedicalCardMissing(
  view: Pick<MedicalCardView, "access" | "card" | "empty">,
): boolean {
  if (!view.access.allowed) return false;
  return view.empty ?? !hasMedicalCard(view.card);
}

/**
 * Whether the profile screen shows the status chips (injury status + clearance). The on-duty
 * coach's card (board ShotMedicalCardPhone, ACA-3195) drops them only when there is nothing to
 * flag: the child is available AND the eligibility clearance is valid. An expired or unknown
 * clearance always shows (coaches see "clearance in date"), and every other reader sees both.
 */
export function showsStatusChips(
  p: Pick<MedicalProfileView, "access" | "status" | "clearance">,
): boolean {
  return (
    p.access.scope !== "emergency" || p.status.status !== "available" || p.clearance !== "valid"
  );
}
