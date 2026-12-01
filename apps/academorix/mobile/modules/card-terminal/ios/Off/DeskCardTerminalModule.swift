// Academorix file contract:
// Purpose: DeskCardTerminalModule, the Expo module `DeskCardTerminal` on iOS in every build that does not link Stripe
//          Terminal (production and every profile but the card terminal's dev build): the same calls as the Stripe
//          half, each answering `{ error: { code: "module_unavailable" } }` (no reader, never ready).
// Boundary: links no vendor SDK and touches no hardware; never rejects. The TypeScript drivers read the answer as
//           `unavailable` on `card_terminal`. Compiled by ios/DeskCardTerminal.podspec when the config plugin did not
//           turn Stripe Terminal on.
// Runtime: ios
// Governing contract: ACA-2792 wave h5 (production links no Stripe Terminal SDK; the card terminal stays off).
import ExpoModulesCore

public class DeskCardTerminalModule: Module {
  /// The answer of every SDK call in a build without Stripe Terminal.
  private static let unavailable: [String: Any] = ["error": ["code": "module_unavailable"]]

  public func definition() -> ModuleDefinition {
    Name("DeskCardTerminal")

    Events("onConnectionTokenRequest")

    AsyncFunction("initialize") { () -> [String: Any] in Self.unavailable }

    Function("resolveConnectionToken") { (_: String, _: String) in }

    Function("rejectConnectionToken") { (_: String, _: String) in }

    AsyncFunction("discoverBluetoothReaders") { (_: Int, _: String) -> [String: Any] in Self.unavailable }

    AsyncFunction("connectBluetoothReader") { (_: String, _: String) -> [String: Any] in Self.unavailable }

    AsyncFunction("supportsTapToPay") { () -> [String: Any] in Self.unavailable }

    AsyncFunction("connectTapToPay") { (_: String) -> [String: Any] in Self.unavailable }

    AsyncFunction("connectedReader") { () -> [String: Any]? in nil }

    AsyncFunction("paymentStatus") { () -> String in "notReady" }

    AsyncFunction("collectAndConfirm") { (_: String) -> [String: Any] in Self.unavailable }

    AsyncFunction("cancelCollect") { () -> [String: Any] in Self.unavailable }

    AsyncFunction("disconnectReader") { () -> [String: Any] in Self.unavailable }
  }
}
