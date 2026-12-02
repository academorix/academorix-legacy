import XCTest

/// ACA-75 (CTO decision 26 Nov): the automated pass that replaces the device-QA gate. With a
/// persona already signed in (Maestro, __tests__/maestro/device-qa/persona-signed-in.yaml), visit every tab
/// of the app, screenshot it and run Apple's accessibility audit on it (contrast, element
/// detection, hit regions, descriptions, Dynamic Type, clipped text, traits). The script runs this
/// once at the default text size and once at the largest accessibility size.
///
/// A finding fails the test unless scripts/device-qa/allow.json parks it behind a Linear issue. Every
/// finding, allowed or not, lands in DQ_REPORT for the run's artefact.
final class AccessibilityAuditTests: XCTestCase {
  override func setUp() {
    super.setUp()
    continueAfterFailure = true
  }

  func testEveryTabPassesTheAccessibilityAudit() throws {
    let qa = DeviceQA.current
    if let problem = qa.allowProblem {
      XCTFail(problem)
      return
    }
    let app = XCUIApplication(bundleIdentifier: qa.appId)
    // Activate, never launch: launch() restarts the app; activate keeps it as Maestro left it.
    app.activate()
    let tabBar = app.tabBars.firstMatch
    guard tabBar.waitForExistence(timeout: 60) else {
      XCTFail("\(qa.label): no tab bar after 60 s; is the persona signed in?")
      return
    }
    let count = tabBar.buttons.count
    XCTAssertGreaterThan(count, 0, "\(qa.label): the tab bar has no tabs")

    var findings: [[String: String]] = []
    defer { qa.write(findings: findings) }
    for index in 0..<count {
      let tab = tabBar.buttons.element(boundBy: index)
      let tabName = tab.label
      tab.tap()
      Thread.sleep(forTimeInterval: qa.settle)
      let screen = "\(qa.label)-\(String(format: "%02d", index + 1))"
      qa.save(XCUIScreen.main.screenshot(), as: screen, in: self)

      try app.performAccessibilityAudit(for: .all) { issue in
        var finding = qa.describe(issue, tab: tabName, screen: screen)
        if let entry = qa.allowed(finding) {
          finding["allowed"] = entry.issue
          findings.append(finding)
          return true
        }
        finding["allowed"] = ""
        findings.append(finding)
        return false // recorded as a failure of this test
      }
    }
  }
}
