import { useFlag } from "@academorix/api/react";
import type { Peripherals } from "@academorix/peripherals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useMemo, useState } from "react";

import { academySwitchesOf, createDeskPeripherals, MOBILE_DESK_DEVICES_KEY } from "@/peripherals";

/*
 * The desk's printer and cash drawer for a screen on a phone or tablet (ACA-2792 wave h4), as the ports of the
 * peripherals factory (`@/peripherals`, the mobile desk hardware home), never as a driver or an Expo module.
 *
 * Off by default twice over: the academy's Ops switch per device (`peripherals.receiptPrinter`, `.cashDrawer`, …, the
 * server's answer, off everywhere until a Platform Operator turns one on for one academy) and this device's own saved
 * setting must both be on; otherwise every call refuses and no device is reached. A refusal is a value
 * (`{ ok: false, error: { code } }`): the screen shows it with a toast and confirms a print or an open with a haptic.
 * The settings are device-local (`MOBILE_DESK_DEVICES_KEY`, no personal data, no secret); until they load, every
 * device is off. The settings and print screens wait for their board (docs/standards/ui.md, board first).
 */
export function useDeskPeripherals(): Peripherals {
  const receiptPrinter = useFlag("peripherals.receiptPrinter");
  const cashDrawer = useFlag("peripherals.cashDrawer");
  const labelPrinter = useFlag("peripherals.labelPrinter");
  const barcodeScanner = useFlag("peripherals.barcodeScanner");
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(MOBILE_DESK_DEVICES_KEY).then(
      (text) => {
        if (live) setSaved(text);
      },
      () => {
        if (live) setSaved(null);
      },
    );
    return () => {
      live = false;
    };
  }, []);

  return useMemo(
    () =>
      createDeskPeripherals({
        academySwitches: academySwitchesOf({
          "peripherals.receiptPrinter": receiptPrinter,
          "peripherals.cashDrawer": cashDrawer,
          "peripherals.labelPrinter": labelPrinter,
          "peripherals.barcodeScanner": barcodeScanner,
        }),
        saved,
      }),
    [receiptPrinter, cashDrawer, labelPrinter, barcodeScanner, saved],
  );
}
