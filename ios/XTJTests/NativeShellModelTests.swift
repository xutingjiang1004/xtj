import XCTest
import WebKit
import UIKit
import ImageIO
import UniformTypeIdentifiers
@testable import xtj

final class NativeShellModelTests: XCTestCase {
    func testTrustedHostsIncludeProduction() {
        XCTAssertTrue(AppConfig.isTrustedBridgeHost("xtj.onrender.com", scheme: "https"))
        XCTAssertFalse(AppConfig.isTrustedBridgeHost("evil.example", scheme: "https"))
    }

    func testDefaultWebsiteDataStoreKeepsLocalStorageAcrossWebViewRecreation() {
        let store = WKWebsiteDataStore.default()
        let first = makeWebView(store: store)
        load(first, html: "<html><body>persist</body></html>")
        let write = expectation(description: "write")
        first.evaluateJavaScript("localStorage.setItem('xtj_ios_persist','kept'); localStorage.getItem('xtj_ios_persist')") { value, _ in
            XCTAssertEqual(value as? String, "kept")
            write.fulfill()
        }
        wait(for: [write], timeout: 5)

        let second = makeWebView(store: store)
        load(second, html: "<html><body>persist</body></html>")
        let read = expectation(description: "read")
        second.evaluateJavaScript("localStorage.getItem('xtj_ios_persist')") { value, _ in
            XCTAssertEqual(value as? String, "kept")
            read.fulfill()
        }
        wait(for: [read], timeout: 5)
    }

    func testSaveImageDataWritesToPhotoLibraryWhenAuthorized() {
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: 8, height: 8))
        let image = renderer.image { ctx in
            UIColor(red: 0.09, green: 0.63, blue: 0.52, alpha: 1).setFill()
            ctx.fill(CGRect(x: 0, y: 0, width: 8, height: 8))
        }
        guard let data = image.pngData() else {
            return XCTFail("png missing")
        }
        let saved = expectation(description: "saved")
        NativeMediaActions.saveImageData(data) { ok, message in
            XCTAssertTrue(ok, message)
            saved.fulfill()
        }
        wait(for: [saved], timeout: 15)
    }

    private func makeWebView(store: WKWebsiteDataStore) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = store
        return WKWebView(frame: CGRect(x: 0, y: 0, width: 320, height: 480), configuration: config)
    }

    private func load(_ webView: WKWebView, html: String) {
        let loaded = expectation(description: "loaded")
        let waiter = LoadWaiter { loaded.fulfill() }
        webView.navigationDelegate = waiter
        webView.loadHTMLString(html, baseURL: URL(string: "https://xtj.onrender.com"))
        wait(for: [loaded], timeout: 10)
        withExtendedLifetime(waiter) {}
    }

    func testHeicPhotoIsConvertedToJpegForThePage() {
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: 12, height: 12))
        let image = renderer.image { ctx in
            UIColor(red: 0.09, green: 0.63, blue: 0.52, alpha: 1).setFill()
            ctx.fill(CGRect(x: 0, y: 0, width: 12, height: 12))
        }
        guard let jpeg = image.jpegData(compressionQuality: 0.9) else {
            return XCTFail("jpeg missing")
        }
        let kept = NativePhotoPicker.webSafeImage(.init(name: "keep.jpg", type: "image/jpeg", data: jpeg))
        XCTAssertEqual(kept.type, "image/jpeg")
        XCTAssertEqual(kept.name, "keep.jpg")

        let heic = Self.heicData(from: image)
        guard let heic else {
            return XCTFail("heic missing")
        }
        let converted = NativePhotoPicker.webSafeImage(.init(name: "IMG_0001.HEIC", type: "image/heic", data: heic))
        XCTAssertEqual(converted.type, "image/jpeg")
        XCTAssertEqual(converted.name, "IMG_0001.jpg")
        XCTAssertNotNil(UIImage(data: converted.data))
    }

    private static func heicData(from image: UIImage) -> Data? {
        guard let cgImage = image.cgImage else { return nil }
        let data = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(data, UTType.heic.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(destination, cgImage, nil)
        guard CGImageDestinationFinalize(destination) else { return nil }
        return data as Data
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
