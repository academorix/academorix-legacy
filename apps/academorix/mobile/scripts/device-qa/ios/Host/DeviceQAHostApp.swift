import SwiftUI

/// The host Xcode needs for a UI test bundle (ACA-75). The tests never launch it: they drive the
/// installed Academorix app by bundle id.
@main
struct DeviceQAHostApp: App {
  var body: some Scene {
    WindowGroup {
      Text("Academorix device QA host")
    }
  }
}
