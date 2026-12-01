import {
  useFlag,
  useStartTerminalPayment,
  useTerminalConnectionToken,
  useTerminalStatus,
} from "@academorix/api/react";
import type { Peripherals } from "@academorix/peripherals";
import type { OrderId } from "@academorix/domain";
import { useMemo } from "react";

import { useSavedDeskDevices } from "@/src/functions/desk-devices.function";
import { academySwitchesOf, createDeskPeripherals, type DeskTerminalServer } from "@/peripherals";

/** An order id as the server mints it (`ord_…`); the card terminal never starts a payment for anything else. */
const isOrderId = (value: string): value is OrderId => /^ord_[A-Za-z0-9]+$/.test(value);

/*
 * The desk's printer, cash drawer and card terminal for a screen on a phone or tablet (ACA-2792 waves h4 and h5), as
 * the ports of the peripherals factory (`@/peripherals`, the mobile desk hardware home), never as a driver or an Expo
 * module.
 *
 * Off by default twice over: the academy's Ops switch per device (`peripherals.receiptPrinter`, `.cashDrawer`,
 * `.cardTerminal`, …, the server's answer, off everywhere until a Platform Operator turns one on for one academy) and
 * this device's own saved setting must both be on; otherwise every call refuses and no device is reached. A refusal is
 * a value (`{ ok: false, error: { code } }`): the screen shows it with a toast and confirms with a haptic. The settings
 * are device-local (`useSavedDeskDevices`, no personal data, no secret); until they load, every device is off.
 *
 * The card terminal's server (wave h5) is bound here to the commerce hooks, so the app holds no Stripe key, account or
 * location: a connection token is a fresh write per SDK ask (`useTerminalConnectionToken`, an idempotency key each,
 * never cached), the location is the server's current answer (`useTerminalStatus`, refetched on every ask, refused
 * unless the server says ready), and a card-present payment is started by `useStartTerminalPayment`. Their call
 * functions keep one identity across renders, so the ports stay the same object while the hooks re-render.
 */
export function useDeskPeripherals(): Peripherals {
  const receiptPrinter = useFlag("peripherals.receiptPrinter");
  const cashDrawer = useFlag("peripherals.cashDrawer");
  const labelPrinter = useFlag("peripherals.labelPrinter");
  const barcodeScanner = useFlag("peripherals.barcodeScanner");
  const cardTerminal = useFlag("peripherals.cardTerminal");
  const saved = useSavedDeskDevices();

  const token = useTerminalConnectionToken();
  const start = useStartTerminalPayment();
  const status = useTerminalStatus(cardTerminal === true);
  const connectionToken = token.mutateAsync;
  const startPayment = start.mutateAsync;
  const refetchStatus = status.refetch;

  const terminalServer = useMemo<DeskTerminalServer>(
    () => ({
      async connectionToken() {
        return (await connectionToken({})).secret;
      },
      async locationId() {
        const answer = await refetchStatus();
        const location = answer.data?.ready === true ? answer.data.location : null;
        if (location === null || location === undefined)
          throw new Error("the card terminal is not ready for this academy");
        return location.id;
      },
      async startPayment(orderId) {
        if (!isOrderId(orderId)) throw new Error("not an order id");
        const payment = await startPayment({ orderId });
        return {
          paymentId: payment.intentId,
          clientSecret: payment.clientSecret,
          amount: payment.amount,
        };
      },
    }),
    [connectionToken, startPayment, refetchStatus],
  );

  return useMemo(
    () =>
      createDeskPeripherals({
        academySwitches: academySwitchesOf({
          "peripherals.receiptPrinter": receiptPrinter,
          "peripherals.cashDrawer": cashDrawer,
          "peripherals.labelPrinter": labelPrinter,
          "peripherals.barcodeScanner": barcodeScanner,
          "peripherals.cardTerminal": cardTerminal,
        }),
        saved,
        terminalServer,
      }),
    [receiptPrinter, cashDrawer, labelPrinter, barcodeScanner, cardTerminal, saved, terminalServer],
  );
}
