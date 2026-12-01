/**
 * Purpose: `prepareCardTerminal`, which readies the `DeskCardTerminal` module for a call: it answers the SDK's
 *          connection-token requests through our server (once per module, whichever driver comes first) and
 *          initialises the SDK.
 * Boundary: keeps no state of its own: the module's listener count says whether the relay is set. A token the server
 *           refuses is answered as a failure (`connection_token_failed`), never with a stored value, and the server's
 *           message never reaches the SDK. A token is handed to the SDK and dropped: never stored or logged.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h5 (connection tokens from our server; the app holds no key); ADR 0052 (copied from
 *                     Stackra native-card-terminal `src/native/functions/prepare-card-terminal.function.ts`, with the
 *                     module injected instead of read from `globalThis.expo.modules`, see NOTICE).
 */
import { STRIPE_TERMINAL } from "../constants/stripe-terminal.constant";
import type { CardTerminalNativeModule } from "../types/card-terminal-native-module.type";
import type { DeskTerminalServer } from "../types/desk-terminal-server.type";

/**
 * `module`, ready for SDK calls, or null where it is not linked or the SDK would not start.
 *
 * @example
 * const ready = await prepareCardTerminal(this.module, this.server);
 * if (ready === null) return refuse(PeripheralCapability.CardTerminal, "unavailable");
 */
export async function prepareCardTerminal(
  module: CardTerminalNativeModule | null,
  server: DeskTerminalServer,
): Promise<CardTerminalNativeModule | null> {
  if (module === null) return null;
  if (module.listenerCount(STRIPE_TERMINAL.tokenEvent) === 0)
    module.addListener(STRIPE_TERMINAL.tokenEvent, ({ requestId }) => {
      void server.connectionToken().then(
        (token) => module.resolveConnectionToken(requestId, token),
        () => module.rejectConnectionToken(requestId, STRIPE_TERMINAL.tokenFailure),
      );
    });
  try {
    const started = await module.initialize();
    return started.error === undefined ? module : null;
  } catch {
    return null;
  }
}
