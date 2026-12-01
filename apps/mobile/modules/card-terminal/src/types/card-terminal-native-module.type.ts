/**
 * Purpose: `CardTerminalNativeModule`, the `DeskCardTerminal` Expo module of this folder: a pass-through over Stripe
 *          Terminal's iOS and Android SDKs (initialise with the token relay, Bluetooth discovery and connect, Tap to Pay,
 *          the reader's state, collect and confirm, cancel, disconnect).
 * Boundary: a type only. It asks for no permission: the drivers ask the app's `DevicePermissions` first. Every SDK call
 *           resolves with the SDK's answer or `{ error }` (its code and message, never card data) and never rejects.
 *           Codes and statuses are the SDK's enum names, unmapped; the drivers read them. The module never creates a
 *           payment intent and never enables offline mode. In a build that does not link Stripe Terminal (every build
 *           but the card terminal's dev profile) every call answers `{ error: { code: "module_unavailable" } }`.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h5 (card data only inside Stripe Terminal); ADR 0052 (copied from Stackra
 *                     native-card-terminal `src/contracts/types/card-terminal-native-module.type.ts`, see NOTICE).
 */
import type { ConnectionTokenRequest } from "./connection-token-request.type";
import type { NativeReader } from "./native-reader.type";
import type { NativeTerminalError } from "./native-terminal-error.type";
import type { NativeTerminalIntent } from "./native-terminal-intent.type";

/** The `DeskCardTerminal` Expo module. */
export interface CardTerminalNativeModule {
  /** Sets up the SDK with the token relay; a second call does nothing. */
  initialize: () => Promise<{ readonly error?: NativeTerminalError }>;

  /**
   * Discovers Bluetooth readers and resolves with those seen so far once one has `serialNumber`, or with all of them
   * after `timeoutMs`.
   */
  discoverBluetoothReaders: (
    timeoutMs: number,
    serialNumber: string,
  ) => Promise<{
    readonly readers?: readonly NativeReader[];
    readonly error?: NativeTerminalError;
  }>;

  /** Connects the discovered reader of `serialNumber` at the Stripe location `locationId`. */
  connectBluetoothReader: (
    serialNumber: string,
    locationId: string,
  ) => Promise<{ readonly reader?: NativeReader; readonly error?: NativeTerminalError }>;

  /** Whether this phone supports Tap to Pay. */
  supportsTapToPay: () => Promise<{
    readonly supported?: boolean;
    readonly error?: NativeTerminalError;
  }>;

  /** Discovers this phone as a Tap to Pay reader and connects it at `locationId`. */
  connectTapToPay: (
    locationId: string,
  ) => Promise<{ readonly reader?: NativeReader; readonly error?: NativeTerminalError }>;

  /** The connected reader, or null. */
  connectedReader: () => Promise<NativeReader | null>;

  /** The SDK's payment status (`ready`, `waitingForInput`, `processing`, `notReady`; `READY`, `WAITING_FOR_INPUT`). */
  paymentStatus: () => Promise<string>;

  /** Retrieves the intent of `clientSecret`, collects the card and confirms it; `status` is the SDK's enum name. */
  collectAndConfirm: (clientSecret: string) => Promise<{
    readonly paymentIntent?: NativeTerminalIntent;
    readonly error?: NativeTerminalError;
  }>;

  /** Cancels a collect in progress. */
  cancelCollect: () => Promise<{ readonly error?: NativeTerminalError }>;

  /** Disconnects the connected reader. */
  disconnectReader: () => Promise<{ readonly error?: NativeTerminalError }>;

  /** Hands the SDK the token for `requestId`. */
  resolveConnectionToken: (requestId: string, token: string) => void;

  /** Tells the SDK the token for `requestId` could not be fetched. */
  rejectConnectionToken: (requestId: string, message: string) => void;

  /** Calls `listener` for each token request; `remove` on the answer stops it. */
  addListener: (
    eventName: "onConnectionTokenRequest",
    listener: (event: ConnectionTokenRequest) => void,
  ) => { remove: () => void };

  /** How many listeners `eventName` has (Expo's `EventEmitter.listenerCount`). */
  listenerCount: (eventName: "onConnectionTokenRequest") => number;
}
