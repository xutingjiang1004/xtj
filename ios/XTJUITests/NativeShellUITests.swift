import XCTest

final class NativeShellUITests: XCTestCase {
    private func tapTab(_ app: XCUIApplication, _ label: String) {
        let button = app.webViews.buttons[label]
        XCTAssertTrue(button.waitForExistence(timeout: 20), "missing dock tab \(label)")
        button.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    }

    func testLaunchKeepsFiveDockTabsAndCanSwitch() {
        let app = XCUIApplication()
        app.launchEnvironment["XTJ_HOME_URL"] = ProcessInfo.processInfo.environment["XTJ_FIXTURE_URL"] ?? "http://127.0.0.1:4173/"
        app.launch()
        let posts = app.webViews.buttons["帖子"]
        XCTAssertTrue(posts.waitForExistence(timeout: 40), "web Dock 帖子 tab should remain visible in the App")
        XCTAssertTrue(app.webViews.buttons["聊天"].exists)
        XCTAssertTrue(app.webViews.buttons["小猫AI"].exists)
        XCTAssertTrue(app.webViews.buttons["我的"].exists)
        tapTab(app, "聊天")
        tapTab(app, "小猫AI")
        tapTab(app, "我的")
        tapTab(app, "帖子")
        XCTAssertTrue(posts.waitForExistence(timeout: 8))
    }
}
