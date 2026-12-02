// Academorix file contract:
// Purpose: the Star family of the `DeskReceiptPrinter` module: a pass-through to Star's StarXpand SDK for Android
//          (`com.starmicronics.stario10`) on a LAN target (the printer's IP address).
// Boundary: compiled only when the config plugin links `star` (com.starmicronics:stario10, Maven Central, pinned in
//           build.gradle). It returns `StarPrinterStatus.hasError` as 1 or 0, prints text or an image with a partial
//           cut, and opens drawer channel 1 for pin 2 and channel 2 for pin 5. One connection per call, closed after
//           it. Not certified, not compiled in this repository's CI.
// Runtime: android
// Governing contract: ACA-2792 wave h4; ADR 0052 (copied from Stackra native-receipt-printer `StarPrinter.kt`, plus
//                     `printRaster`, see NOTICE).
package app.academorix.receiptprinter

import android.content.Context
import android.graphics.Bitmap
import com.starmicronics.stario10.InterfaceType
import com.starmicronics.stario10.StarConnectionSettings
import com.starmicronics.stario10.StarPrinter as StarSdkPrinter
import com.starmicronics.stario10.starxpandcommand.DocumentBuilder
import com.starmicronics.stario10.starxpandcommand.DrawerBuilder
import com.starmicronics.stario10.starxpandcommand.PrinterBuilder
import com.starmicronics.stario10.starxpandcommand.StarXpandCommandBuilder
import com.starmicronics.stario10.starxpandcommand.drawer.Channel
import com.starmicronics.stario10.starxpandcommand.drawer.OpenParameter
import com.starmicronics.stario10.starxpandcommand.printer.CutType
import com.starmicronics.stario10.starxpandcommand.printer.ImageParameter

/** Star StarXpand, passed through. */
class StarPrinter : VendorPrinter {
  override suspend fun status(context: Context, target: String): Int =
    opened(context, target) { printer -> if (printer.getStatusAsync().await().hasError) 1 else 0 }

  override suspend fun printLines(context: Context, target: String, lines: List<String>) =
    opened(context, target) { printer ->
      val page = PrinterBuilder()
      lines.forEach { line -> page.actionPrintText("$line\n") }
      page.actionCut(CutType.Partial)
      printer.printAsync(commands(page)).await()
      Unit
    }

  override suspend fun printRaster(context: Context, target: String, raster: Bitmap) =
    opened(context, target) { printer ->
      val page = PrinterBuilder().actionPrintImage(ImageParameter(raster, raster.width)).actionCut(CutType.Partial)
      printer.printAsync(commands(page)).await()
      Unit
    }

  override suspend fun kickDrawer(context: Context, target: String, pin: Int) =
    opened(context, target) { printer ->
      val channel = if (pin == 5) Channel.No2 else Channel.No1
      val drawer = DrawerBuilder().actionOpen(OpenParameter().setChannel(channel))
      printer.printAsync(StarXpandCommandBuilder().addDocument(DocumentBuilder().addDrawer(drawer)).getCommands()).await()
      Unit
    }

  /** The commands of one printed page. */
  private fun commands(page: PrinterBuilder): String =
    StarXpandCommandBuilder().addDocument(DocumentBuilder().addPrinter(page)).getCommands()

  /** Runs `block` on a printer opened at `target`, then closes it. */
  private suspend fun <T> opened(context: Context, target: String, block: suspend (StarSdkPrinter) -> T): T {
    val printer = StarSdkPrinter(StarConnectionSettings(InterfaceType.Lan, target), context)
    printer.openAsync().await()
    try {
      return block(printer)
    } finally {
      printer.closeAsync().await()
    }
  }
}
