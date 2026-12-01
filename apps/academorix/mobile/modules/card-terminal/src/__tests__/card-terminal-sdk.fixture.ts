/**
 * Purpose: `CARD_TERMINAL_SDK`, the Stripe Terminal SDK answers the driver tests replay (readers, device types, payment
 *          statuses, intent statuses and error codes as each platform names them), and `fakeCardTerminalModule`, a
 *          recording stand-in `DeskCardTerminal` module that keeps the connected reader the way the SDK does.
 * Boundary: test only. The names are transcribed from Stripe's public iOS and Android SDK documents, never recorded
 *           from a device; they are replaced by recordings from real readers when the card terminal is certified. Every
 *           mock records every argument.
 * Runtime: node (vitest)
 * Governing contract: ACA-2792 wave h5 (mobile driver tests use mocks); ADR 0052 (copied from Stackra
 *                     native-card-terminal `src/native/__tests__/card-terminal-sdk.fixture.ts`, with the module
 *                     injected instead of put on `globalThis.expo`, see NOTICE).
 */
import { vi, type Mock } from "vitest";

import type { CardTerminalNativeModule } from "../types/card-terminal-native-module.type";
import type { ConnectionTokenRequest } from "../types/connection-token-request.type";
import type { NativeReader } from "../types/native-reader.type";

/** The stand-in module: each method as a recording mock, plus the token-request replay. */
export type FakeCardTerminalModule = {
  readonly [K in keyof CardTerminalNativeModule]: Mock<CardTerminalNativeModule[K]>;
} & {
  /** Sends a token request to every listener, as the SDK does when it needs a token. */
  readonly requestToken: (event: ConnectionTokenRequest) => void;
  /** Sets the reader the SDK reports as connected. */
  readonly setConnected: (reader: NativeReader | null) => void;
};

/** Readers as the SDK reports them on each platform. */
const READER = Object.freeze({
  iosM2: Object.freeze({ serialNumber: "STRM26138003393", deviceType: "stripeM2" }),
  androidWisePad: Object.freeze({ serialNumber: "WPC323106000123", deviceType: "WISEPAD_3" }),
  iosTapToPay: Object.freeze({ serialNumber: "tap-to-pay-ios", deviceType: "tapToPay" }),
  androidTapToPay: Object.freeze({
    serialNumber: "tap-to-pay-android",
    deviceType: "TAP_TO_PAY_DEVICE",
  }),
});

/** SDK error codes as each platform names them. */
const ERROR = Object.freeze({
  iosBluetoothDenied: Object.freeze({
    code: "bluetoothAccessDenied",
    message: "Bluetooth access denied",
  }),
  androidBluetoothDenied: Object.freeze({ code: "BLUETOOTH_PERMISSION_DENIED" }),
  androidLocationOff: Object.freeze({ code: "LOCATION_SERVICES_DISABLED" }),
  iosConnectFailed: Object.freeze({ code: "bluetoothConnectTimedOut" }),
  iosDeclined: Object.freeze({ code: "declinedByStripeAPI", message: "Your card was declined." }),
  androidDeclined: Object.freeze({ code: "DECLINED_BY_READER" }),
  androidCanceled: Object.freeze({ code: "CANCELED" }),
  iosNotConnected: Object.freeze({ code: "notConnectedToReader" }),
  offModule: Object.freeze({ code: "module_unavailable" }),
});

/** The recorded answers. */
export const CARD_TERMINAL_SDK = Object.freeze({ reader: READER, error: ERROR });

/**
 * A stand-in `DeskCardTerminal` module; `answers` replaces any default answer.
 *
 * @example
 * const module = fakeCardTerminalModule({ collectAndConfirm: async () => ({ error: CARD_TERMINAL_SDK.error.iosDeclined }) });
 */
export function fakeCardTerminalModule(
  answers: Partial<CardTerminalNativeModule> = {},
): FakeCardTerminalModule {
  const listeners: Array<(event: ConnectionTokenRequest) => void> = [];
  let connected: NativeReader | null = null;
  const fn = <K extends keyof CardTerminalNativeModule>(
    name: K,
    fallback: CardTerminalNativeModule[K],
  ): Mock<CardTerminalNativeModule[K]> =>
    vi.fn<CardTerminalNativeModule[K]>(answers[name] ?? fallback);
  return {
    initialize: fn("initialize", async () => ({})),
    discoverBluetoothReaders: fn("discoverBluetoothReaders", async () => ({
      readers: [READER.iosM2, READER.androidWisePad],
    })),
    connectBluetoothReader: fn("connectBluetoothReader", async (serialNumber) => {
      const reader =
        Object.values(READER).find((one) => one.serialNumber === serialNumber) ?? READER.iosM2;
      connected = reader;
      return { reader };
    }),
    supportsTapToPay: fn("supportsTapToPay", async () => ({ supported: true })),
    connectTapToPay: fn("connectTapToPay", async () => {
      connected = READER.iosTapToPay;
      return { reader: READER.iosTapToPay };
    }),
    connectedReader: fn("connectedReader", async () => connected),
    paymentStatus: fn("paymentStatus", async () => "ready"),
    collectAndConfirm: fn("collectAndConfirm", async () => ({
      paymentIntent: { id: "pi_3QxStandIn", status: "succeeded" },
    })),
    cancelCollect: fn("cancelCollect", async () => ({})),
    disconnectReader: fn("disconnectReader", async () => {
      connected = null;
      return {};
    }),
    resolveConnectionToken: fn("resolveConnectionToken", () => undefined),
    rejectConnectionToken: fn("rejectConnectionToken", () => undefined),
    addListener: fn("addListener", (_eventName, listener) => {
      listeners.push(listener);
      return {
        remove: (): void => {
          listeners.splice(listeners.indexOf(listener), 1);
        },
      };
    }),
    listenerCount: fn("listenerCount", () => listeners.length),
    requestToken(event: ConnectionTokenRequest): void {
      for (const listener of listeners) listener(event);
    },
    setConnected(reader: NativeReader | null): void {
      connected = reader;
    },
  };
}
