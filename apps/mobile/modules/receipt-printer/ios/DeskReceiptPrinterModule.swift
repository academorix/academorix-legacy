// Academorix file contract:
// Purpose: the iOS half of the `DeskReceiptPrinter` Expo module: `status`, `printLines`, `printRaster` and
//          `kickDrawer`, each handed to the named vendor family's `VendorPrinter` (Epson and Star over TCP; Sunmi and
//          PAX are Android terminals).
// Boundary: a pass-through. A family is compiled only when the config plugin links it (the podspec sets its
//           compilation condition), so a family the build does not link rejects. It decides nothing: readiness and
//           refusals are the TypeScript driver's. There is no raw-command call: text and 1-bit images only.
// Runtime: ios
// Governing contract: ACA-2792 wave h4; ADR 0052 (copied from Stackra native-receipt-printer
//                     `ios/StackraReceiptPrinterModule.swift`, renamed, plus `printRaster`, see NOTICE).
import ExpoModulesCore

/// The receipt printer module.
public final class DeskReceiptPrinterModule: Module {
  public func definition() -> ModuleDefinition {
    Name("DeskReceiptPrinter")

    AsyncFunction("status") { (vendor: String, target: String) async throws -> Int in
      try await Self.printer(vendor).status(target: target)
    }

    AsyncFunction("printLines") { (vendor: String, target: String, lines: [String]) async throws in
      try await Self.printer(vendor).printLines(target: target, lines: lines)
    }

    AsyncFunction("printRaster") {
      (vendor: String, target: String, width: Int, height: Int, data: String) async throws in
      let raster = try RasterImage(width: width, height: height, base64: data)
      try await Self.printer(vendor).printRaster(target: target, raster: raster)
    }

    AsyncFunction("kickDrawer") { (vendor: String, target: String, pin: Int) async throws in
      try await Self.printer(vendor).kickDrawer(target: target, pin: pin)
    }
  }

  /// The family's printer, or a rejection when the build does not link it.
  private static func printer(_ vendor: String) throws -> VendorPrinter {
    switch vendor {
    #if ACADEMORIX_EPSON
    case "epson": return EpsonPrinter()
    #endif
    #if ACADEMORIX_STAR
    case "star": return StarPrinter()
    #endif
    default: throw VendorNotLinkedException(vendor)
    }
  }
}

/// A family this build does not link.
final class VendorNotLinkedException: GenericException<String> {
  override var reason: String {
    "This build does not link the \(param) printer"
  }
}
