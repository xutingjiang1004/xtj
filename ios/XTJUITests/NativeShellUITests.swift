import XCTest

final class NativeShellUITests: XCTestCase {
    private var fixtureURL: String {
        ProcessInfo.processInfo.environment["XTJ_FIXTURE_URL"] ?? "http://127.0.0.1:4173/"
    }

    private func makeApp() -> XCUIApplication {
        let app = XCUIApplication()
        app.launchEnvironment["XTJ_HOME_URL"] = fixtureURL
        app.launchArguments.append("-UITestingNativeShell")
        return app
    }

    private func attach(_ name: String) {
        let shot = XCUIScreen.main.screenshot()
        let attachment = XCTAttachment(screenshot: shot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    private func waitSelected(_ element: XCUIElement, timeout: TimeInterval = 8) -> Bool {
        let predicate = NSPredicate(format: "isSelected == true")
        let expectation = XCTNSPredicateExpectation(predicate: predicate, object: element)
        return XCTWaiter().wait(for: [expectation], timeout: timeout) == .completed
    }

    private func nativeTab(_ app: XCUIApplication, _ id: String) -> XCUIElement {
        app.buttons["native-tab-\(id)"]
    }

    func testTabTapsVerticalSwipesDragsAndKeyboardAvoidance() {
        let app = makeApp()
        app.launch()

        let posts = nativeTab(app, "posts")
        XCTAssertTrue(posts.waitForExistence(timeout: 30), "native tab bar should appear after web bridge boots")
        XCTAssertTrue(posts.isHittable)
        for id in ["posts", "chat", "ai-chat", "ai", "profile"] {
            XCTAssertTrue(nativeTab(app, id).exists, "missing tab \(id)")
        }
        XCTAssertTrue(waitSelected(posts))
        attach("01-initial-posts-mint-tabs")

        let chat = nativeTab(app, "chat")
        chat.tap()
        XCTAssertTrue(waitSelected(chat), "tapping 聊天 must select chat")
        attach("02-tab-chat-capsule-slid")

        // A vertical swipe starting on the tab bar must never switch tabs.
        chat.swipeUp()
        Thread.sleep(forTimeInterval: 0.6)
        XCTAssertTrue(chat.isSelected, "vertical swipe on tab bar must not change selected tab")

        // Dragging a finger from 聊天 to 照片墙 and releasing must not trigger a tab change.
        let aiTab = nativeTab(app, "ai")
        let from = chat.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        let to = aiTab.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        from.press(forDuration: 0.06, thenDragTo: to)
        Thread.sleep(forTimeInterval: 0.6)
        XCTAssertTrue(chat.isSelected, "drag gesture must not act as a tab click")

        nativeTab(app, "ai-chat").tap()
        nativeTab(app, "profile").tap()
        posts.tap()
        XCTAssertTrue(waitSelected(posts), "rapid taps must settle on the final tapped tab")
        attach("03-after-rapid-taps")

        let input = app.textFields["输入测试文字"]
        XCTAssertTrue(input.waitForExistence(timeout: 10))
        input.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 8), "keyboard should appear")
        XCTAssertTrue(posts.waitForNonExistence(timeout: 6), "tab bar must hide when keyboard is visible")
        attach("04-keyboard-visible-tabbar-hidden")

        input.typeText("\n")
        XCTAssertTrue(posts.waitForExistence(timeout: 8), "tab bar must return after keyboard dismisses")
        XCTAssertTrue(posts.isHittable)
        attach("05-keyboard-dismissed-tabbar-back")
    }

    func testWebModalAvoidanceAndSystemConfirmationDialog() {
        let app = makeApp()
        app.launch()

        let posts = nativeTab(app, "posts")
        XCTAssertTrue(posts.waitForExistence(timeout: 30))
        XCTAssertTrue(posts.isHittable)

        let openModal = app.buttons["打开测试弹窗"]
        XCTAssertTrue(openModal.waitForExistence(timeout: 10))
        openModal.tap()
        XCTAssertTrue(posts.waitForNonExistence(timeout: 8), "tab bar must yield to web modal")
        attach("06-web-modal-tabbar-hidden")

        let closeModal = app.buttons["关闭弹窗"]
        XCTAssertTrue(closeModal.waitForExistence(timeout: 5))
        closeModal.tap()
        XCTAssertTrue(posts.waitForExistence(timeout: 6), "tab bar must return while card is still fading")
        XCTAssertTrue(posts.isHittable)

        let pickBtn = app.buttons["选择附件"]
        XCTAssertTrue(pickBtn.waitForExistence(timeout: 5))
        pickBtn.tap()

        let library = app.buttons["照片图库"]
        let cancel = app.buttons["取消"]
        XCTAssertTrue(library.waitForExistence(timeout: 8), "system confirmationDialog must appear with 照片图库")
        XCTAssertTrue(cancel.exists, "confirmationDialog must have 取消")
        XCTAssertTrue(app.buttons["选取文件"].exists, "mixed accept input should offer 选取文件")
        XCTAssertTrue(posts.waitForNonExistence(timeout: 5), "tab bar should stay hidden while chooser is open")
        attach("07-confirmation-dialog-photo-options")

        cancel.tap()
        XCTAssertTrue(posts.waitForExistence(timeout: 6), "tab bar must return after cancel")

        // Swipe down to dismiss the native confirmationDialog.
        pickBtn.tap()
        XCTAssertTrue(library.waitForExistence(timeout: 8))
        library.swipeDown(velocity: .fast)
        XCTAssertTrue(library.waitForNonExistence(timeout: 6), "confirmationDialog must support swipe-to-dismiss")
        XCTAssertTrue(posts.waitForExistence(timeout: 6), "tab bar must return after swipe dismissal")
        attach("08-after-confirmation-dialog-dismiss")
    }

    func testDarkModeAndRotationKeepTabBarConsistent() {
        let app = makeApp()
        app.launch()

        let posts = nativeTab(app, "posts")
        XCTAssertTrue(posts.waitForExistence(timeout: 30))

        let darkBtn = app.buttons["切换深色"]
        XCTAssertTrue(darkBtn.waitForExistence(timeout: 10))
        darkBtn.tap()
        Thread.sleep(forTimeInterval: 1.2)
        XCTAssertTrue(posts.isHittable)
        attach("07-dark-mode-native-tabbar")

        XCUIDevice.shared.orientation = .landscapeLeft
        Thread.sleep(forTimeInterval: 1.2)
        XCTAssertTrue(nativeTab(app, "chat").isHittable)
        attach("08-landscape-rotation-tabbar")
        XCUIDevice.shared.orientation = .portrait
        Thread.sleep(forTimeInterval: 0.8)
        XCTAssertTrue(posts.isHittable)
    }
}
