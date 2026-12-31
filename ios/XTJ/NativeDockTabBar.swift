import SwiftUI
import UIKit
import WebKit

enum NativeDockTab: String, CaseIterable, Identifiable, Hashable {
    case posts
    case chat
    case aiChat = "ai-chat"
    case photos = "ai"
    case profile

    var id: String { rawValue }

    var title: String {
        switch self {
        case .posts: return "帖子"
        case .chat: return "聊天"
        case .aiChat: return "小猫AI"
        case .photos: return "照片墙"
        case .profile: return "我的"
        }
    }

    var systemImage: String {
        switch self {
        case .posts: return "square.and.pencil"
        case .chat: return "bubble.left.and.bubble.right"
        case .aiChat: return "cat"
        case .photos: return "photo.on.rectangle.angled"
        case .profile: return "person"
        }
    }
}

enum TabBarMinimizeMotion {
    static func apply(to view: UIView, minimized: Bool, animated: Bool) {
        let scale: CGFloat = minimized ? 0.84 : 1
        let height = max(view.bounds.height, 1)
        let dy = height * (1 - scale) / 2 + (minimized ? 8 : 0)
        let transform = CGAffineTransform(translationX: 0, y: dy).scaledBy(x: scale, y: scale)
        let changes = { view.transform = transform }
        if animated, view.window != nil {
            UIView.animate(
                withDuration: 0.42,
                delay: 0,
                usingSpringWithDamping: 0.84,
                initialSpringVelocity: 0.2,
                options: [.allowUserInteraction, .beginFromCurrentState],
                animations: changes
            )
        } else {
            changes()
        }
    }
}

struct NativeDockTabBar: UIViewControllerRepresentable {
    @ObservedObject var model: SiteWebViewModel

    func makeCoordinator() -> Coordinator {
        Coordinator(model: model)
    }

    func makeUIViewController(context: Context) -> NativeTabContainerController {
        let controller = NativeTabContainerController()
        controller.coordinator = context.coordinator
        return controller
    }

    func updateUIViewController(_ controller: NativeTabContainerController, context: Context) {
        context.coordinator.model = model
        _ = model.tabScrollTick
        controller.apply(model: model)
    }

    final class Coordinator: NSObject, UITabBarControllerDelegate {
        var model: SiteWebViewModel

        init(model: SiteWebViewModel) {
            self.model = model
        }

        func tabBarController(_ tabBarController: UITabBarController, shouldSelect viewController: UIViewController) -> Bool {
            guard let index = tabBarController.viewControllers?.firstIndex(of: viewController),
                  NativeDockTab.allCases.indices.contains(index) else { return true }
            if model.blocksTabSelection {
                if model.tabBarMinimized {
                    model.expandTabBarFromTap()
                } else {
                    model.consumeTabSelectionBlock()
                }
                if let current = NativeDockTab.allCases.firstIndex(of: model.selectedTab) {
                    tabBarController.selectedIndex = current
                }
                return false
            }
            model.selectTabFromNative(NativeDockTab.allCases[index])
            return true
        }
    }
}

final class TabBarPassThroughView: UIView {
    weak var tabBar: UITabBar?
    var capsuleFrame: CGRect = .zero
    var minimized = false
    var passThroughAllHits = false

    func hitCapsule() -> CGRect {
        guard capsuleFrame.width > 8 else {
            return CGRect(x: 0, y: bounds.maxY - 130, width: bounds.width, height: 130)
        }
        if !minimized {
            return capsuleFrame.insetBy(dx: -12, dy: -16)
        }
        let scale: CGFloat = 0.84
        let dy = capsuleFrame.height * (1 - scale) / 2 + 8
        let visual = CGRect(
            x: capsuleFrame.midX - capsuleFrame.width * scale / 2,
            y: capsuleFrame.midY - capsuleFrame.height * scale / 2 + dy,
            width: capsuleFrame.width * scale,
            height: capsuleFrame.height * scale
        )
        return visual.insetBy(dx: -18, dy: -24)
    }

    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        if passThroughAllHits { return nil }
        guard let tabBar, !tabBar.isHidden, tabBar.alpha > 0.01 else { return nil }
        let capsule = hitCapsule()
        guard point.y >= bounds.maxY - 160, capsule.contains(point) else { return nil }
        if minimized { return self }
        let pointInTabBar = convert(point, to: tabBar)
        return tabBar.hitTest(pointInTabBar, with: event) ?? tabBar
    }
}

final class NativeTabContainerController: UIViewController {
    weak var coordinator: NativeDockTabBar.Coordinator?
    private let tabs = NativeTabHostController()
    private var lensLink: CADisplayLink?
    private var lastLensFrame = CGRect.null

    override func loadView() {
        view = TabBarPassThroughView()
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .clear
        view.isOpaque = false
        tabs.coordinator = coordinator
        addChild(tabs)
        tabs.view.frame = view.bounds
        tabs.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(tabs.view)
        tabs.didMove(toParent: self)
        let stage = UIView()
        stage.backgroundColor = .clear
        stage.isOpaque = false
        stage.isUserInteractionEnabled = false
        stage.clipsToBounds = false
        view.addSubview(stage)
        coordinator?.model.dockOverlayStage = stage
        (view as? TabBarPassThroughView)?.tabBar = tabs.tabBar
        (view as? TabBarPassThroughView)?.passThroughAllHits = false
        let drag = UIPanGestureRecognizer(target: self, action: #selector(handleTabDrag(_:)))
        drag.maximumNumberOfTouches = 1
        // Leave ordinary presses with the system tab bar so the liquid-glass
        // lens can lift, follow the finger, and refract the page underneath.
        drag.cancelsTouchesInView = true
        drag.delegate = self
        view.addGestureRecognizer(drag)
        let tap = UITapGestureRecognizer(target: self, action: #selector(handleTabTap(_:)))
        tap.cancelsTouchesInView = true
        tap.delegate = self
        view.addGestureRecognizer(tap)
        startLensTracking()
    }

    deinit {
        lensLink?.invalidate()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        startLensTracking()
        syncLensTint()
    }

    override func viewWillDisappear(_ animated: Bool) {
        super.viewWillDisappear(animated)
        lensLink?.invalidate()
        lensLink = nil
    }

    private func startLensTracking() {
        guard lensLink == nil else { return }
        let link = CADisplayLink(target: self, selector: #selector(syncLensTint))
        link.add(to: .main, forMode: .common)
        lensLink = link
    }

    @objc private func syncLensTint() {
        guard let model = coordinator?.model, let webView = model.dockOverlayWebView else { return }
        let windowFrame = currentLensWindowFrame() ?? fallbackLensWindowFrame()
        guard windowFrame.width > 8, windowFrame.height > 8 else { return }
        if model.dockOverlayLifted != model.dockOverlayDragging {
            model.attachDockOverlay(under: tabs.tabBar, lifted: model.dockOverlayDragging)
            lastLensFrame = .null
        }
        let local = webView.convert(windowFrame, from: nil)
        if abs(local.minX - lastLensFrame.minX) < 0.2,
           abs(local.minY - lastLensFrame.minY) < 0.2,
           abs(local.width - lastLensFrame.width) < 0.2,
           abs(local.height - lastLensFrame.height) < 0.2 {
            return
        }
        lastLensFrame = local
        let lifted = windowFrame.width > 84 || windowFrame.height > 58
        let script = String(
            format: "window.xtjDockOverlayLens && window.xtjDockOverlayLens({left:%.2f,top:%.2f,width:%.2f,height:%.2f,lifted:%@})",
            local.minX, local.minY, local.width, local.height, lifted ? "true" : "false"
        )
        webView.evaluateJavaScript(script, completionHandler: nil)
    }

    private func currentLensWindowFrame() -> CGRect? {
        guard let lens = findLiquidLens(in: tabs.tabBar) else { return nil }
        let layer = lens.layer.presentation() ?? lens.layer
        guard let windowLayer = lens.window?.layer else {
            return lens.convert(lens.bounds, to: nil)
        }
        let frame = layer.convert(layer.bounds, to: windowLayer)
        guard frame.width > 8, frame.height > 8 else { return nil }
        return frame
    }

    private func fallbackLensWindowFrame() -> CGRect {
        let slots = tabs.tabSlotFrames(in: view)
        let index = tabs.selectedIndex
        if slots.indices.contains(index) {
            return view.convert(slots[index], to: nil)
        }
        return .zero
    }

    private func findLiquidLens(in node: UIView) -> UIView? {
        let name = String(describing: type(of: node))
        if name.contains("LiquidLens") { return node }
        for subview in node.subviews {
            if let found = findLiquidLens(in: subview) { return found }
        }
        return nil
    }

    @objc private func handleTabTap(_ tap: UITapGestureRecognizer) {
        guard coordinator?.model.tabBarMinimized == true || coordinator?.model.blocksTabSelection == true else { return }
        coordinator?.model.expandTabBarFromTap()
    }

    @objc private func handleTabDrag(_ pan: UIPanGestureRecognizer) {
        let point = pan.location(in: view)
        switch pan.state {
        case .began:
            if coordinator?.model.tabBarMinimized == true {
                coordinator?.model.expandTabBarFromTap()
            }
            coordinator?.model.dockOverlayDragging = true
            lastLensFrame = .null
            coordinator?.model.attachDockOverlay(under: tabs.tabBar, lifted: true)
            selectDraggedTab(at: point, haptic: false)
        case .changed:
            selectDraggedTab(at: point, haptic: true)
        case .ended, .cancelled:
            selectDraggedTab(at: point, haptic: false)
            coordinator?.model.dockOverlayDragging = false
            lastLensFrame = .null
            coordinator?.model.attachDockOverlay(under: tabs.tabBar, lifted: false)
        default:
            break
        }
    }

    private func selectDraggedTab(at point: CGPoint, haptic: Bool) {
        let slots = dragSlotFrames()
        guard slots.count == NativeDockTab.allCases.count else { return }
        var index = 0
        var best = CGFloat.greatestFiniteMagnitude
        for (slotIndex, slot) in slots.enumerated() {
            let distance = abs(slot.midX - point.x)
            if distance < best {
                best = distance
                index = slotIndex
            }
        }
        guard tabs.selectedIndex != index else { return }
        tabs.selectedIndex = index
        coordinator?.model.selectTabFromNative(NativeDockTab.allCases[index])
        if haptic { NativeHaptics.play(kind: "selection", milestone: false) }
    }

    private func dragSlotFrames() -> [CGRect] {
        let slots = tabs.tabSlotFrames(in: view)
        if slots.count == NativeDockTab.allCases.count { return slots }
        let capsule = (view as? TabBarPassThroughView)?.capsuleFrame ?? .zero
        guard capsule.width > 40 else { return slots }
        let width = capsule.width / CGFloat(NativeDockTab.allCases.count)
        return NativeDockTab.allCases.indices.map { index in
            CGRect(x: capsule.minX + CGFloat(index) * width, y: capsule.minY, width: width, height: capsule.height)
        }
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        tabs.view.frame = view.bounds
        if let stage = coordinator?.model.dockOverlayStage {
            stage.frame = CGRect(x: 0, y: view.bounds.maxY - 220, width: view.bounds.width, height: 220)
            view.bringSubviewToFront(stage)
        }
        (view as? TabBarPassThroughView)?.tabBar = tabs.tabBar
        (view as? TabBarPassThroughView)?.passThroughAllHits = false
        (view as? TabBarPassThroughView)?.minimized = coordinator?.model.tabBarMinimized == true
        tabs.tabBar.isUserInteractionEnabled = coordinator?.model.tabBarMinimized != true
        let savedTransform = tabs.tabBar.transform
        tabs.tabBar.transform = .identity
        let tabFrame = tabs.visibleCapsuleFrame(in: view)
        (view as? TabBarPassThroughView)?.capsuleFrame = tabFrame
        let occupied = max(tabFrame.height, view.bounds.maxY - tabFrame.minY)
        coordinator?.model.updateNativeDockReserve(tabBarHeight: occupied)
        coordinator?.model.updateNativeTabBarFrame(tabFrame)
        coordinator?.model.syncNativeDockReserve()
        let slotFrames = tabs.tabSlotFrames(in: view).map { view.convert($0, to: view.window) }
        coordinator?.model.updateNativeTabSlotFrames(slotFrames)
        tabs.tabBar.transform = savedTransform
        if let model = coordinator?.model {
            TabBarMinimizeMotion.apply(to: tabs.tabBar, minimized: model.tabBarMinimized, animated: false)
        }
    }

    func apply(model: SiteWebViewModel) {
        tabs.coordinator = coordinator
        tabs.apply(model: model)
        (view as? TabBarPassThroughView)?.tabBar = tabs.tabBar
        (view as? TabBarPassThroughView)?.passThroughAllHits = false
        (view as? TabBarPassThroughView)?.minimized = model.tabBarMinimized
        tabs.tabBar.isUserInteractionEnabled = !model.tabBarMinimized
        TabBarMinimizeMotion.apply(to: tabs.tabBar, minimized: model.tabBarMinimized, animated: true)
    }
}

extension NativeTabContainerController: UIGestureRecognizerDelegate {
    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        guard gestureRecognizer is UITapGestureRecognizer else { return true }
        guard coordinator?.model.tabBarMinimized == true else { return false }
        let capsule = (view as? TabBarPassThroughView)?.hitCapsule() ?? .zero
        let point = touch.location(in: view)
        return capsule.width > 8 && capsule.contains(point)
    }

    func gestureRecognizerShouldBegin(_ gestureRecognizer: UIGestureRecognizer) -> Bool {
        guard let pan = gestureRecognizer as? UIPanGestureRecognizer else { return true }
        // The system tab bar draws the lifted refraction lens only while it owns
        // the touch. Take the drag ourselves only after the capsule has shrunk.
        guard coordinator?.model.tabBarMinimized == true else { return false }
        let capsule = (view as? TabBarPassThroughView)?.hitCapsule() ?? .zero
        let current = pan.location(in: view)
        let translation = pan.translation(in: view)
        let start = CGPoint(x: current.x - translation.x, y: current.y - translation.y)
        guard capsule.width > 8, capsule.insetBy(dx: -6, dy: -6).contains(start) else { return false }
        let velocity = pan.velocity(in: view)
        if abs(translation.x) > 6 || abs(translation.y) > 6 {
            return abs(translation.x) >= abs(translation.y)
        }
        return abs(velocity.x) > abs(velocity.y)
    }
}

final class NativeTabHostController: UITabBarController {
    weak var coordinator: NativeDockTabBar.Coordinator?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .clear
        view.isOpaque = false
        delegate = coordinator
        tabBarMinimizeBehavior = .never
        viewControllers = NativeDockTab.allCases.enumerated().map { index, tab in
            let controller = UIViewController()
            controller.view.backgroundColor = .clear
            controller.view.isOpaque = false
            controller.view.isUserInteractionEnabled = false
            controller.tabBarItem = UITabBarItem(
                title: tab.title,
                image: UIImage(systemName: tab.systemImage),
                tag: index
            )
            return controller
        }
        hideSystemIcons()
        clearChrome()
        coordinator?.model.attachDockOverlay(under: tabBar, lifted: coordinator?.model.dockOverlayLifted == true)
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        hideSystemIcons()
        clearChrome()
        coordinator?.model.attachDockOverlay(under: tabBar, lifted: coordinator?.model.dockOverlayLifted == true)
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        delegate = coordinator
        hideSystemIcons()
        clearChrome()
        coordinator?.model.attachDockOverlay(under: tabBar, lifted: coordinator?.model.dockOverlayLifted == true)
    }

    func apply(model: SiteWebViewModel) {
        delegate = coordinator
        if let index = NativeDockTab.allCases.firstIndex(of: model.selectedTab), selectedIndex != index {
            selectedIndex = index
        }
        if let items = tabBar.items, items.count == NativeDockTab.allCases.count {
            items[1].badgeValue = model.dockOverlayReady ? nil : badgeText(model.chatBadgeCount)
            items[4].badgeValue = model.dockOverlayReady ? nil : badgeText(model.profileBadgeCount)
        }
        hideSystemIcons()
        clearChrome()
        model.attachDockOverlay(under: tabBar, lifted: model.dockOverlayLifted)
    }

    private func hideSystemIcons() {
        let appearance = tabBar.standardAppearance.copy()
        let clear = UIColor.clear
        let item = UITabBarItemAppearance()
        item.normal.iconColor = clear
        item.selected.iconColor = clear
        item.normal.titleTextAttributes = [.foregroundColor: clear]
        item.selected.titleTextAttributes = [.foregroundColor: clear]
        appearance.stackedLayoutAppearance = item
        appearance.inlineLayoutAppearance = item
        appearance.compactInlineLayoutAppearance = item
        tabBar.standardAppearance = appearance
        tabBar.scrollEdgeAppearance = appearance
        let blank = UIGraphicsImageRenderer(size: CGSize(width: 24, height: 24)).image { _ in }
        tabBar.items?.forEach { tabItem in
            tabItem.image = blank
            tabItem.selectedImage = blank
        }
        hideTabButtonChrome(tabBar)
        tabBar.subviews.forEach { hideLabelsAndImages($0) }
    }

    func visibleCapsuleFrame(in view: UIView) -> CGRect {
        let slots = tabSlotFrames(in: view)
        if slots.count == NativeDockTab.allCases.count {
            let union = slots.reduce(CGRect.null) { $0.union($1) }
            return union.insetBy(dx: -10, dy: -6)
        }
        return tabBar.convert(tabBar.bounds, to: view)
    }

    func tabSlotFrames(in view: UIView) -> [CGRect] {
        var frames: [CGRect] = []
        collectTabButtonFrames(tabBar, into: view, frames: &frames)
        let unique = frames
            .filter { $0.width > 8 && $0.height > 8 }
            .sorted { $0.minX < $1.minX }
        var deduped: [CGRect] = []
        for frame in unique {
            if let last = deduped.last, abs(last.midX - frame.midX) < 8 {
                if frame.width * frame.height > last.width * last.height {
                    deduped[deduped.count - 1] = frame
                }
            } else {
                deduped.append(frame)
            }
        }
        return deduped
    }

    private func collectTabButtonFrames(_ node: UIView, into view: UIView, frames: inout [CGRect]) {
        let name = String(describing: type(of: node))
        if name.contains("TabBarButton") || name.contains("TabButton") {
            frames.append(node.convert(node.bounds, to: view))
            return
        }
        node.subviews.forEach { collectTabButtonFrames($0, into: view, frames: &frames) }
    }

    private func hideTabButtonChrome(_ node: UIView) {
        let name = String(describing: type(of: node))
        if name.contains("TabBarButton") || name.contains("TabButton") || name.contains("TabButton") {
            hideLabelsAndImages(node)
        }
        node.subviews.forEach { hideTabButtonChrome($0) }
    }

    private func hideLabelsAndImages(_ node: UIView) {
        if node is DockOverlayHitView || node is WKWebView { return }
        if node is UIImageView || node is UILabel {
            node.alpha = 0
            node.isHidden = true
            return
        }
        node.subviews.forEach { hideLabelsAndImages($0) }
    }

    private func clearChrome() {
        view.backgroundColor = .clear
        view.isOpaque = false
        for subview in view.subviews where subview !== tabBar {
            subview.backgroundColor = .clear
            subview.isOpaque = false
            subview.isUserInteractionEnabled = false
        }
        selectedViewController?.view.backgroundColor = .clear
        selectedViewController?.view.isOpaque = false
        selectedViewController?.view.isUserInteractionEnabled = false
    }

    private func badgeText(_ count: Int) -> String? {
        if count <= 0 { return nil }
        return count > 99 ? "99+" : String(count)
    }
}
