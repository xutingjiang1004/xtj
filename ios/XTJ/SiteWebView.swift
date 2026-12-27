import SwiftUI
import WebKit
import UIKit

final class SiteWebViewModel: NSObject, ObservableObject {
    @Published var isLoading = true
    @Published var hasLoadedOnce = false
    @Published var errorMessage: String?
    @Published var statusBarDark = false
    @Published var pageThemeReady = false
    @Published var keyboardVisible = false
    @Published var nativeModalVisible = false
    @Published var photoChooserVisible = false
    @Published var photoChooserOffersFiles = false
    @Published var photoChooserOffersCamera = false
    @Published var photoError: String?
    @Published var toastMessage: String?
    @Published var selectedTab: NativeDockTab = .posts
    @Published var chatBadgeCount = 0
    @Published var profileBadgeCount = 0
    @Published var webHidesTabBar = false
    @Published var nativeDockReserve: CGFloat = 96
    @Published var nativeTabBarFrame: CGRect = CGRect(x: 16, y: 0, width: 360, height: 64)
    @Published var nativeTabSlotFrames: [CGRect] = []
    @Published var dockOverlayReady = false
    @Published var tabBarMinimized = false
    @Published var tabScrollTick = 0
    var tabScrollOffset: CGFloat = 0
    var tabScrollContentHeight: CGFloat = 1200
    var tabScrollViewport: CGFloat = 800
    var dockOverlayHitRect: CGRect = .zero
    weak var dockOverlayWebView: WKWebView?

    var tabBarHidden: Bool {
        keyboardVisible || nativeModalVisible || webHidesTabBar || errorMessage != nil
    }

    var lastMenuAnchor: CGRect?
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
        NotificationCenter.default.addObserver(self, selector: #selector(keyboardHidden), name: UIResponder.keyboardDidHideNotification, object: nil)
        photoPicker.onVisibilityChange = { [weak self] visible in
            guard let self else { return }
            self.nativeModalVisible = visible || self.photoChooserVisible
            if !visible { self.pendingPhotoSource = nil }
        }
        photoPicker.onFailure = { [weak self] message in
            guard let self else { return }
            self.pendingPhotoSource = nil
            self.photoError = message
            self.nativeModalVisible = false
        }
        photoPicker.onFinished = { [weak self] in
            guard let self else { return }
            if !self.photoPicker.isBusy {
                self.nativeModalVisible = self.photoChooserVisible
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

    @objc private func keyboardFrameChanged(_ note: Notification) {
        applyKeyboardFrame(note)
    }

    @objc private func keyboardHidden() {
        keyboardVisible = false
        publishKeyboardOverlap(0)
        syncNativeDockReserve()
    }

    func applyDockState(_ body: [String: Any]?) {
        if let raw = body?["tab"] as? String, let tab = NativeDockTab(rawValue: raw) {
            selectedTab = tab
        }
        chatBadgeCount = Self.badgeCount(body?["chatBadge"])
        profileBadgeCount = Self.badgeCount(body?["profileBadge"])
        webHidesTabBar = (body?["hidden"] as? Bool) ?? false
        syncNativeDockReserve()
    }

    func selectTabFromNative(_ tab: NativeDockTab) {
        let reselect = tab == selectedTab
        selectedTab = tab
        let flag = reselect ? "true" : "false"
        webView?.evaluateJavaScript("window.xtjNativeSelectTab && window.xtjNativeSelectTab('\(tab.rawValue)', \(flag))", completionHandler: nil)
        dockOverlayWebView?.evaluateJavaScript("window.xtjDockOverlayPulse && window.xtjDockOverlayPulse('\(tab.rawValue)')", completionHandler: nil)
    }

    func applyTabScroll(_ body: [String: Any]?) {
        tabScrollOffset = CGFloat((body?["y"] as? NSNumber)?.doubleValue ?? 0)
        tabScrollContentHeight = max(1, CGFloat((body?["h"] as? NSNumber)?.doubleValue ?? 1200))
        tabScrollViewport = max(1, CGFloat((body?["v"] as? NSNumber)?.doubleValue ?? 800))
        let delta = tabScrollOffset - lastTabScrollOffset
        lastTabScrollOffset = tabScrollOffset
        if tabBarHidden || tabScrollOffset < 16 {
            setTabBarMinimized(false)
        } else if delta > 0.5 {
            scrollDownAccum += delta
            scrollUpAccum = 0
            if scrollDownAccum > 36 { setTabBarMinimized(true) }
        } else if delta < -0.5 {
            scrollUpAccum += -delta
            scrollDownAccum = 0
            if scrollUpAccum > 22 { setTabBarMinimized(false) }
        }
        tabScrollTick &+= 1
    }

    func expandTabBarFromTap() {
        scrollDownAccum = 0
        scrollUpAccum = 0
        beginTabSelectionBlock()
        setTabBarMinimized(false)
        tabScrollTick &+= 1
    }

    var blocksTabSelection: Bool {
        tabBarMinimized || Date() < tabSelectionBlockedUntil
    }

    func consumeTabSelectionBlock() {
        tabSelectionBlockedUntil = .distantPast
    }

    private func beginTabSelectionBlock() {
        tabSelectionBlockGeneration += 1
        let generation = tabSelectionBlockGeneration
        tabSelectionBlockedUntil = Date().addingTimeInterval(0.45)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.45) { [weak self] in
            guard let self, self.tabSelectionBlockGeneration == generation else { return }
            self.tabSelectionBlockedUntil = .distantPast
        }
    }

    private var lastTabScrollOffset: CGFloat = 0
    private var scrollDownAccum: CGFloat = 0
    private var scrollUpAccum: CGFloat = 0
    private var tabSelectionBlockedUntil = Date.distantPast
    private var tabSelectionBlockGeneration = 0

    private func setTabBarMinimized(_ minimized: Bool) {
        guard tabBarMinimized != minimized else { return }
        tabBarMinimized = minimized
        tabScrollTick &+= 1
    }

    func updateNativeDockReserve(tabBarHeight: CGFloat) {
        // tabBarHeight 已是胶囊顶到屏幕底的距离，里面含底部安全区。只再留 8pt 缝，不再叠加安全区。
        let measured = max(0, ceil(tabBarHeight) + 8)
        if abs(measured - nativeDockReserve) > 0.5 {
            nativeDockReserve = measured
        }
        syncNativeDockReserve()
    }

    func updateNativeTabBarFrame(_ frame: CGRect) {
        guard frame.width > 1, frame.height > 1 else { return }
        if abs(frame.minX - nativeTabBarFrame.minX) > 0.5
            || abs(frame.minY - nativeTabBarFrame.minY) > 0.5
            || abs(frame.width - nativeTabBarFrame.width) > 0.5
            || abs(frame.height - nativeTabBarFrame.height) > 0.5 {
            nativeTabBarFrame = frame
        }
    }

    func updateNativeTabSlotFrames(_ frames: [CGRect]) {
        guard frames.count == NativeDockTab.allCases.count || frames.count == 1 else { return }
        let changed = nativeTabSlotFrames.count != frames.count || zip(nativeTabSlotFrames, frames).contains { current, next in
            abs(current.minX - next.minX) > 0.5
                || abs(current.minY - next.minY) > 0.5
                || abs(current.width - next.width) > 0.5
                || abs(current.height - next.height) > 0.5
        }
        if changed { nativeTabSlotFrames = frames }
    }

    func syncNativeDockReserve() {
        let reserve = tabBarHidden ? 0 : nativeDockReserve
        webView?.evaluateJavaScript("window.xtjNativeDockReserve && window.xtjNativeDockReserve(\(Int(reserve)))", completionHandler: nil)
    }

    private static func badgeCount(_ value: Any?) -> Int {
        if let number = value as? Int { return max(0, number) }
        if let number = value as? NSNumber { return max(0, number.intValue) }
        let text = String(describing: value ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if text.isEmpty || text == "0" { return 0 }
        if text.hasSuffix("+") { return 99 }
        return max(0, Int(text) ?? 0)
    }

    func applyKeyboardFrame(_ note: Notification) {
        guard let frame = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect else { return }
        let window = webView?.window
        let localFrame: CGRect
        if let window {
            localFrame = window.convert(frame, from: window.screen.coordinateSpace)
        } else {
            localFrame = frame
        }
        let limit = window?.bounds.maxY ?? UIScreen.main.bounds.maxY
        let overlap = limit - localFrame.minY
        keyboardVisible = overlap > 80 && localFrame.minY < limit - 40
        publishKeyboardOverlap(keyboardVisible ? overlap : 0)
        if keyboardVisible { setTabBarMinimized(false) }
        syncNativeDockReserve()
    }

    private func publishKeyboardOverlap(_ overlap: CGFloat) {
        let value = Int(max(0, overlap).rounded())
        let windowHeight = Int((webView?.window?.bounds.height ?? UIScreen.main.bounds.height).rounded())
        webView?.evaluateJavaScript("window.xtjNativeKeyboard && window.xtjNativeKeyboard(\(value), \(windowHeight))", completionHandler: nil)
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    func requestPhotoPick(inputId: String, multiple: Bool, accept: String, source: String?) {
        guard !inputId.isEmpty else { return }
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
            presentPhotoChooser()
        }
    }

    func presentPhotoChooser() {
        guard let presenter = Self.pickerPresenter() else {
            photoChooserVisible = false
            nativeModalVisible = false
            photoError = "现在打不开选图，请再试一次。"
            return
        }
        var items: [(id: String, title: String, destructive: Bool)] = []
        if photoChooserOffersCamera {
            items.append(("camera", "拍照", false))
        }
        items.append(("library", "照片图库", false))
        if photoChooserOffersFiles {
            items.append(("files", "选取文件", false))
        }
        let source = lastMenuAnchor.flatMap { rect in webView?.convert(rect, to: presenter.view) }
        NativeMediaActions.presentMenu(title: nil, items: items, from: presenter, source: source, onPick: { [weak self] id in
            if id == "camera" { self?.openPhotoSource(camera: true) }
            else if id == "files" { self?.openFileSource() }
            else { self?.openPhotoSource(camera: false) }
        }, onCancel: { [weak self] in
            self?.cancelPhotoChooser()
        })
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
            nativeModalVisible = false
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
                self.nativeModalVisible = false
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
                self.nativeModalVisible = false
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
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        config.userContentController.addUserScript(styleScript)
        config.userContentController.add(context.coordinator, name: "xtjHaptic")
        config.userContentController.add(context.coordinator, name: "xtjStatusBar")
        config.userContentController.add(context.coordinator, name: "xtjPhotoPick")
        config.userContentController.add(context.coordinator, name: "xtjNativeMenu")
        config.userContentController.add(context.coordinator, name: "xtjSaveImage")
        config.userContentController.add(context.coordinator, name: "xtjShare")
        config.userContentController.add(context.coordinator, name: "xtjDockState")
        config.userContentController.add(context.coordinator, name: "xtjTabScroll")
        config.userContentController.add(context.coordinator, name: "xtjNativeConfirm")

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
        webView.isInspectable = true
        #endif
        model.webView = webView
        model.photoPicker.webView = webView
        context.coordinator.followSystemAppearance(on: webView)
        let chatPress = UILongPressGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.handleChatLongPress(_:)))
        chatPress.minimumPressDuration = 0.48
        chatPress.cancelsTouchesInView = false
        chatPress.delegate = context.coordinator
        webView.addGestureRecognizer(chatPress)
        webView.load(URLRequest(url: AppConfig.homeURL))
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, WKDownloadDelegate, UIGestureRecognizerDelegate {
        let model: SiteWebViewModel

        init(model: SiteWebViewModel) {
            self.model = model
        }

        func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer) -> Bool {
            true
        }

        private var appearanceProbe: UIWindow?
        private weak var appearanceWebView: WKWebView?
        private var appearanceTimer: Timer?
        private let appearanceLaunchAt = Date()
        private var appearanceLaunchSettled = false

        func followSystemAppearance(on webView: WKWebView) {
            appearanceWebView = webView
            installAppearanceProbe(from: webView)
            if appearanceTimer == nil {
                appearanceTimer = Timer.scheduledTimer(withTimeInterval: 0.4, repeats: true) { [weak self] _ in
                    guard let self, let webView = self.appearanceWebView else { return }
                    self.applySystemAppearance(on: webView)
                }
            }
            applySystemAppearance(on: webView)
        }

        private func applySystemAppearance(on webView: WKWebView) {
            // 窗口主题跟页面走时，网页仍按手机系统的深浅色计算，系统切换后页面才能跟着变。
            let system = currentSystemStyle()
            if webView.overrideUserInterfaceStyle != system {
                webView.overrideUserInterfaceStyle = system
            }
        }

        private func currentSystemStyle() -> UIUserInterfaceStyle {
            let screen = UIScreen.main.traitCollection.userInterfaceStyle
            // 冷启动最初两秒 UIScreen 可能仍报浅色，这时先跟探针窗口。
            if !appearanceLaunchSettled {
                if Date().timeIntervalSince(appearanceLaunchAt) > 2.5 {
                    appearanceLaunchSettled = true
                } else if let probe = appearanceProbe?.traitCollection.userInterfaceStyle, probe != .unspecified {
                    return probe
                }
            }
            return screen == .unspecified ? .light : screen
        }

        private func installAppearanceProbe(from webView: WKWebView) {
            guard appearanceProbe == nil, let scene = webView.window?.windowScene else { return }
            let probe = UIWindow(windowScene: scene)
            probe.overrideUserInterfaceStyle = .unspecified
            probe.windowLevel = UIWindow.Level.normal - 1
            probe.isUserInteractionEnabled = false
            probe.backgroundColor = .clear
            let controller = SystemAppearanceProbeController()
            controller.onChange = { [weak self] in
                guard let self, let webView = self.appearanceWebView else { return }
                self.applySystemAppearance(on: webView)
            }
            probe.rootViewController = controller
            probe.isHidden = false
            appearanceProbe = probe
        }

        @objc func handleChatLongPress(_ gesture: UILongPressGestureRecognizer) {
            guard gesture.state == .began, let webView = gesture.view as? WKWebView else { return }
            let point = gesture.location(in: webView)
            let script = "window.xtjOpenChatActionsAt && window.xtjOpenChatActionsAt(\(point.x), \(point.y))"
            webView.evaluateJavaScript(script, completionHandler: nil)
        }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            guard Self.isTrusted(message) else { return }
            let body = message.body as? [String: Any]
            switch message.name {
            case "xtjHaptic":
                let kind = body?["kind"] as? String ?? "selection"
                let milestone = (body?["milestone"] as? Bool) ?? false
                DispatchQueue.main.async { NativeHaptics.play(kind: kind, milestone: milestone) }
            case "xtjStatusBar":
                let dark = body?["dark"] as? Bool ?? false
                DispatchQueue.main.async {
                    self.model.statusBarDark = dark
                    self.model.pageThemeReady = true
                }
            case "xtjPhotoPick":
                let inputId = body?["inputId"] as? String ?? ""
                let multiple = (body?["multiple"] as? Bool) ?? false
                let accept = body?["accept"] as? String ?? ""
                let source = body?["source"] as? String
                guard !inputId.isEmpty else { return }
                DispatchQueue.main.async {
                    self.model.lastMenuAnchor = Self.anchorRect(body)
                    self.model.requestPhotoPick(inputId: inputId, multiple: multiple, accept: accept, source: source)
                }
            case "xtjNativeMenu":
                DispatchQueue.main.async { self.presentNativeMenu(body) }
            case "xtjSaveImage":
                DispatchQueue.main.async { self.saveImage(body) }
            case "xtjShare":
                DispatchQueue.main.async { self.share(body) }
            case "xtjDockState":
                DispatchQueue.main.async { self.model.applyDockState(body) }
            case "xtjTabScroll":
                DispatchQueue.main.async { self.model.applyTabScroll(body) }
            case "xtjNativeConfirm":
                DispatchQueue.main.async { self.presentNativeConfirm(body) }
            default:
                break
            }
        }

        private func presentNativeMenu(_ body: [String: Any]?) {
            let rawItems = body?["items"] as? [[String: Any]] ?? []
            let items = rawItems.compactMap { item -> (id: String, title: String, destructive: Bool)? in
                guard let id = item["id"] as? String, let title = item["title"] as? String else { return nil }
                return (id, title, (item["destructive"] as? Bool) ?? false)
            }
            guard !items.isEmpty else { return }
            DispatchQueue.main.async { [weak self] in
                let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
                let window = scenes.flatMap(\.windows).first { $0.isKeyWindow } ?? scenes.first?.windows.first
                guard var presenter = window?.rootViewController else { return }
                while let next = presenter.presentedViewController, !(next is UIAlertController) {
                    presenter = next
                }
                if presenter.presentedViewController is UIAlertController { return }
                let source = Self.menuSourceRect(body, in: presenter.view, webView: self?.model.webView)
                NativeMediaActions.presentMenu(title: body?["title"] as? String, items: items, from: presenter, source: source, onPick: { id in
                    let safe = id.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "'", with: "\\'")
                    self?.model.webView?.evaluateJavaScript("window.xtjNativeMenuPick && window.xtjNativeMenuPick('\(safe)')", completionHandler: nil)
                }, onCancel: {
                    self?.model.webView?.evaluateJavaScript("window.xtjNativeMenuCancel && window.xtjNativeMenuCancel()", completionHandler: nil)
                })
            }
        }

        private static func anchorRect(_ body: [String: Any]?) -> CGRect? {
            guard let anchor = body?["anchor"] as? [String: Any] else { return nil }
            let x = CGFloat((anchor["x"] as? NSNumber)?.doubleValue ?? 0)
            let y = CGFloat((anchor["y"] as? NSNumber)?.doubleValue ?? 0)
            let width = max(1, CGFloat((anchor["width"] as? NSNumber)?.doubleValue ?? 36))
            let height = max(1, CGFloat((anchor["height"] as? NSNumber)?.doubleValue ?? 36))
            return CGRect(x: x, y: y, width: width, height: height)
        }

        private static func menuSourceRect(_ body: [String: Any]?, in host: UIView?, webView: WKWebView?) -> CGRect? {
            guard let host, let webView, let inWeb = anchorRect(body) else { return nil }
            return webView.convert(inWeb, to: host)
        }

        private func presentNativeConfirm(_ body: [String: Any]?) {
            let title = body?["title"] as? String ?? "确认操作"
            let message = body?["message"] as? String ?? ""
            let okText = body?["okText"] as? String ?? "确认"
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            let window = scenes.flatMap(\.windows).first { $0.isKeyWindow } ?? scenes.first?.windows.first
            guard var presenter = window?.rootViewController else { return }
            while let next = presenter.presentedViewController { presenter = next }
            let alert = UIAlertController(title: title, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "取消", style: .cancel) { [weak self] _ in
                self?.model.webView?.evaluateJavaScript("window.xtjNativeConfirmDone && window.xtjNativeConfirmDone(false)", completionHandler: nil)
            })
            alert.addAction(UIAlertAction(title: okText, style: .destructive) { [weak self] _ in
                self?.model.webView?.evaluateJavaScript("window.xtjNativeConfirmDone && window.xtjNativeConfirmDone(true)", completionHandler: nil)
            })
            presenter.present(alert, animated: true)
        }

        private func saveImage(_ body: [String: Any]?) {
            if let base64 = body?["data"] as? String, let data = Data(base64Encoded: base64) {
                NativeMediaActions.saveImageData(data) { [weak self] ok, message in
                    self?.finishSave(ok: ok, message: message)
                }
                return
            }
            if let urlString = body?["url"] as? String, let url = URL(string: urlString) {
                if url.scheme?.lowercased() == "blob" || url.scheme?.lowercased() == "data" {
                    finishSave(ok: false, message: "图片下载失败，请重试。")
                    return
                }
                URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
                    guard let data else {
                        DispatchQueue.main.async { self?.finishSave(ok: false, message: "图片下载失败，请重试。") }
                        return
                    }
                    NativeMediaActions.saveImageData(data) { ok, message in
                        self?.finishSave(ok: ok, message: message)
                    }
                }.resume()
                return
            }
            finishSave(ok: false, message: "没有可保存的图片。")
        }

        private func finishSave(ok: Bool, message: String) {
            model.toastMessage = message
            let flag = ok ? "true" : "false"
            model.webView?.evaluateJavaScript("window.xtjNativeSaveDone && window.xtjNativeSaveDone(\(flag))", completionHandler: nil)
        }

        private func share(_ body: [String: Any]?) {
            guard let presenter = SiteWebViewModel.topViewController() else { return }
            let text = (body?["text"] as? String) ?? ""
            let urlString = (body?["url"] as? String) ?? ""
            var items: [Any] = []
            if let url = URL(string: urlString), !urlString.isEmpty {
                items.append(url.absoluteString)
            } else if !text.isEmpty {
                items.append(text)
            }
            guard !items.isEmpty else { return }
            NativeMediaActions.presentShare(items: items, from: presenter)
        }

        private static func isTrusted(_ message: WKScriptMessage) -> Bool {
            guard message.frameInfo.isMainFrame else { return false }
            let origin = message.frameInfo.securityOrigin
            return AppConfig.isTrustedBridgeHost(origin.host, scheme: origin.protocol)
        }

        func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
            DispatchQueue.main.async {
                self.model.isLoading = true
                self.model.errorMessage = nil
            }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            followSystemAppearance(on: webView)
            webView.evaluateJavaScript(AppConfig.nativeStyleInjectionScript(), completionHandler: nil)
            webView.evaluateJavaScript(AppConfig.nativeBridgeInjectionScript(), completionHandler: nil)
            DispatchQueue.main.async {
                self.model.isLoading = false
                self.model.hasLoadedOnce = true
                self.model.errorMessage = nil
                self.model.syncNativeDockReserve()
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

        func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
            download.delegate = self
        }

        func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
            download.delegate = self
        }

        func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
            let dest = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + "-" + suggestedFilename)
            downloadDestinations[ObjectIdentifier(download)] = dest
            completionHandler(dest)
        }

        func downloadDidFinish(_ download: WKDownload) {
            let dest = downloadDestinations.removeValue(forKey: ObjectIdentifier(download))
            guard let dest, let data = try? Data(contentsOf: dest), UIImage(data: data) != nil else { return }
            NativeMediaActions.saveImageData(data) { [weak self] _, message in
                self?.model.toastMessage = message
            }
        }

        private var downloadDestinations: [ObjectIdentifier: URL] = [:]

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
                presenter.present(alert, animated: true)
            }
        }
    }
}

private final class SystemAppearanceProbeController: UIViewController {
    var onChange: (() -> Void)?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .clear
        view.isUserInteractionEnabled = false
    }

    override func traitCollectionDidChange(_ previousTraitCollection: UITraitCollection?) {
        super.traitCollectionDidChange(previousTraitCollection)
        guard previousTraitCollection?.userInterfaceStyle != traitCollection.userInterfaceStyle else { return }
        onChange?()
    }
}
