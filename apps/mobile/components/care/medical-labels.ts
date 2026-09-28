import type { InjuryStatus, MedicalClearance } from "@academorix/domain";

import type { Tone } from "@/components/ui/pill";

/** Status words for medical (M11): tone + word, never colour alone. */
export const STATUS_TONE: Record<InjuryStatus, Tone> = {
  available: "success",
  injured: "danger",
  cleared: "info",
};

export const CLEARANCE_WORD: Record<MedicalClearance, { label: string; tone: Tone }> = {
  valid: { label: "Cleared to play", tone: "success" },
  expired: { label: "Clearance expired", tone: "danger" },
  unknown: { label: "No clearance on file", tone: "warning" },
};
