import type { InjuryStatus, MedicalClearance } from "@academorix/domain";

import type { StatusSpec } from "@/src/components/status/status";
import type { Tone } from "@/src/components/ui/pill";
import type { AcademorixMessageKey } from "@/src/types/message.type";

/** Status words for medical (M11): tone + word, never colour alone. */
export const STATUS_TONE: Record<InjuryStatus, Tone> = {
  available: "success",
  injured: "danger",
  cleared: "info",
};

/** Injury status words (key + tone via STATUS_TONE). */
export const INJURY_WORD: Record<InjuryStatus, AcademorixMessageKey> = {
  available: "mobile.medical.injury.available",
  injured: "mobile.medical.injury.injured",
  cleared: "mobile.medical.injury.cleared",
};

export const CLEARANCE_WORD: Record<MedicalClearance, StatusSpec> = {
  valid: { labelKey: "mobile.labels.clearance.valid", tone: "success" },
  expired: { labelKey: "mobile.labels.clearance.expired", tone: "danger" },
  unknown: { labelKey: "mobile.labels.clearance.unknown", tone: "warning" },
};
