import SwiftUI
import WebKit
import UIKit

final class SiteWebViewModel: ObservableObject {
    @Published var isLoading = true
    @Published var hasLoadedOnce = false
    @Published var errorMessage: String?
    @Published var statusBarDark = false
    @Published var selectedTab = "posts"
    @Published var keyboardVisible = false
    @Published var nativeModalVisible = false
    @Published var photoChooserVisible = false
    var pendingPhotoInputId = ""
    weak var webView: WKWebView?

    func reload() {
        errorMessage = nil
        isLoading = true
        if let webView, webView.url != nil {
            webView.reload()
        } else {
            webView?.load(URLRequest(url: AppConfig.homeURL))
        }
    }

    func selectTab(_ tab: String) {
        selectedTab = tab
        UISelectionFeedbackGenerator().selectionChanged()
        let safe = tab.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "'", with: "\\'")
        webView?.evaluateJavaScript("window.xtjNativeSelectTab && window.xtjNativeSelectTab('\(safe)');", completionHandler: nil)
    }

    func syncTabFromPage() {
        webView?.evaluateJavaScript(
            "document.querySelector('.dock-tab.active') && document.querySelector('.dock-tab.active').getAttribute('data-tab')"
        ) { [weak self] value, _ in
            guard let tab = value as? String, !tab.isEmpty else { return }
            DispatchQueue.main.async {
                self?.selectedTab = tab
            }
        }
    }
}

struct SiteWebView: UIViewRepresentable {
    @ObservedObject var model: SiteWebViewModel

    func makeCoordinator() -> Coordinator {
        Coordinator(model: model)
    }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        config.websiteDataStore = .default()
        config.applicationNameForUserAgent = AppConfig.userAgentSuffix

        let userScript = WKUserScript(
            source: AppConfig.nativeFlagScript,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        config.userContentController.addUserScript(userScript)
        config.userContentController.add(context.coordinator, name: "xtjHaptic")
        config.userContentController.add(context.coordinator, name: "xtjStatusBar")
        config.userContentController.add(context.coordinator, name: "xtjNativeChrome")
        config.userContentController.add(context.coordinator, name: "xtjPhotoPick")

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.keyboardDismissMode = .interactive
        webView.isOpaque = false
        webView.backgroundColor = UIColor(named: "LaunchBackground")
        webView.scrollView.backgroundColor = UIColor(named: "LaunchBackground")
        if #available(iOS 16.4, *) {
            webView.isInspectable = true
        }
        model.webView = webView
        webView.load(URLRequest(url: AppConfig.homeURL))
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

        final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
        let model: SiteWebViewModel
        let photoPicker = NativePhotoPicker()

        init(model: SiteWebViewModel) {
            self.model = model
        }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            if message.name == "xtjHaptic" {
                let kind = (message.body as? [String: Any])?["kind"] as? String ?? "selection"
                DispatchQueue.main.async {
                    switch kind {
                    case "success":
                        UINotificationFeedbackGenerator().notificationOccurred(.success)
                    case "impact":
                        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                    default:
                        UISelectionFeedbackGenerator().selectionChanged()
                    }
                }
                return
            }
            if message.name == "xtjStatusBar" {
                let dark = (message.body as? [String: Any])?["dark"] as? Bool ?? false
                DispatchQueue.main.async {
                    self.model.statusBarDark = dark
                }
                return
            }
            if message.name == "xtjNativeChrome" {
                let body = message.body as? [String: Any]
                let tab = body?["tab"] as? String
                let keyboard = body?["keyboard"] as? Bool
                DispatchQueue.main.async {
                    if let tab, !tab.isEmpty { self.model.selectedTab = tab }
                    if let keyboard { self.model.keyboardVisible = keyboard }
                }
                return
            }
            if message.name == "xtjPhotoPick" {
                let inputId = (message.body as? [String: Any])?["inputId"] as? String ?? ""
                DispatchQueue.main.async {
                    self.model.pendingPhotoInputId = inputId
                    self.model.photoChooserVisible = true
                    self.model.nativeModalVisible = true
                }
            }
        }

        func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
            DispatchQueue.main.async {
                self.model.isLoading = true
                self.model.errorMessage = nil
            }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            DispatchQueue.main.async {
                self.model.isLoading = false
                self.model.hasLoadedOnce = true
                self.model.errorMessage = nil
                self.model.syncTabFromPage()
            }
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            present(error)
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            present(error)
        }

        func webView(
            _ webView: WKWebView,
            decidePolicyFor navigationAction: WKNavigationAction,
            decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
        ) {
            guard let url = navigationAction.request.url else {
                decisionHandler(.allow)
                return
            }
            if AppConfig.shouldOpenExternally(url) {
                UIApplication.shared.open(url)
                decisionHandler(.cancel)
                return
            }
            decisionHandler(.allow)
        }

        func webView(
            _ webView: WKWebView,
            createWebViewWith configuration: WKWebViewConfiguration,
            for navigationAction: WKNavigationAction,
            windowFeatures: WKWindowFeatures
        ) -> WKWebView? {
            if let url = navigationAction.request.url {
                if AppConfig.shouldOpenExternally(url) {
                    UIApplication.shared.open(url)
                } else {
                    webView.load(URLRequest(url: url))
                }
            }
            return nil
        }

        func webView(
            _ webView: WKWebView,
            runJavaScriptAlertPanelWithMessage message: String,
            initiatedByFrame frame: WKFrameInfo,
            completionHandler: @escaping () -> Void
        ) {
            presentAlert(title: "xtj", message: message, actions: [
                UIAlertAction(title: "好", style: .default) { _ in completionHandler() }
            ], fallback: completionHandler)
        }

        func webView(
            _ webView: WKWebView,
            runJavaScriptConfirmPanelWithMessage message: String,
            initiatedByFrame frame: WKFrameInfo,
            completionHandler: @escaping (Bool) -> Void
        ) {
            presentAlert(title: "xtj", message: message, actions: [
                UIAlertAction(title: "取消", style: .cancel) { _ in completionHandler(false) },
                UIAlertAction(title: "好", style: .default) { _ in completionHandler(true) }
            ], fallback: { completionHandler(false) })
        }

        func webView(
            _ webView: WKWebView,
            runJavaScriptTextInputPanelWithPrompt prompt: String,
            defaultText: String?,
            initiatedByFrame frame: WKFrameInfo,
            completionHandler: @escaping (String?) -> Void
        ) {
            DispatchQueue.main.async {
                guard let presenter = Self.topViewController() else {
                    completionHandler(defaultText)
                    return
                }
                let alert = UIAlertController(title: "xtj", message: prompt, preferredStyle: .alert)
                alert.addTextField { $0.text = defaultText }
                alert.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in completionHandler(nil) })
                alert.addAction(UIAlertAction(title: "好", style: .default) { _ in
                    completionHandler(alert.textFields?.first?.text)
                })
                presenter.present(alert, animated: true)
            }
        }

        @available(iOS 15.0, *)
        func webView(
            _ webView: WKWebView,
            requestMediaCapturePermissionFor origin: WKSecurityOrigin,
            initiatedByFrame frame: WKFrameInfo,
            type: WKMediaCaptureType,
            decisionHandler: @escaping (WKPermissionDecision) -> Void
        ) {
            let host = origin.host.lowercased()
            if AppConfig.allowedHosts.contains(host) {
                decisionHandler(.grant)
            } else {
                decisionHandler(.deny)
            }
        }

        private func present(_ error: Error) {
            let nsError = error as NSError
            if nsError.domain == NSURLErrorDomain && nsError.code == NSURLErrorCancelled { return }
            DispatchQueue.main.async {
                self.model.isLoading = false
                self.model.errorMessage = "网络不通或网站暂时无法访问。请检查网络后重试。"
            }
        }

        private func presentAlert(
            title: String,
            message: String,
            actions: [UIAlertAction],
            fallback: @escaping () -> Void
        ) {
            DispatchQueue.main.async {
                guard let presenter = Self.topViewController() else {
                    fallback()
                    return
                }
                let alert = UIAlertController(title: title, message: message, preferredStyle: .alert)
                actions.forEach { alert.addAction($0) }
                presenter.present(alert, animated: true)
            }
        }

        private static func topViewController() -> UIViewController? {
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            let window = scenes.flatMap(\.windows).first { $0.isKeyWindow } ?? scenes.first?.windows.first
            var controller = window?.rootViewController
            while let presented = controller?.presentedViewController {
                controller = presented
            }
            return controller
        }
    }
}
