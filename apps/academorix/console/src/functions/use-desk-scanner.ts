import { useFlag } from "@academorix/api/react";
import { useEffect, useState } from "react";

import type { DeskStorage } from "../styles/peripherals";
import { startDeskScanner, type DeskScannerStatus } from "./desk-scanner";
import { isDesktop } from "./desktop-env.function";
import { useLatest } from "../hooks/use-latest";

/** This browser's storage, or undefined where it is blocked (a private window, blocked site data). */
function deskStorage(): DeskStorage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * Calls `onScan` with each code the desk's keyboard-wedge scanner sends (ACA-2792 wave h3), through the
 * `BarcodeScanner` port of the desk peripherals factory. Nothing is listened to unless the academy's Ops switch
 * (`peripherals.barcodeScanner`) and this browser's own scanner setting are both on, and only the tab that owns the
 * desk devices acts on a scan. Returns why it is or is not listening.
 */
export function useDeskScanner(onScan: (code: string) => void): DeskScannerStatus {
  const academyOn = useFlag("peripherals.barcodeScanner") === true;
  const platform = isDesktop() ? "desktop" : "web";
  const latest = useLatest(onScan);
  const [status, setStatus] = useState<DeskScannerStatus>("loading");

  useEffect(
    () =>
      startDeskScanner({
        academyOn,
        platform,
        storage: deskStorage(),
        onScan: (code) => latest.current(code),
        onStatus: setStatus,
      }),
    [academyOn, platform, latest],
  );

  return status;
}
