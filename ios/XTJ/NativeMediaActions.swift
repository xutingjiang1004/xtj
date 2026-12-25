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

    static func presentMenu(title: String?, items: [(id: String, title: String, destructive: Bool)], from presenter: UIViewController, source: CGRect?, onPick: @escaping (String) -> Void) {
        let sheet = UIAlertController(title: title, message: nil, preferredStyle: .actionSheet)
        for item in items {
            sheet.addAction(UIAlertAction(title: item.title, style: item.destructive ? .destructive : .default) { _ in
                onPick(item.id)
            })
        }
        sheet.addAction(UIAlertAction(title: "取消", style: .cancel))
        if let popover = sheet.popoverPresentationController {
            popover.sourceView = presenter.view
            popover.sourceRect = source ?? CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.maxY - 80, width: 1, height: 1)
        }
        presenter.present(sheet, animated: true)
    }
}
