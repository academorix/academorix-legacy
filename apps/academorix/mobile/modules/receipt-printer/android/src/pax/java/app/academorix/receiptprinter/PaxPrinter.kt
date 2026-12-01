// Academorix file contract:
// Purpose: the PAX family of the `DeskReceiptPrinter` module: a pass-through to PAX's NeptuneLite API (`IDAL`) for a
//          PAX terminal's built-in printer and drawer port.
// Boundary: compiled only when the config plugin links `pax` (the SDK from PAX's portal, under PAX's terms, an owner
//           step). `IPrinter.getStatus()` for the status; `init`, text or a bitmap, a feed and `start` to print; the
//           cash drawer's `open()` (no pin) for the kick. A non-zero answer from `start` or `open` throws, so the driver
//           refuses. The target is empty. Not certified, not compiled in this repository's CI.
// Runtime: android
// Governing contract: ACA-2792 wave h4; ADR 0052 (copied from Stackra native-receipt-printer `PaxPrinter.kt`, plus
//                     `printRaster`, see NOTICE).
package app.academorix.receiptprinter

import android.content.Context
import android.graphics.Bitmap
import com.pax.dal.IDAL
import com.pax.neptunelite.api.NeptuneLiteUser
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** PAX NeptuneLite, passed through. */
class PaxPrinter : VendorPrinter {
  override suspend fun status(context: Context, target: String): Int =
    withContext(Dispatchers.IO) { dal(context).printer.status }

  override suspend fun printLines(context: Context, target: String, lines: List<String>) =
    withContext(Dispatchers.IO) {
      val printer = dal(context).printer
      printer.init()
      lines.forEach { line -> printer.printStr("$line\n", null) }
      printer.step(120)
      val code = printer.start()
      if (code != 0) throw IllegalStateException("PAX printer answered $code")
    }

  override suspend fun printRaster(context: Context, target: String, raster: Bitmap) =
    withContext(Dispatchers.IO) {
      val printer = dal(context).printer
      printer.init()
      printer.printBitmap(raster)
      printer.step(120)
      val code = printer.start()
      if (code != 0) throw IllegalStateException("PAX printer answered $code")
    }

  override suspend fun kickDrawer(context: Context, target: String, pin: Int) =
    withContext(Dispatchers.IO) {
      val code = dal(context).cashDrawer.open()
      if (code != 0) throw IllegalStateException("PAX cash drawer answered $code")
    }

  /** The terminal's device abstraction layer. */
  private fun dal(context: Context): IDAL = NeptuneLiteUser.getInstance().getDal(context)
}
