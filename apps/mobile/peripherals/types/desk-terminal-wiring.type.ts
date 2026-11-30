/**
 * Purpose: `DeskTerminalWiring`, what the native provider needs to build the card terminal's drivers (wave h5): our
 *          server (connection tokens, the reader location, the card-present payment) and the phone's permission
 *          prompts.
 * Boundary: a type only. `useDeskPeripherals` binds the server to the `use*` hooks of `@academorix/api/react` and the
 *           prompts to the platform (`devicePermissions`); tests hand in stand-ins. Screens never see it.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h5 (our StripeTerminalServer; Bluetooth and location prompts).
 */
import type { DeskTerminalServer } from "../../modules/card-terminal/src/types/desk-terminal-server.type";
import type { DevicePermissions } from "../../modules/card-terminal/src/types/device-permissions.type";

/** The card terminal's server and prompts. */
export interface DeskTerminalWiring {
  readonly server: DeskTerminalServer;
  readonly permissions: DevicePermissions;
}
