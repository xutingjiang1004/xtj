import SwiftUI
import UIKit
import WebKit

struct DockIconOverlay: UIViewRepresentable {
    @ObservedObject var model: SiteWebViewModel

    func makeCoordinator() -> Coordinator {
        Coordinator(model: model)
    }

    func makeUIView(context: Context) -> DockOverlayHitView {
        let container = DockOverlayHitView()
        container.backgroundColor = .clear
        container.isOpaque = false
        container.isUserInteractionEnabled = false

        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = false
        config.websiteDataStore = .nonPersistent()
        config.userContentController.add(context.coordinator, name: "xtjDockOverlay")

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
        webView.isUserInteractionEnabled = false
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.navigationDelegate = context.coordinator
        #if DEBUG
        webView.isInspectable = true
        #endif
        container.webView = webView
        container.addSubview(webView)
        webView.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            webView.leadingAnchor.constraint(equalTo: container.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: container.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: container.bottomAnchor),
            webView.heightAnchor.constraint(equalToConstant: 220)
        ])
        context.coordinator.webView = webView
        model.dockOverlayWebView = webView
        webView.loadHTMLString(AppConfig.dockOverlayHTML(), baseURL: AppConfig.homeURL)
        return container
    }

    func updateUIView(_ uiView: DockOverlayHitView, context: Context) {
        context.coordinator.model = model
        uiView.hitRect = model.dockOverlayHitRect
        context.coordinator.apply(model: model)
    }

    final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
        var model: SiteWebViewModel
        weak var webView: WKWebView?
        private var ready = false

        init(model: SiteWebViewModel) {
            self.model = model
        }

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.name == "xtjDockOverlay" else { return }
            let body = message.body as? [String: Any]
            let kind = body?["kind"] as? String ?? ""
            DispatchQueue.main.async {
                if kind == "ready" {
                    self.ready = true
                    self.model.dockOverlayReady = true
                    self.apply(model: self.model)
                } else if kind == "rect" {
                    let left = CGFloat((body?["left"] as? NSNumber)?.doubleValue ?? 0)
                    let top = CGFloat((body?["top"] as? NSNumber)?.doubleValue ?? 0)
                    let width = CGFloat((body?["width"] as? NSNumber)?.doubleValue ?? 0)
                    let height = CGFloat((body?["height"] as? NSNumber)?.doubleValue ?? 0)
                    self.model.dockOverlayHitRect = CGRect(x: left, y: top, width: width, height: height).insetBy(dx: -8, dy: -18)
                } else if kind == "select", let tabRaw = body?["tab"] as? String, let tab = NativeDockTab(rawValue: tabRaw) {
                    self.model.selectTabFromNative(tab)
                }
            }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            apply(model: model)
        }

        func apply(model: SiteWebViewModel) {
            guard ready || webView?.url != nil else { return }
            let frame = model.nativeTabBarFrame
            let theme = model.statusBarDark ? "dark" : "light"
            let screenHeight = webView?.window?.bounds.height ?? 874
            let slots = slotScript(model: model)
            let minimized = model.nativeTabSlotFrames.count == 1 ? "true" : "false"
            let script = """
            window.xtjDockOverlayApply && window.xtjDockOverlayApply({
              tab: '\(model.selectedTab.rawValue)',
              chatBadge: \(model.chatBadgeCount),
              profileBadge: \(model.profileBadgeCount),
              theme: '\(theme)',
              left: \(Int(frame.minX.rounded())),
              width: \(Int(frame.width.rounded())),
              bottom: \(Int((screenHeight - frame.maxY).rounded())),
              height: \(Int(frame.height.rounded())),
              minimized: \(minimized),
              shrunk: \(model.tabBarMinimized ? "true" : "false"),
              slots: \(slots)
            })
            """
            webView?.evaluateJavaScript(script, completionHandler: nil)
        }

        private func slotScript(model: SiteWebViewModel) -> String {
            guard let webView, let window = webView.window else { return "[]" }
            let frames = model.nativeTabSlotFrames
            if frames.count == 1, let windowFrame = frames.first {
                let local = webView.convert(windowFrame, from: window)
                return "[{tab:'\(model.selectedTab.rawValue)',left:\(local.minX),top:\(local.minY),width:\(local.width),height:\(local.height)}]"
            }
            guard frames.count == NativeDockTab.allCases.count else { return "[]" }
            let tabs = NativeDockTab.allCases
            let items = frames.enumerated().map { index, windowFrame -> String in
                let local = webView.convert(windowFrame, from: window)
                return "{tab:'\(tabs[index].rawValue)',left:\(local.minX),top:\(local.minY),width:\(local.width),height:\(local.height)}"
            }
            return "[\(items.joined(separator: ","))]"
        }
    }
}

final class DockOverlayHitView: UIView {
    weak var webView: WKWebView?
    var hitRect: CGRect = .zero

    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        // 图标只负责显示。左右拖动、点按和缩小后的单颗胶囊都交给系统标签栏。
        nil
    }
}
