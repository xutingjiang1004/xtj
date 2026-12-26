import XCTest

final class NativeShellUITests: XCTestCase {
    private func tapTab(_ app: XCUIApplication, _ label: String) {
        let button = app.tabBars.buttons[label]
        XCTAssertTrue(button.waitForExistence(timeout: 20), "missing native tab \(label)")
        button.tap()
    }

    func testLaunchKeepsFiveDockTabsAndCanSwitch() {
        let app = XCUIApplication()
        app.launchEnvironment["XTJ_HOME_URL"] = ProcessInfo.processInfo.environment["XTJ_FIXTURE_URL"] ?? "http://127.0.0.1:4173/"
        app.launch()
        let posts = app.tabBars.buttons["帖子"]
        XCTAssertTrue(posts.waitForExistence(timeout: 40), "native Liquid Glass 帖子 tab should appear in the App")
        XCTAssertTrue(app.tabBars.buttons["聊天"].exists)
        XCTAssertTrue(app.tabBars.buttons["小猫AI"].exists)
        XCTAssertTrue(app.tabBars.buttons["照片墙"].exists)
        XCTAssertTrue(app.tabBars.buttons["我的"].exists)
        tapTab(app, "聊天")
        tapTab(app, "小猫AI")
        tapTab(app, "我的")
        tapTab(app, "帖子")
        XCTAssertTrue(posts.waitForExistence(timeout: 8))
    }

    func testPostToolsOpenNativeActionSheet() {
        let app = XCUIApplication()
        app.launchEnvironment["XTJ_HOME_URL"] = ProcessInfo.processInfo.environment["XTJ_FIXTURE_URL"] ?? "http://127.0.0.1:4173/"
        app.launch()
        // WebKit exposes the post ••• control as an Other element because it has aria-haspopup=menu.
        let trigger = app.descendants(matching: .any)["更多帖子工具"]
        XCTAssertTrue(trigger.waitForExistence(timeout: 40), "post tools trigger should appear on the mock feed")
        trigger.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        let share = app.buttons["分享帖子"]
        XCTAssertTrue(share.waitForExistence(timeout: 8), "native compact menu should replace the web post menu")
        XCTAssertFalse(app.buttons["取消"].exists)
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2)).tap()
    }
}
