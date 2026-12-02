// Academorix file contract:
// Purpose: DeskCardTerminalModule, the Expo module `DeskCardTerminal` on Android in every build that does not link
//          Stripe Terminal (production and every profile but the card terminal's dev build): the same calls as the
//          Stripe half, each answering `{ error: { code: "module_unavailable" } }` (no reader, never ready).
// Boundary: links no vendor SDK and touches no hardware; never rejects. The TypeScript drivers read the answer as
//           `unavailable` on `card_terminal`. Compiled by android/build.gradle when the config plugin did not turn Stripe
//           Terminal on.
// Runtime: android
// Governing contract: ACA-2792 wave h5 (production links no Stripe Terminal SDK; the card terminal stays off).
package app.academorix.cardterminal

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class DeskCardTerminalModule : Module() {
  /** The answer of every SDK call in a build without Stripe Terminal. */
  private val unavailable: Map<String, Any?> = mapOf("error" to mapOf("code" to "module_unavailable"))

  override fun definition() = ModuleDefinition {
    Name("DeskCardTerminal")

    Events("onConnectionTokenRequest")

    AsyncFunction("initialize") { unavailable }

    Function("resolveConnectionToken") { _: String, _: String -> Unit }

    Function("rejectConnectionToken") { _: String, _: String -> Unit }

    AsyncFunction("discoverBluetoothReaders") { _: Int, _: String -> unavailable }

    AsyncFunction("connectBluetoothReader") { _: String, _: String -> unavailable }

    AsyncFunction("supportsTapToPay") { unavailable }

    AsyncFunction("connectTapToPay") { _: String -> unavailable }

    AsyncFunction("connectedReader") {
      val none: Map<String, Any?>? = null
      none
    }

    AsyncFunction("paymentStatus") { "NOT_READY" }

    AsyncFunction("collectAndConfirm") { _: String -> unavailable }

    AsyncFunction("cancelCollect") { unavailable }

    AsyncFunction("disconnectReader") { unavailable }
  }
}
