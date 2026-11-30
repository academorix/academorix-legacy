// Academorix file contract:
// Purpose: the Epson family of the `DeskReceiptPrinter` module: a pass-through to Epson's ePOS SDK for Android
//          (`com.epson.epos2.printer.Printer`) on a network target (`TCP:<host>`).
// Boundary: compiled only when the config plugin links `epson` (the SDK from Epson's portal, under Epson's terms, an
//           owner step). It returns `PrinterStatusInfo.online` as the status, prints text or a monochrome image with a
//           feed cut, and pulses `DRAWER_2PIN` or `DRAWER_5PIN`. One connection per call, closed after it. The series
//           is the generic TM-T88 class. Not certified, not compiled in this repository's CI.
// Runtime: android
// Governing contract: ACA-2792 wave h4; ADR 0052 (copied from Stackra native-receipt-printer `EpsonPrinter.kt`, plus
//                     `printRaster`, see NOTICE).
package app.academorix.receiptprinter

import android.content.Context
import android.graphics.Bitmap
import com.epson.epos2.Epos2Exception
import com.epson.epos2.printer.Printer
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Epson ePOS, passed through. */
class EpsonPrinter : VendorPrinter {
  override suspend fun status(context: Context, target: String): Int =
    connected(context, target) { printer -> printer.status.online }

  override suspend fun printLines(context: Context, target: String, lines: List<String>) =
    connected(context, target) { printer ->
      lines.forEach { line -> printer.addText("$line\n") }
      printer.addCut(Printer.CUT_FEED)
      send(printer)
    }

  override suspend fun printRaster(context: Context, target: String, raster: Bitmap) =
    connected(context, target) { printer ->
      printer.addImage(
        raster, 0, 0, raster.width, raster.height, Printer.COLOR_1, Printer.MODE_MONO,
        Printer.HALFTONE_THRESHOLD, Printer.PARAM_DEFAULT.toDouble(), Printer.COMPRESS_AUTO,
      )
      printer.addCut(Printer.CUT_FEED)
      send(printer)
    }

  override suspend fun kickDrawer(context: Context, target: String, pin: Int) =
    connected(context, target) { printer ->
      printer.addPulse(if (pin == 5) Printer.DRAWER_5PIN else Printer.DRAWER_2PIN, Printer.PULSE_100)
      send(printer)
    }

  /** Runs `block` on a printer connected to `target`, then disconnects. */
  private suspend fun <T> connected(context: Context, target: String, block: suspend (Printer) -> T): T =
    withContext(Dispatchers.IO) {
      val printer = Printer(Printer.TM_T88, Printer.MODEL_ANK, context)
      printer.connect(target, Printer.PARAM_DEFAULT)
      try {
        block(printer)
      } finally {
        printer.clearCommandBuffer()
        printer.disconnect()
      }
    }

  /** Sends the buffer and waits for the printer's answer; a code other than success throws. */
  private suspend fun send(printer: Printer) {
    val answer = CompletableDeferred<Int>()
    printer.setReceiveEventListener { _, code, _, _ -> answer.complete(code) }
    printer.sendData(Printer.PARAM_DEFAULT)
    val code = answer.await()
    if (code != 0) throw Epos2Exception(code)
  }
}
