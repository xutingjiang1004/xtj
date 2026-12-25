import PhotosUI
import UIKit
import UniformTypeIdentifiers
import WebKit

final class NativePhotoPicker: NSObject, PHPickerViewControllerDelegate, UIImagePickerControllerDelegate, UINavigationControllerDelegate, UIDocumentPickerDelegate {
    weak var webView: WKWebView?
    var onVisibilityChange: ((Bool) -> Void)?
    var onFinished: (() -> Void)?
    var onFailure: ((String) -> Void)?

    private var inputId = ""
    private var selectionLimit = 1
    private var wantsFiles = false
    private var delivering = false
    private var retainedPicker: UIViewController?

    var isBusy: Bool { delivering }

    func present(inputId: String, camera: Bool, multiple: Bool, accept: String, files: Bool = false, from presenter: UIViewController) {
        guard !delivering else {
            onFailure?("上一批照片还在处理，请稍后再选。")
            return
        }
        self.inputId = inputId
        self.selectionLimit = multiple ? 0 : 1
        self.wantsFiles = files || Self.acceptsNonImages(accept)
        onVisibilityChange?(true)
        if camera {
            presentCamera(from: presenter)
        } else if files || Self.acceptsNonImages(accept) {
            presentDocuments(from: presenter)
        } else {
            presentLibrary(from: presenter)
        }
    }

    private func presentLibrary(from presenter: UIViewController) {
        var configuration = PHPickerConfiguration(photoLibrary: .shared())
        configuration.selectionLimit = selectionLimit
        configuration.filter = .images
        configuration.selection = .ordered
        let picker = PHPickerViewController(configuration: configuration)
        picker.delegate = self
        retainedPicker = picker
        presenter.present(picker, animated: true) { [weak self] in
            if presenter.presentedViewController !== picker {
                self?.failAndRelease("照片图库没有打开，请重试。")
            }
        }
    }

    private func presentCamera(from presenter: UIViewController) {
        guard UIImagePickerController.isSourceTypeAvailable(.camera) else {
            failAndRelease("这台设备没有可用的相机。")
            return
        }
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = self
        retainedPicker = picker
        presenter.present(picker, animated: true) { [weak self] in
            if presenter.presentedViewController !== picker {
                self?.failAndRelease("相机没有打开，请重试。")
            }
        }
    }

    private func presentDocuments(from presenter: UIViewController) {
        let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.item], asCopy: true)
        picker.allowsMultipleSelection = selectionLimit != 1
        picker.delegate = self
        retainedPicker = picker
        presenter.present(picker, animated: true) { [weak self] in
            if presenter.presentedViewController !== picker {
                self?.failAndRelease("文件选择没有打开，请重试。")
            }
        }
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        guard !results.isEmpty else {
            finishPresentation()
            return
        }
        delivering = true
        loadOrdered(results)
    }

    func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
        picker.dismiss(animated: true)
        finishPresentation()
    }

    func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
        picker.dismiss(animated: true)
        guard let image = info[.originalImage] as? UIImage else {
            failAndRelease("没有读到拍摄的照片。")
            return
        }
        delivering = true
        deliverCompressed([(name: "camera.jpg", image: image)])
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        finishPresentation()
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard !urls.isEmpty else {
            finishPresentation()
            return
        }
        delivering = true
        var items: [[String: String]] = []
        for url in urls {
            let accessed = url.startAccessingSecurityScopedResource()
            defer { if accessed { url.stopAccessingSecurityScopedResource() } }
            guard let data = try? Data(contentsOf: url) else {
                failAndRelease("有文件读不出来，请重新选择。")
                return
            }
            if data.count > 12 * 1024 * 1024 {
                failAndRelease("单个文件超过 12MB，请换一个再发。")
                return
            }
            let type = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
            if type.hasPrefix("image/"), let image = UIImage(data: data), let jpeg = Self.compressedJPEG(image) {
                items.append([
                    "name": url.deletingPathExtension().lastPathComponent + ".jpg",
                    "type": "image/jpeg",
                    "data": jpeg.base64EncodedString()
                ])
            } else {
                items.append([
                    "name": url.lastPathComponent,
                    "type": type,
                    "data": data.base64EncodedString()
                ])
            }
        }
        deliverBatches(items)
    }

    private func loadOrdered(_ results: [PHPickerResult]) {
        var slots: [Data?] = Array(repeating: nil, count: results.count)
        let group = DispatchGroup()
        let lock = NSLock()
        var failed = false
        for (index, result) in results.enumerated() {
            group.enter()
            result.itemProvider.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { data, _ in
                defer { group.leave() }
                lock.lock()
                if let data {
                    slots[index] = data
                } else {
                    failed = true
                }
                lock.unlock()
            }
        }
        group.notify(queue: .main) { [self] in
            if failed || slots.contains(where: { $0 == nil }) {
                self.failAndRelease("有照片没有读出来，请重新选择。")
                return
            }
            var prepared: [(name: String, image: UIImage)] = []
            for (index, data) in slots.enumerated() {
                guard let data, let image = UIImage(data: data) else {
                    self.failAndRelease("有照片无法解码，请重新选择。")
                    return
                }
                prepared.append((name: "photo-\(index + 1).jpg", image: image))
            }
            self.deliverCompressed(prepared)
        }
    }

    private func deliverCompressed(_ images: [(name: String, image: UIImage)]) {
        var items: [[String: String]] = []
        for image in images {
            guard let jpeg = Self.compressedJPEG(image.image) else {
                failAndRelease("照片压缩失败，请重新选择。")
                return
            }
            items.append([
                "name": image.name,
                "type": "image/jpeg",
                "data": jpeg.base64EncodedString()
            ])
        }
        deliverBatches(items)
    }

    private func deliverBatches(_ items: [[String: String]]) {
        guard !items.isEmpty, let webView else {
            failAndRelease("页面还没准备好，照片没有送进去。")
            return
        }
        let input = inputId
        func send(from start: Int) {
            let end = min(start + 1, items.count)
            let batch = Array(items[start..<end])
            let done = end >= items.count
            guard let payload = try? JSONSerialization.data(withJSONObject: batch),
                  let json = String(data: payload, encoding: .utf8) else {
                self.failAndRelease("照片数据整理失败，请重新选择。")
                return
            }
            let safeInput = input.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "'", with: "\\'")
            let script = "window.xtjNativeDeliverPhotos && window.xtjNativeDeliverPhotos('\(safeInput)', \(json), \(done ? "true" : "false"));"
            webView.evaluateJavaScript(script) { [self] _, error in
                if error != nil {
                    self.failAndRelease("照片没有送进页面，请重新选择。")
                    return
                }
                if done {
                    self.delivering = false
                    self.finishPresentation()
                } else {
                    send(from: end)
                }
            }
        }
        send(from: 0)
    }

    private func failAndRelease(_ message: String) {
        delivering = false
        onFailure?(message)
        finishPresentation()
    }

    private func finishPresentation() {
        retainedPicker = nil
        onVisibilityChange?(false)
        onFinished?()
    }

    static func acceptsNonImages(_ accept: String) -> Bool {
        let parts = accept.split(separator: ",").map { $0.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }.filter { !$0.isEmpty }
        if parts.isEmpty { return true }
        return parts.contains { part in
            !(part == "image/*" || part.hasPrefix("image/"))
        }
    }

    static func compressedJPEG(_ image: UIImage) -> Data? {
        let maxSide: CGFloat = 1600
        let size = image.size
        let longest = max(size.width, size.height)
        let scale = longest > maxSide ? maxSide / longest : 1
        let target = CGSize(width: max(1, floor(size.width * scale)), height: max(1, floor(size.height * scale)))
        let renderer = UIGraphicsImageRenderer(size: target)
        let scaled = renderer.image { _ in
            image.draw(in: CGRect(origin: .zero, size: target))
        }
        return scaled.jpegData(compressionQuality: 0.72)
    }
}
