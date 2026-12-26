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

    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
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
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        tabs.view.frame = view.bounds
        (view as? TabBarPassThroughView)?.tabBar = tabs.tabBar
        let tabFrame = tabs.tabBar.convert(tabs.tabBar.bounds, to: view)
        let occupied = max(tabs.tabBar.bounds.height, view.bounds.maxY - tabFrame.minY)
        coordinator?.model.updateNativeDockReserve(tabBarHeight: occupied)
    }

    func apply(model: SiteWebViewModel) {
        tabs.coordinator = coordinator
        tabs.apply(model: model)
        (view as? TabBarPassThroughView)?.tabBar = tabs.tabBar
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
        clearChrome()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        clearChrome()
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        delegate = coordinator
        clearChrome()
    }

    func apply(model: SiteWebViewModel) {
        delegate = coordinator
        if let index = NativeDockTab.allCases.firstIndex(of: model.selectedTab), selectedIndex != index {
            selectedIndex = index
        }
        if let items = tabBar.items, items.count == NativeDockTab.allCases.count {
            items[1].badgeValue = badgeText(model.chatBadgeCount)
            items[4].badgeValue = badgeText(model.profileBadgeCount)
        }
        clearChrome()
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
