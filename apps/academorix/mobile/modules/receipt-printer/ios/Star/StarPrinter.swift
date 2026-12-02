// Academorix file contract:
// Purpose: the Star family of the `DeskReceiptPrinter` module on iOS: a pass-through to Star's StarXpand SDK
//          (`StarIO10`) on a LAN target (the printer's IP address).
// Boundary: compiled only when the config plugin links `star` (Star's `StarIO10.xcframework`, from Star's own
//           distribution: StarIO10 is not on CocoaPods trunk). It returns `StarPrinterStatus.hasError` as 1 or 0,
//           prints text or an image with a partial cut, and opens drawer channel 1 for pin 2 and channel 2 for pin 5.
//           One connection per call, closed after it. Not certified, not compiled in this repository's CI.
// Runtime: ios
// Governing contract: ACA-2792 wave h4; ADR 0052 (copied from Stackra native-receipt-printer `ios/Star/StarPrinter.swift`,
//                     plus `printRaster`, see NOTICE).
import StarIO10

/// Star StarXpand, passed through.
struct StarPrinter: VendorPrinter {
  func status(target: String) async throws -> Int {
    try await opened(target) { printer in try await printer.getStatus().hasError ? 1 : 0 }
  }

  func printLines(target: String, lines: [String]) async throws {
    try await opened(target) { printer in
      let page = StarXpandCommand.PrinterBuilder()
      for line in lines { _ = page.actionPrintText(line + "\n") }
      _ = page.actionCut(.partial)
      try await printer.print(command: Self.commands(page))
    }
  }

  func printRaster(target: String, raster: RasterImage) async throws {
    let image = try raster.uiImage()
    try await opened(target) { printer in
      let page = StarXpandCommand.PrinterBuilder()
        .actionPrintImage(StarXpandCommand.Printer.ImageParameter(image: image, width: raster.width))
        .actionCut(.partial)
      try await printer.print(command: Self.commands(page))
    }
  }

  func kickDrawer(target: String, pin: Int) async throws {
    try await opened(target) { printer in
      let channel: StarXpandCommand.Drawer.Channel = pin == 5 ? .no2 : .no1
      let drawer = StarXpandCommand.DrawerBuilder()
        .actionOpen(StarXpandCommand.Drawer.OpenParameter().setChannel(channel))
      let commands = StarXpandCommand.StarXpandCommandBuilder()
        .addDocument(StarXpandCommand.DocumentBuilder().addDrawer(drawer))
        .getCommands()
      try await printer.print(command: commands)
    }
  }

  /// The commands of one printed page.
  private static func commands(_ page: StarXpandCommand.PrinterBuilder) -> String {
    StarXpandCommand.StarXpandCommandBuilder()
      .addDocument(StarXpandCommand.DocumentBuilder().addPrinter(page))
      .getCommands()
  }

  /// Runs `block` on a printer opened at `target`, then closes it.
  private func opened<T>(_ target: String, _ block: (StarIO10.StarPrinter) async throws -> T) async throws -> T {
    let printer = StarIO10.StarPrinter(StarConnectionSettings(interfaceType: .lan, identifier: target))
    try await printer.open()
    do {
      let answer = try await block(printer)
      await printer.close()
      return answer
    } catch {
      await printer.close()
      throw error
    }
  }
}
