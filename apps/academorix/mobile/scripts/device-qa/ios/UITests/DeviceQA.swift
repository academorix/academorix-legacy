import Foundation
import XCTest

/// Settings for one device QA audit run (ACA-75), handed over by apps/academorix/mobile/scripts/device-qa-ios.sh
/// as `TEST_RUNNER_DQ_*` variables (xcodebuild strips the prefix):
///   DQ_APP_ID  the installed app to drive (app.academorix.mobile)
///   DQ_LABEL   the persona, also the screenshot prefix (family, coach, athlete, front-desk)
///   DQ_SHOTS   folder for the tab screenshots (compared by scripts/compare-screenshots.mjs)
///   DQ_REPORT  JSON file for every finding, allowed or not
///   DQ_ALLOW   scripts/device-qa/allow.json (reviewed findings parked behind a Linear issue)
///   DQ_SETTLE  seconds to let a tab settle before the screenshot and audit (default 2)
/// Nothing here is a secret; the persona is already signed in by Maestro.
struct AllowEntry: Decodable {
  let platform: String
  let check: String
  let element: String
  let issue: String
  let reason: String
}

final class DeviceQA {
  static let current = DeviceQA(environment: ProcessInfo.processInfo.environment)

  let appId: String
  let label: String
  let shots: URL?
  let report: URL?
  let settle: TimeInterval
  let allow: [AllowEntry]
  /// Set when DQ_ALLOW names a file that cannot be read or decoded: the test fails on it.
  let allowProblem: String?

  init(environment env: [String: String]) {
    appId = env["DQ_APP_ID"].flatMap { $0.isEmpty ? nil : $0 } ?? "app.academorix.mobile"
    label = env["DQ_LABEL"].flatMap { $0.isEmpty ? nil : $0 } ?? "device-qa"
    shots = env["DQ_SHOTS"].flatMap { $0.isEmpty ? nil : URL(fileURLWithPath: $0, isDirectory: true) }
    report = env["DQ_REPORT"].flatMap { $0.isEmpty ? nil : URL(fileURLWithPath: $0) }
    settle = env["DQ_SETTLE"].flatMap(TimeInterval.init) ?? 2
    var entries: [AllowEntry] = []
    var problem: String?
    if let path = env["DQ_ALLOW"], !path.isEmpty {
      if let data = FileManager.default.contents(atPath: path) {
        do {
          entries = try JSONDecoder().decode([AllowEntry].self, from: data).filter { $0.platform == "ios" }
        } catch {
          problem = "DQ_ALLOW \(path) is not a valid allowlist: \(error)"
        }
      } else {
        problem = "DQ_ALLOW \(path) cannot be read"
      }
    }
    allow = entries
    allowProblem = problem
  }

  static let auditNames: [(XCUIAccessibilityAuditType, String)] = [
    (.contrast, "contrast"),
    (.elementDetection, "elementDetection"),
    (.hitRegion, "hitRegion"),
    (.sufficientElementDescription, "sufficientElementDescription"),
    (.dynamicType, "dynamicType"),
    (.textClipped, "textClipped"),
    (.trait, "trait"),
  ]

  static func name(of type: XCUIAccessibilityAuditType) -> String {
    auditNames.first { type.contains($0.0) }?.1 ?? "type-\(type.rawValue)"
  }

  /// One finding as a flat record: the audit type, where (tab, screenshot) and the element.
  func describe(_ issue: XCUIAccessibilityAuditIssue, tab: String, screen: String) -> [String: String] {
    var identifier = ""
    var elementLabel = ""
    if let element = issue.element, element.exists {
      identifier = element.identifier
      elementLabel = element.label
    }
    return [
      "platform": "ios",
      "persona": label,
      "tab": tab,
      "screen": screen,
      "check": DeviceQA.name(of: issue.auditType),
      "identifier": identifier,
      "label": elementLabel,
      "summary": issue.compactDescription,
      "detail": issue.detailedDescription,
    ]
  }

  /// A reviewed allowlist entry matches the check and a substring of the identifier or label.
  func allowed(_ finding: [String: String]) -> AllowEntry? {
    allow.first { entry in
      guard entry.check == finding["check"] else { return false }
      if entry.element == "*" { return true }
      return (finding["identifier"] ?? "").contains(entry.element)
        || (finding["label"] ?? "").contains(entry.element)
    }
  }

  func save(_ screenshot: XCUIScreenshot, as name: String, in test: XCTestCase) {
    let attachment = XCTAttachment(screenshot: screenshot)
    attachment.name = name
    attachment.lifetime = .keepAlways
    test.add(attachment)
    guard let shots else { return }
    do {
      try FileManager.default.createDirectory(at: shots, withIntermediateDirectories: true)
      try screenshot.pngRepresentation.write(to: shots.appendingPathComponent("\(name).png"))
    } catch {
      XCTFail("could not write the screenshot \(name): \(error)")
    }
  }

  func write(findings: [[String: String]]) {
    guard let report else { return }
    do {
      try FileManager.default.createDirectory(
        at: report.deletingLastPathComponent(), withIntermediateDirectories: true)
      let data = try JSONSerialization.data(
        withJSONObject: findings, options: [.prettyPrinted, .sortedKeys])
      try data.write(to: report)
    } catch {
      XCTFail("could not write the audit report: \(error)")
    }
  }
}
