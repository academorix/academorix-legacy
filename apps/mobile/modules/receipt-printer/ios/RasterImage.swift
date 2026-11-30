// Academorix file contract:
// Purpose: `RasterImage`, the 1-bit raster the TypeScript driver sends (an Arabic receipt drawn on the phone): its size
//          and packed rows (eight dots to a byte, most significant bit first, a set bit black), checked, and drawn as a
//          black and white `UIImage` for the vendor SDK's image call.
// Boundary: native only. The size must be whole, at most 2048 dots across, and the base64 data exactly
//           `ceil(width / 8) × height` bytes of at most 1 MiB, or the call rejects (the driver then refuses). Any bit
//           pattern is an image, never a command: it reaches the printer only through the SDK's image call.
// Runtime: ios
// Governing contract: ACA-2792 wave h4 (the Arabic raster path from the h1 core: its `RasterImage` and limits).
import ExpoModulesCore
import UIKit

/// A checked 1-bit raster.
struct RasterImage: Sendable {
  /// The widest raster, in dots (the h1 `INPUT_LIMITS.rasterWidth`).
  static let maxWidth = 2048

  /// The most bytes of packed rows (the h1 `INPUT_LIMITS.rasterBytes`).
  static let maxBytes = 1_048_576

  let width: Int
  let height: Int
  let bits: Data

  /// Decodes and checks the packed rows.
  init(width: Int, height: Int, base64: String) throws {
    guard width >= 1, width <= Self.maxWidth, height >= 1,
      let bits = Data(base64Encoded: base64),
      bits.count <= Self.maxBytes,
      bits.count == ((width + 7) / 8) * height
    else { throw RasterInvalidException() }
    self.width = width
    self.height = height
    self.bits = bits
  }

  /// The raster as an 8-bit grey image: black for a set bit, white for a clear one.
  func uiImage() throws -> UIImage {
    let rowBytes = (width + 7) / 8
    var pixels = [UInt8](repeating: 255, count: width * height)
    bits.withUnsafeBytes { raw in
      for y in 0..<height {
        for x in 0..<width where raw[y * rowBytes + x / 8] & (UInt8(0x80) >> UInt8(x % 8)) != 0 {
          pixels[y * width + x] = 0
        }
      }
    }
    guard let provider = CGDataProvider(data: Data(pixels) as CFData),
      let image = CGImage(
        width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: width,
        space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue),
        provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
    else { throw RasterInvalidException() }
    return UIImage(cgImage: image)
  }
}

/// A raster whose size and data do not match.
final class RasterInvalidException: Exception {
  override var reason: String {
    "The raster's size and data do not match"
  }
}
