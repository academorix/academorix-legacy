// Academorix file contract:
// Purpose: `VendorPrinter`, what one vendor family's pass-through does: read the printer's raw status, print text
//          lines, print a 1-bit image and pulse the drawer, each a direct call to the vendor SDK.
// Boundary: an interface only. An implementation maps nothing: the status is the SDK's own number (the TypeScript
//           driver reads it through the family's ready codes), lines are printable ASCII text, the image is the checked
//           `RasterBitmap`, and an SDK failure is thrown so the module rejects and the driver refuses.
// Runtime: android
// Governing contract: ACA-2792 wave h4; ADR 0052 (copied from Stackra native-receipt-printer `VendorPrinter.kt`, plus
//                     `printRaster`, see NOTICE).
package app.academorix.receiptprinter

import android.content.Context
import android.graphics.Bitmap

/** One vendor family's printer SDK, passed through. */
interface VendorPrinter {
  /** The printer's status exactly as the SDK returns it. */
  suspend fun status(context: Context, target: String): Int

  /** Prints `lines` as text, feeds, and cuts where the model has a cutter. */
  suspend fun printLines(context: Context, target: String, lines: List<String>)

  /** Prints `raster` dot for dot as a black and white image, feeds, and cuts where the model has a cutter. */
  suspend fun printRaster(context: Context, target: String, raster: Bitmap)

  /** Pulses the drawer connector on `pin` (2 or 5); a built-in drawer port ignores it. */
  suspend fun kickDrawer(context: Context, target: String, pin: Int)
}
