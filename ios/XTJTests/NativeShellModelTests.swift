import XCTest
import WebKit
import SwiftUI
@testable import XTJ

final class NativeShellModelTests: XCTestCase {
    private func waitUntil(_ timeout: TimeInterval, _ condition: @escaping () -> Bool) -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if condition() { return true }
            RunLoop.current.run(until: Date().addingTimeInterval(0.05))
        }
        return condition()
    }

    private func loadReadyWebView(html: String) -> (WKWebView, NSObject) {
        final class NavDelegate: NSObject, WKNavigationDelegate {
            var onFinish: (() -> Void)?
            func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
                onFinish?()
            }
        }
        let webView = WKWebView(frame: CGRect(x: 0, y: 0, width: 390, height: 800))
        let delegate = NavDelegate()
        let loaded = expectation(description: "html loaded")
        delegate.onFinish = { loaded.fulfill() }
        webView.navigationDelegate = delegate
        webView.loadHTMLString(html, baseURL: URL(string: "https://xtj.onrender.com")!)
        wait(for: [loaded], timeout: 10)
        return (webView, delegate)
    }

    func testTabWhitelistAndOptimisticRollback() {
        let model = SiteWebViewModel()
        model.selectTab("announcements")
        XCTAssertEqual(model.selectedTab, "posts")

        let html = """
        <html><body>
        <button class="dock-tab active" data-tab="posts"></button>
        <button class="dock-tab" data-tab="chat"></button>
        <button class="dock-tab" data-tab="profile"></button>
        <script>
        window.xtjNativeSelectTab = function(tab) {
          document.querySelectorAll('.dock-tab').forEach(function(b){ b.classList.toggle('active', b.getAttribute('data-tab') === tab); });
          return document.querySelector('.dock-tab.active').getAttribute('data-tab');
        };
        </script></body></html>
        """
        let (webView, delegate) = loadReadyWebView(html: html)
        defer { withExtendedLifetime(delegate) {} }
        model.webView = webView

        model.selectTab("chat")
        XCTAssertTrue(waitUntil(5) { model.selectedTab == "chat" }, "valid tab should land")
        XCTAssertTrue(waitUntil(5) { !model.isTabSwitchPending })

        let stubbed = expectation(description: "stubbed failing tab switch")
        webView.evaluateJavaScript("window.xtjNativeSelectTab = function(tab) { return document.querySelector('.dock-tab.active').getAttribute('data-tab'); };") { _, _ in
            stubbed.fulfill()
        }
        wait(for: [stubbed], timeout: 5)
        XCTAssertEqual(model.selectedTab, "chat")
        model.selectTab("profile")
        XCTAssertTrue(waitUntil(5) { model.selectedTab == "chat" }, "failed JS tab switch must roll back to previous tab")
    }

    func testPhotoChooserReentrancyAndAcceptParsing() {
        let model = SiteWebViewModel()
        model.requestPhotoPick(inputId: "fileInp", multiple: true, accept: "image/*", source: nil)
        XCTAssertTrue(model.photoChooserVisible)
        XCTAssertTrue(model.nativeModalVisible)
        XCTAssertFalse(model.photoChooserOffersFiles)
        XCTAssertEqual(model.pendingPhotoInputId, "fileInp")

        model.requestPhotoPick(inputId: "dockChatFileInp", multiple: true, accept: "image/*,.pdf", source: nil)
        XCTAssertEqual(model.pendingPhotoInputId, "fileInp", "reentrant request while chooser is open must be ignored")

        model.cancelPhotoChooser()
        XCTAssertFalse(model.photoChooserVisible)
        XCTAssertFalse(model.nativeModalVisible)

        XCTAssertTrue(NativePhotoPicker.acceptsNonImages("image/*,.pdf,.zip"))
        XCTAssertTrue(NativePhotoPicker.acceptsNonImages("video/mp4"))
        XCTAssertFalse(NativePhotoPicker.acceptsNonImages("image/*"))
        XCTAssertFalse(NativePhotoPicker.acceptsNonImages("image/png,image/jpeg"))
    }

    func testCompressedJPEGAndOriginalDockIconsRenderStrokes() {
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: 2000, height: 1000))
        let source = renderer.image { ctx in
            UIColor(red: 0.1, green: 0.6, blue: 0.5, alpha: 1).setFill()
            ctx.fill(CGRect(x: 0, y: 0, width: 2000, height: 1000))
        }
        guard let jpeg = NativePhotoPicker.compressedJPEG(source), let decoded = UIImage(data: jpeg) else {
            return XCTFail("expected compressed JPEG")
        }
        XCTAssertEqual(max(decoded.size.width, decoded.size.height), 1600, accuracy: 1)
        XCTAssertEqual(jpeg.prefix(2), Data([0xFF, 0xD8]))

        let kinds: [DockIconKind] = [.posts, .chat, .aiChat, .photoWall, .profile]
        for kind in kinds {
            let renderer16 = ImageRenderer(content: DockTabIcon(kind: kind).frame(width: 64, height: 64))
            renderer16.proposedSize = .init(width: 64, height: 64)
            guard let rendered = renderer16.uiImage else {
                return XCTFail("icon render failed")
            }
            let canvasRenderer = UIGraphicsImageRenderer(size: CGSize(width: 64, height: 64))
            let image = canvasRenderer.image { _ in
                UIColor.white.setFill()
                UIRectFill(CGRect(x: 0, y: 0, width: 64, height: 64))
                rendered.draw(in: CGRect(x: 0, y: 0, width: 64, height: 64))
            }
            guard let cg = image.cgImage, let data = cg.dataProvider?.data else {
                return XCTFail("icon cgImage missing")
            }
            let bytes = CFDataGetBytePtr(data)!
            var nonWhite = 0
            let length = CFDataGetLength(data)
            let bpp = cg.bitsPerPixel / 8
            guard bpp >= 3 else { continue }
            var i = 0
            while i + 2 < length {
                if bytes[i] < 240 || bytes[i + 1] < 240 || bytes[i + 2] < 240 { nonWhite += 1 }
                i += bpp
            }
            XCTAssertGreaterThan(nonWhite, 40, "Dock icon \(kind) must draw visible original SVG strokes")
        }
    }

    func testLargeMultiChunkBinaryDeliveryThroughRealBridge() {
        let html = """
        <html class="xtj-ios-app"><body>
        <input type="file" id="photoFileInput" multiple style="display:none">
        </body></html>
        """
        let (webView, delegate) = loadReadyWebView(html: html)
        defer { withExtendedLifetime(delegate) {} }

        let bridgeReady = expectation(description: "bridge ready")
        webView.evaluateJavaScript(AppConfig.nativeBridgeInjectionScript()) { _, error in
            if error == nil { bridgeReady.fulfill() }
        }
        wait(for: [bridgeReady], timeout: 10)
        let deliverDefined = expectation(description: "deliver defined")
        webView.evaluateJavaScript("typeof window.xtjNativeDeliverPhotos === 'function'") { value, _ in
            if (value as? Bool) == true { deliverDefined.fulfill() }
        }
        wait(for: [deliverDefined], timeout: 5)

        let bigCount = 7 * 1024 * 1024 + 37
        var big = Data(count: bigCount)
        var expectedSum = 0
        for i in 0..<bigCount {
            let byte = UInt8((i * 31 + 7) & 0xff)
            big[i] = byte
            expectedSum = (expectedSum + Int(byte)) % 1000000007
        }
        let files = [
            NativePhotoPicker.PendingFile(name: "big.bin", type: "application/octet-stream", data: big),
            NativePhotoPicker.PendingFile(name: "note.txt", type: "text/plain", data: Data("hello-xtj".utf8))
        ]

        let delivered = expectation(description: "chunks delivered")
        var succeeded = false
        let picker = NativePhotoPicker()
        picker.deliverPayloads(files, inputId: "photoFileInput", to: webView) { ok in
            succeeded = ok
            delivered.fulfill()
        }
        wait(for: [delivered], timeout: 60)
        XCTAssertTrue(succeeded)

        let verified = expectation(description: "verified in JS")
        var checkResult: [String: Any]?
        let checkScript = """
        (async function() {
          var f = document.getElementById('photoFileInput').files;
          if (f.length !== 2) return { count: f.length };
          var buf = new Uint8Array(await f[0].arrayBuffer());
          var sum = 0;
          for (var i = 0; i < buf.length; i++) sum = (sum + buf[i]) % 1000000007;
          return { count: f.length, size0: f[0].size, name0: f[0].name, name1: f[1].name, sum0: sum, text1: await f[1].text() };
        })()
        """
        webView.evaluateJavaScript(checkScript) { value, _ in
            checkResult = value as? [String: Any]
            verified.fulfill()
        }
        wait(for: [verified], timeout: 20)
        XCTAssertEqual(checkResult?["count"] as? Int, 2)
        XCTAssertEqual(checkResult?["size0"] as? Int, bigCount)
        XCTAssertEqual(checkResult?["name0"] as? String, "big.bin")
        XCTAssertEqual(checkResult?["name1"] as? String, "note.txt")
        XCTAssertEqual(checkResult?["sum0"] as? Int, expectedSum)
        XCTAssertEqual(checkResult?["text1"] as? String, "hello-xtj")
    }
}
