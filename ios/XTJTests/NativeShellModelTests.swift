import XCTest
import WebKit
@testable import xtj

final class NativeShellModelTests: XCTestCase {
    func testTrustedHostsIncludeProduction() {
        XCTAssertTrue(AppConfig.isTrustedBridgeHost("xtj.onrender.com", scheme: "https"))
        XCTAssertFalse(AppConfig.isTrustedBridgeHost("evil.example", scheme: "https"))
    }

    func testPhotoDeliveryAppendsAndKeepsOrder() {
        let html = """
        <html class="xtj-ios-app"><body>
        <input type="file" id="photoFileInput" multiple>
        </body></html>
        """
        let config = WKWebViewConfiguration()
        let webView = WKWebView(frame: .zero, configuration: config)
        let loaded = expectation(description: "loaded")
        let waiter = LoadWaiter { loaded.fulfill() }
        webView.navigationDelegate = waiter
        webView.loadHTMLString(html, baseURL: URL(string: "https://xtj.onrender.com"))
        wait(for: [loaded], timeout: 10)

        let inject = expectation(description: "inject")
        webView.evaluateJavaScript(AppConfig.nativeBridgeInjectionScript()) { _, _ in inject.fulfill() }
        wait(for: [inject], timeout: 5)

        let first = expectation(description: "first")
        NativePhotoPicker().deliverPayloads(
            [NativePhotoPicker.PendingFile(name: "a.txt", type: "text/plain", data: Data("one".utf8))],
            inputId: "photoFileInput",
            to: webView
        ) { ok in
            XCTAssertTrue(ok)
            first.fulfill()
        }
        wait(for: [first], timeout: 10)

        let second = expectation(description: "second")
        NativePhotoPicker().deliverPayloads(
            [NativePhotoPicker.PendingFile(name: "b.txt", type: "text/plain", data: Data("two".utf8))],
            inputId: "photoFileInput",
            to: webView
        ) { ok in
            XCTAssertTrue(ok)
            second.fulfill()
        }
        wait(for: [second], timeout: 10)

        let check = expectation(description: "check")
        webView.evaluateJavaScript("Array.from(document.getElementById('photoFileInput').files).map(f => f.name).join(',')") { value, _ in
            XCTAssertEqual(value as? String, "a.txt,b.txt")
            check.fulfill()
        }
        wait(for: [check], timeout: 5)
        withExtendedLifetime(waiter) {}
    }
}

private final class LoadWaiter: NSObject, WKNavigationDelegate {
    let done: () -> Void
    init(done: @escaping () -> Void) { self.done = done }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { done() }
}
