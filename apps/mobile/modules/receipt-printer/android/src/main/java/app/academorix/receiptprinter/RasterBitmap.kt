// Academorix file contract:
// Purpose: `RasterBitmap.decode`, the 1-bit raster the TypeScript driver sends (an Arabic receipt drawn on the phone),
//          checked and drawn as a black and white `Bitmap` for the vendor SDK's image call: packed rows, eight dots to a
//          byte, most significant bit first, a set bit black.
// Boundary: native only. The size must be whole, at most 2048 dots across, and the base64 data exactly
//           `ceil(width / 8) × height` bytes of at most 1 MiB, or it throws and the call rejects (the driver then
//           refuses). Any bit pattern is an image, never a command: it reaches the printer only through the image call.
// Runtime: android
// Governing contract: ACA-2792 wave h4 (the Arabic raster path from the h1 core: its `RasterImage` and limits).
package app.academorix.receiptprinter

import android.graphics.Bitmap
import android.graphics.Color
import android.util.Base64

/** Decodes checked rasters. */
object RasterBitmap {
  /** The widest raster, in dots (the h1 `INPUT_LIMITS.rasterWidth`). */
  private const val MAX_WIDTH = 2048

  /** The most bytes of packed rows (the h1 `INPUT_LIMITS.rasterBytes`). */
  private const val MAX_BYTES = 1_048_576

  /** The raster of `width` × `height` dots whose packed rows are the base64 `data`. */
  fun decode(width: Int, height: Int, data: String): Bitmap {
    require(width in 1..MAX_WIDTH && height >= 1) { "The raster needs a whole size of at most $MAX_WIDTH dots across" }
    val bits = Base64.decode(data, Base64.NO_WRAP)
    val rowBytes = (width + 7) / 8
    require(bits.size <= MAX_BYTES && bits.size == rowBytes * height) { "The raster's size and data do not match" }
    val pixels = IntArray(width * height) { Color.WHITE }
    for (y in 0 until height) {
      for (x in 0 until width) {
        val byte = bits[y * rowBytes + x / 8].toInt() and 0xff
        if (byte and (0x80 ushr (x % 8)) != 0) pixels[y * width + x] = Color.BLACK
      }
    }
    return Bitmap.createBitmap(pixels, width, height, Bitmap.Config.ARGB_8888)
  }
}
