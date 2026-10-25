import type { GateCheckInOutcome } from "@academorix/api";

import type { AcademorixMessageKey } from "@/lib/message";

/*
 * Gate check-in on the staff phone (blueprint §13.7, owner decision D-8): a band / card read
 * by NFC, or a credential QR read by the camera, becomes `POST /attendance/check-in`.
 */

/**
 * A credential UID from what a reader or QR gave: upper-case letters / digits, no `:` `-` or
 * spaces (`04:a2:…` and `04A2…` are one band); null when it can't be one. Mirrors
 * `normaliseUid` in services/academy/attendance/credential-rules.ts, which re-checks it.
 */
export function credentialUid(raw: string): string | null {
  const n = raw
    .trim()
    .replace(/[\s:-]/g, "")
    .toUpperCase();
  return /^[A-Z0-9]{4,64}$/.test(n) ? n : null;
}

/** The result line and its tone: green only for a fresh check-in, never colour alone. */
export const OUTCOME: Record<
  GateCheckInOutcome,
  { label: AcademorixMessageKey; tone: "success" | "info" | "warning" | "danger" }
> = {
  checked_in: { label: "mobile.gate.outcome.checkedIn", tone: "success" },
  already: { label: "mobile.gate.outcome.already", tone: "info" },
  no_session: { label: "mobile.gate.outcome.noSession", tone: "warning" },
  refused: { label: "mobile.gate.outcome.refused", tone: "danger" },
};

/**
 * `frontDesk.scanner.feedback` (spec 057 V.28): whether a read buzzes. `soundHaptic` and
 * `haptic` vibrate; `sound` and `off` don't. shortcut: no sound is played yet (the app has no
 * audio module) — add expo-audio with the next native build to honour the sound half.
 */
export const scannerVibrates = (v: unknown): boolean => v !== "off" && v !== "sound";
