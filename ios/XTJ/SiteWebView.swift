import SwiftUI
import WebKit
import UIKit

final class SiteWebViewModel: NSObject, ObservableObject {
    static let allowedTabs: Set<String> = ["posts", "chat", "ai-chat", "ai", "profile"]

    @Published var isLoading = true
    @Published var hasLoadedOnce = false
    @Published var errorMessage: String?
    @Published var statusBarDark = false
    @Published var selectedTab = "posts"
    @Published var keyboardVisible = false
    @Published var nativeModalVisible = false
    @Published var webModalVisible = false
    @Published var tabBarCollapsed = false
    @Published var photoChooserVisible = false
    @Published var photoChooserOffersFiles = false
    @Published var photoChooserOffersCamera = false
    @Published var photoError: String?
    private var pendingNativeTab: String?
    var isTabSwitchPending: Bool { pendingNativeTab != nil }
    var pendingPhotoInputId = ""
    var pendingPhotoMultiple = true
    var pendingPhotoAccept = "image/*"
    var pendingPhotoSource: Bool?
    weak var webView: WKWebView?
    let photoPicker = NativePhotoPicker()

    override init() {
        super.init()
        NotificationCenter.default.addObserver(self, selector: #selector(keyboardFrameChanged(_:)), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(keyboardHidden), name: UIResponder.keyboardWillHideNotification, object: nil)
        photoPicker.onVisibilityChange = { [weak self] visible in
            guard let self else { return }
            self.nativeModalVisible = visible || self.photoChooserVisible
            if !visible { self.pendingPhotoSource = nil }
        }
        photoPicker.onFailure = { [weak self] message in
            guard let self else { return }
            self.pendingPhotoSource = nil
            self.photoError = message
            self.nativeModalVisible = self.webModalVisible
        }
        photoPicker.onFinished = { [weak self] in
            guard let self else { return }
            if !self.photoPicker.isBusy {
                self.nativeModalVisible = self.webModalVisible
            }
        }
    }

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
        guard Self.allowedTabs.contains(tab) else { return }
        let previous = selectedTab
        pendingNativeTab = tab
        selectedTab = tab
        UISelectionFeedbackGenerator().selectionChanged()
        webView?.evaluateJavaScript(AppConfig.nativeTabSwitchScript(tab)) { [weak self] value, error in
            DispatchQueue.main.async {
                guard let self else { return }
                let landed = value as? String
                if error != nil || landed != tab {
                    self.pendingNativeTab = nil
                    self.selectedTab = previous
                    self.syncTabFromPage()
                } else {
                    self.pendingNativeTab = nil
                }
            }
        }
    }

    func applyPageTab(_ tab: String) {
        guard Self.allowedTabs.contains(tab) else { return }
        if let pendingNativeTab, tab != pendingNativeTab { return }
        if selectedTab != tab {
            selectedTab = tab
        }
    }

    func syncTabFromPage() {
        webView?.evaluateJavaScript(
            "document.querySelector('.dock-tab.active') && document.querySelector('.dock-tab.active').getAttribute('data-tab')"
        ) { [weak self] value, _ in
            guard let tab = value as? String else { return }
            DispatchQueue.main.async {
                self?.applyPageTab(tab)
            }
        }
    }

    @objc private func keyboardFrameChanged(_ note: Notification) {
        applyKeyboardFrame(note)
    }

    @objc private func keyboardHidden() {
        keyboardVisible = false
    }

    func applyKeyboardFrame(_ note: Notification) {
        guard let frame = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect else { return }
        let screen = webView?.window?.screen.bounds ?? UIScreen.main.bounds
        let overlap = screen.maxY - frame.minY
        // Hardware keyboards and the dismiss gesture report a short or off-screen frame.
        keyboardVisible = overlap > 80 && frame.minY < screen.maxY - 40
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    func requestPhotoPick(inputId: String, multiple: Bool, accept: String, source: String?) {
        guard !inputId.isEmpty else { return }
        // Ignore repeated taps while the native chooser or a picker is already active.
        guard !photoChooserVisible, pendingPhotoSource == nil, !photoPicker.isBusy else { return }
        pendingPhotoInputId = inputId
        pendingPhotoMultiple = multiple
        pendingPhotoAccept = accept
        photoChooserOffersFiles = NativePhotoPicker.acceptsNonImages(accept)
        photoChooserOffersCamera = UIImagePickerController.isSourceTypeAvailable(.camera)
        switch source {
        case "camera":
            openPhotoSource(camera: true)
        case "library":
            openPhotoSource(camera: false)
        case "files":
            openFileSource()
        default:
            photoChooserVisible = true
            nativeModalVisible = true
        }
    }

    func openFileSource() {
        guard !photoPicker.isBusy, pendingPhotoSource == nil else { return }
        let wasChooserVisible = photoChooserVisible
        photoChooserVisible = false
        pendingPhotoSource = false
        presentPendingSource(camera: nil, afterChooserDismissal: wasChooserVisible, attempt: 0)
    }

    func cancelPhotoChooser() {
        photoChooserVisible = false
        pendingPhotoSource = nil
        if !photoPicker.isBusy {
            nativeModalVisible = webModalVisible
        }
    }

    func openPhotoSource(camera: Bool) {
        guard !photoPicker.isBusy, pendingPhotoSource == nil else { return }
        let wasChooserVisible = photoChooserVisible
        photoChooserVisible = false
        pendingPhotoSource = camera
        presentPendingSource(camera: camera, afterChooserDismissal: wasChooserVisible, attempt: 0)
    }

    private func presentPendingSource(camera: Bool?, afterChooserDismissal: Bool, attempt: Int) {
        let initialDelay: TimeInterval = afterChooserDismissal ? 0.38 : 0.08
        let delay: TimeInterval = attempt == 0 ? initialDelay : 0.3
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
            guard let self else { return }
            guard !self.photoPicker.isBusy else {
                self.pendingPhotoSource = nil
                return
            }
            let presenter = Self.pickerPresenter()
            let presentedOnPresenter = presenter?.presentedViewController
            if presenter == nil || (presentedOnPresenter != nil && attempt < 2) {
                if attempt < 2 {
                    self.presentPendingSource(camera: camera, afterChooserDismissal: false, attempt: attempt + 1)
                    return
                }
                self.pendingPhotoSource = nil
                self.nativeModalVisible = self.webModalVisible
                self.photoError = "现在打不开选图，请再试一次。"
                return
            }
            guard let presenter else { return }
            self.photoPicker.webView = self.webView
            self.photoPicker.present(
                inputId: self.pendingPhotoInputId,
                camera: camera == true,
                multiple: self.pendingPhotoMultiple,
                accept: self.pendingPhotoAccept,
                files: camera == nil,
                from: presenter
            )
            self.pendingPhotoSource = nil
            if !self.photoPicker.isBusy {
                self.nativeModalVisible = self.webModalVisible
            }
        }
    }

    static func pickerPresenter() -> UIViewController? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let window = scenes.flatMap(\.windows).first { $0.isKeyWindow } ?? scenes.first?.windows.first
        var controller = window?.rootViewController
        while let next = controller?.presentedViewController, !next.isBeingDismissed {
            controller = next
        }
        if controller is UIAlertController || controller?.isBeingDismissed == true { return nil }
        return controller
    }

    static func topViewController() -> UIViewController? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let window = scenes.flatMap(\.windows).first { $0.isKeyWindow } ?? scenes.first?.windows.first
        var controller = window?.rootViewController
        while let presented = controller?.presentedViewController {
            controller = presented
        }
        return controller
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
        let styleScript = WKUserScript(
            source: AppConfig.nativeStyleInjectionScript(),
            injectionTime: .atDocumentEnd,
            forMainFrameOnly: true
        )
        let bridgeScript = WKUserScript(
            source: AppConfig.nativeBridgeInjectionScript(),
            injectionTime: .atDocumentEnd,
            forMainFrameOnly: true
        )
        config.userContentController.addUserScript(styleScript)
        config.userContentController.addUserScript(bridgeScript)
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
        #if DEBUG
        if #available(iOS 16.4, *) {
            webView.isInspectable = true
        }
        #endif
        model.webView = webView
        model.photoPicker.webView = webView
        webView.load(URLRequest(url: AppConfig.homeURL))
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
        let model: SiteWebViewModel

        init(model: SiteWebViewModel) {
            self.model = model
        }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            guard Self.isTrusted(message) else { return }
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
                let modal = Self.boolValue(body?["modal"])
                let collapsed = Self.boolValue(body?["collapsed"])
                DispatchQueue.main.async {
                    if let tab { self.model.applyPageTab(tab) }
                    if let modal { self.model.webModalVisible = modal }
                    if let collapsed { self.model.tabBarCollapsed = collapsed }
                }
                return
            }
            if message.name == "xtjPhotoPick" {
                let body = message.body as? [String: Any]
                let inputId = body?["inputId"] as? String ?? ""
                let multiple = Self.boolValue(body?["multiple"]) ?? false
                let accept = body?["accept"] as? String ?? ""
                let source = body?["source"] as? String
                guard !inputId.isEmpty else { return }
                DispatchQueue.main.async {
                    self.model.requestPhotoPick(inputId: inputId, multiple: multiple, accept: accept, source: source)
                }
            }
        }

        private static func boolValue(_ value: Any?) -> Bool? {
            if let flag = value as? Bool { return flag }
            if let number = value as? NSNumber { return number.boolValue }
            return nil
        }

        private static func isTrusted(_ message: WKScriptMessage) -> Bool {
            guard message.frameInfo.isMainFrame else { return false }
            let origin = message.frameInfo.securityOrigin
            let host = origin.host.lowercased()
            if host.isEmpty {
                let scheme = origin.protocol.lowercased()
                return scheme == "file" || scheme == "about"
            }
            if AppConfig.allowedHosts.contains(host) { return true }
            if host == "127.0.0.1" || host == "localhost" { return true }
            return false
        }

        func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
            DispatchQueue.main.async {
                self.model.isLoading = true
                self.model.errorMessage = nil
            }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            webView.evaluateJavaScript(AppConfig.nativeStyleInjectionScript(), completionHandler: nil)
            webView.evaluateJavaScript(AppConfig.nativeBridgeInjectionScript(), completionHandler: nil)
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
                guard let presenter = SiteWebViewModel.topViewController() else {
                    completionHandler(nil)
                    return
                }
                let alert = UIAlertController(title: "xtj", message: prompt, preferredStyle: .alert)
                alert.addTextField { $0.text = defaultText }
                alert.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in completionHandler(nil) })
                alert.addAction(UIAlertAction(title: "好", style: .default) { _ in
                    completionHandler(alert.textFields?.first?.text)
                })
                presenter.present(alert, animated: true) {
                    if presenter.presentedViewController !== alert {
                        completionHandler(nil)
                    }
                }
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
            if AppConfig.allowedHosts.contains(host) || host == "127.0.0.1" || host == "localhost" {
                decisionHandler(.prompt)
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
                guard let presenter = SiteWebViewModel.topViewController() else {
                    fallback()
                    return
                }
                let alert = UIAlertController(title: title, message: message, preferredStyle: .alert)
                actions.forEach { alert.addAction($0) }
                presenter.present(alert, animated: true) {
                    if presenter.presentedViewController !== alert {
                        fallback()
                    }
                }
            }
        }
    }
}
