import Photos
import UIKit
import WebKit

enum NativeMediaActions {
    static func saveImageData(_ data: Data, completion: @escaping (Bool, String) -> Void) {
        PHPhotoLibrary.requestAuthorization(for: .addOnly) { status in
            guard status == .authorized || status == .limited else {
                DispatchQueue.main.async { completion(false, "没有相册写入权限，请在设置里打开。") }
                return
            }
            PHPhotoLibrary.shared().performChanges({
                let request = PHAssetCreationRequest.forAsset()
                request.addResource(with: .photo, data: data, options: nil)
            }, completionHandler: { ok, _ in
                DispatchQueue.main.async {
                    completion(ok, ok ? "已保存到相册" : "保存失败，请重试。")
                }
            })
        }
    }

    static func presentShare(items: [Any], from presenter: UIViewController) {
        let activity = UIActivityViewController(activityItems: items, applicationActivities: nil)
        if let popover = activity.popoverPresentationController {
            popover.sourceView = presenter.view
            popover.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 1, height: 1)
        }
        presenter.present(activity, animated: true)
    }

    static func presentMenu(title: String?, items: [(id: String, title: String, destructive: Bool)], from presenter: UIViewController, source: CGRect?, onPick: @escaping (String) -> Void, onCancel: (() -> Void)? = nil) {
        NativeCompactMenu.shared.present(
            title: title,
            items: items,
            from: presenter,
            source: source,
            onPick: onPick,
            onCancel: onCancel
        )
    }
}

/// iOS 27 局部菜单：贴着按钮弹出，不是铺满屏幕的动作菜单。
final class NativeCompactMenu: NSObject {
    static let shared = NativeCompactMenu()

    private var anchorButton: UIButton?
    private var onCancel: (() -> Void)?
    private var picked = false

    func present(
        title: String?,
        items: [(id: String, title: String, destructive: Bool)],
        from presenter: UIViewController,
        source: CGRect?,
        onPick: @escaping (String) -> Void,
        onCancel: (() -> Void)?
    ) {
        dismissAnchor()
        picked = false
        self.onCancel = onCancel

        let host = presenter.view ?? presenter.viewIfLoaded
        guard let host else { return }
        let anchor = source ?? CGRect(x: host.bounds.midX - 18, y: host.bounds.midY - 18, width: 36, height: 36)
        let button = UIButton(type: .custom)
        button.frame = anchor.integral
        button.backgroundColor = .clear
        button.showsMenuAsPrimaryAction = true
        button.menu = UIMenu(
            title: title ?? "",
            children: items.map { item in
                UIAction(
                    title: item.title,
                    image: UIImage(systemName: Self.symbol(for: item)),
                    attributes: item.destructive ? .destructive : []
                ) { [weak self] _ in
                    self?.picked = true
                    onPick(item.id)
                    self?.dismissAnchor()
                }
            }
        )
        host.addSubview(button)
        anchorButton = button
        button.performPrimaryAction()

        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self, weak button] in
            self?.watchDismiss(button)
        }
    }

    private func watchDismiss(_ button: UIButton?) {
        guard let button, button === anchorButton, !picked else { return }
        if button.isHeld {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { [weak self, weak button] in
                self?.watchDismiss(button)
            }
            return
        }
        let cancel = onCancel
        dismissAnchor()
        cancel?()
    }

    private func dismissAnchor() {
        anchorButton?.removeFromSuperview()
        anchorButton = nil
        onCancel = nil
    }

    private static func symbol(for item: (id: String, title: String, destructive: Bool)) -> String {
        let key = (item.id + " " + item.title).lowercased()
        if item.destructive || key.contains("delete") || key.contains("删除") || key.contains("清空") || key.contains("举报") || key.contains("移除") {
            return "trash"
        }
        if key.contains("share") || key.contains("分享") { return "square.and.arrow.up" }
        if key.contains("copy") || key.contains("复制") { return "doc.on.doc" }
        if key.contains("pin") || key.contains("置顶") { return "pin" }
        if key.contains("research") || key.contains("深入研究") { return "sparkles" }
        if key.contains("search") || key.contains("搜索") { return "magnifyingglass" }
        if key.contains("chat") || key.contains("小猫") { return "bubble.left.and.bubble.right" }
        if key.contains("camera") || key.contains("拍照") { return "camera" }
        if key.contains("library") || key.contains("图库") || key.contains("照片") { return "photo.on.rectangle" }
        if key.contains("file") || key.contains("文件") { return "folder" }
        if key.contains("mute") || key.contains("免打扰") { return "bell.slash" }
        if key.contains("unread") || key.contains("未读") || key.contains("已读") { return "bell.badge" }
        if key.contains("media") || key.contains("图片") { return "photo" }
        if key.contains("voice") || key.contains("录音") { return "mic" }
        if key.contains("push") || key.contains("通知") { return "bell" }
        if key.contains("choose") || key.contains("更换") { return "photo" }
        return "ellipsis.circle"
    }
}
