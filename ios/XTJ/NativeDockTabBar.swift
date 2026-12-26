import SwiftUI
import UIKit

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
            model.selectTabFromNative(NativeDockTab.allCases[index])
            return true
        }
    }
}

final class TabBarPassThroughView: UIView {
    weak var tabBar: UITabBar?

    var passThroughAllHits = false

    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        if passThroughAllHits { return nil }
        guard let tabBar, !tabBar.isHidden, tabBar.alpha > 0.01 else { return nil }
        let pointInTabBar = convert(point, to: tabBar)
        guard tabBar.point(inside: pointInTabBar, with: event) else { return nil }
        return tabBar.hitTest(pointInTabBar, with: event)
    }
}

final class NativeTabContainerController: UIViewController {
    weak var coordinator: NativeDockTabBar.Coordinator?
    private let tabs = NativeTabHostController()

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
        (view as? TabBarPassThroughView)?.tabBar = tabs.tabBar
        (view as? TabBarPassThroughView)?.passThroughAllHits = coordinator?.model.dockOverlayReady == true
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        tabs.view.frame = view.bounds
        (view as? TabBarPassThroughView)?.tabBar = tabs.tabBar
        (view as? TabBarPassThroughView)?.passThroughAllHits = coordinator?.model.dockOverlayReady == true
        let tabFrame = tabs.visibleCapsuleFrame(in: view)
        let occupied = max(tabFrame.height, view.bounds.maxY - tabFrame.minY)
        coordinator?.model.updateNativeDockReserve(tabBarHeight: occupied)
        coordinator?.model.updateNativeTabBarFrame(tabFrame)
        let slotFrames = tabs.tabSlotFrames(in: view).map { view.convert($0, to: view.window) }
        coordinator?.model.updateNativeTabSlotFrames(slotFrames)
    }

    func apply(model: SiteWebViewModel) {
        tabs.coordinator = coordinator
        tabs.apply(model: model)
        (view as? TabBarPassThroughView)?.tabBar = tabs.tabBar
        (view as? TabBarPassThroughView)?.passThroughAllHits = model.dockOverlayReady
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
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        hideSystemIcons()
        clearChrome()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        delegate = coordinator
        hideSystemIcons()
        clearChrome()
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
