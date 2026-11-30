import { useState } from "react";

import type { LogoSlot } from "@/functions/logo-slot.function";

/**
 * Which of the two logo slots is uploading, for `BrandLogoSlots`: returns the setter each slot's
 * dropzone reports to, and tells `onBusyChange` when the group as a whole starts or stops.
 *
 * A dropzone reports from an effect that runs again whenever its callback changes, and the slots
 * hand it a new callback on every render, so the same report arrives after every render. A report
 * that changes nothing sets no state: storing a fresh copy each time re-rendered the slots, which
 * reported again, without end (ACA-2468, React #185 on the onboarding branding step).
 */
export function useLogoSlotBusy(onBusyChange?: (busy: boolean) => void) {
  const [busy, setBusy] = useState<Record<LogoSlot, boolean>>({ light: false, dark: false });
  return (slot: LogoSlot, b: boolean) => {
    if (busy[slot] === b) return;
    const next = { ...busy, [slot]: b };
    setBusy(next);
    onBusyChange?.(next.light || next.dark);
  };
}
