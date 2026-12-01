// Academorix file contract:
// Purpose: the Android half of the `DeskReceiptPrinter` Expo module: `status`, `printLines`, `printRaster` and
//          `kickDrawer`, each handed to the named vendor family's `VendorPrinter`.
// Boundary: a pass-through. A family's class exists only when the build links it (its source set is compiled only when
//           the config plugin lists it), so it is found by name and a family the build does not link rejects. It
//           decides nothing: readiness and refusals are the TypeScript driver's. There is no raw-command call: text
//           and checked 1-bit images only.
// Runtime: android
// Governing contract: ACA-2792 wave h4; ADR 0052 (copied from Stackra native-receipt-printer
//                     `StackraReceiptPrinterModule.kt`, renamed, plus `printRaster`, see NOTICE).
package app.academorix.receiptprinter

import android.content.Context
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** The receipt printer module. */
class DeskReceiptPrinterModule : Module() {
  /** The linked families, created on first use. */
  private val printers = mutableMapOf<String, VendorPrinter>()

  override fun definition() = ModuleDefinition {
    Name("DeskReceiptPrinter")

    AsyncFunction("status") Coroutine { vendor: String, target: String ->
      printer(vendor).status(context(), target)
    }

    AsyncFunction("printLines") Coroutine { vendor: String, target: String, lines: List<String> ->
      printer(vendor).printLines(context(), target, lines)
    }

    AsyncFunction("printRaster") Coroutine { vendor: String, target: String, width: Int, height: Int, data: String ->
      printer(vendor).printRaster(context(), target, RasterBitmap.decode(width, height, data))
    }

    AsyncFunction("kickDrawer") Coroutine { vendor: String, target: String, pin: Int ->
      printer(vendor).kickDrawer(context(), target, pin)
    }
  }

  /** The app context the SDKs bind with. */
  private fun context(): Context =
    appContext.reactContext?.applicationContext ?: throw CodedException("ERR_NO_CONTEXT", "The app has no context", null)

  /** The family's printer, or a rejection when the build does not link it. */
  private fun printer(vendor: String): VendorPrinter = synchronized(printers) {
    printers.getOrPut(vendor) {
      val name = vendor.replaceFirstChar { it.uppercase() }
      try {
        Class.forName("app.academorix.receiptprinter.${name}Printer")
          .getDeclaredConstructor().newInstance() as VendorPrinter
      } catch (error: ClassNotFoundException) {
        throw CodedException("ERR_VENDOR_NOT_LINKED", "This build does not link the $vendor printer", error)
      }
    }
  }
}
