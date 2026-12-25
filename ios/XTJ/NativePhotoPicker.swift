import PhotosUI
import UIKit
import UniformTypeIdentifiers
import WebKit

final class NativePhotoPicker: NSObject, PHPickerViewControllerDelegate, UIImagePickerControllerDelegate, UINavigationControllerDelegate, UIDocumentPickerDelegate {
    weak var webView: WKWebView?
    var onVisibilityChange: ((Bool) -> Void)?
    var onFinished: (() -> Void)?
    var onFailure: ((String) -> Void)?

    struct PendingFile {
        let name: String
        let type: String
        let data: Data
    }

    private var inputId = ""
    private var selectionLimit = 1
    private var accept = "image/*"
    private var delivering = false
    private var presenting = false
    private var retainedPicker: UIViewController?
    private var tempFiles: [URL] = []
    private let lock = NSLock()

    var isBusy: Bool { presenting || delivering }

    func present(inputId: String, camera: Bool, multiple: Bool, accept: String, files: Bool = false, from presenter: UIViewController) {
        guard !isBusy else { return }
        self.inputId = inputId
        self.selectionLimit = multiple ? 0 : 1
        self.accept = accept
        presenting = true
        onVisibilityChange?(true)
        if camera {
            presentCamera(from: presenter)
        } else if files {
            presentDocuments(from: presenter)
        } else {
            presentLibrary(from: presenter)
        }
    }

    private func presentLibrary(from presenter: UIViewController) {
        var configuration = PHPickerConfiguration(photoLibrary: .shared())
        configuration.selectionLimit = selectionLimit
        configuration.filter = Self.libraryFilter(accept)
        configuration.selection = .ordered
        configuration.preferredAssetRepresentationMode = .compatible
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
        presenting = false
        guard !results.isEmpty else {
            finishPresentation()
            return
        }
        delivering = true
        loadOrdered(results)
    }

    func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
        picker.dismiss(animated: true)
        presenting = false
        finishPresentation()
    }

    func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
        picker.dismiss(animated: true)
        presenting = false
        if let url = info[.imageURL] as? URL, let data = try? Data(contentsOf: url) {
            delivering = true
            let type = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "image/jpeg"
            deliverFiles([Self.webSafeImage(PendingFile(name: url.lastPathComponent, type: type, data: data))])
            return
        }
        guard let image = info[.originalImage] as? UIImage, let data = image.jpegData(compressionQuality: 0.95) else {
            failAndRelease("没有读到拍摄的照片。")
            return
        }
        delivering = true
        deliverFiles([PendingFile(name: "camera.jpg", type: "image/jpeg", data: data)])
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        presenting = false
        finishPresentation()
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard !urls.isEmpty else {
            presenting = false
            finishPresentation()
            return
        }
        presenting = false
        delivering = true
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self else { return }
            var files: [PendingFile] = []
            for url in urls {
                let accessed = url.startAccessingSecurityScopedResource()
                let attrs = try? FileManager.default.attributesOfItem(atPath: url.path)
                let fileSize = (attrs?[.size] as? NSNumber)?.intValue ?? Int.max
                guard fileSize <= 50 * 1024 * 1024,
                      let data = try? Data(contentsOf: url, options: [.mappedIfSafe]) else {
                    if accessed { url.stopAccessingSecurityScopedResource() }
                    DispatchQueue.main.async { self.failAndRelease("文件读不出来或超过 50MB，请换一个再发。") }
                    return
                }
                if accessed { url.stopAccessingSecurityScopedResource() }
                let type = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
                files.append(Self.webSafeImage(PendingFile(name: url.lastPathComponent, type: type, data: data)))
            }
            self.deliverFiles(files)
        }
    }

    private func loadOrdered(_ results: [PHPickerResult]) {
        var slots: [PendingFile?] = Array(repeating: nil, count: results.count)
        let group = DispatchGroup()
        var failure: String?

        func recordFailure(_ message: String) {
            lock.lock()
            if failure == nil { failure = message }
            lock.unlock()
        }

        for (index, result) in results.enumerated() {
            let provider = result.itemProvider
            if provider.hasItemConformingToTypeIdentifier(UTType.movie.identifier) {
                group.enter()
                provider.loadFileRepresentation(forTypeIdentifier: UTType.movie.identifier) { url, _ in
                    defer { group.leave() }
                    guard let url else {
                        recordFailure("有视频没有读出来，请重新选择。")
                        return
                    }
                    let copied = self.copyToTemp(url, extension: url.pathExtension.isEmpty ? "mov" : url.pathExtension)
                    guard let copied, let data = try? Data(contentsOf: copied, options: [.mappedIfSafe]), data.count <= 50 * 1024 * 1024 else {
                        recordFailure("视频读不出来或超过 50MB，请换一个再发。")
                        return
                    }
                    let type = UTType(filenameExtension: copied.pathExtension)?.preferredMIMEType ?? "video/quicktime"
                    self.lock.lock()
                    slots[index] = PendingFile(name: "video-\(index + 1).\(copied.pathExtension)", type: type, data: data)
                    self.lock.unlock()
                }
            } else {
                group.enter()
                let typeId = provider.registeredTypeIdentifiers.first(where: { UTType($0)?.conforms(to: .image) == true }) ?? UTType.image.identifier
                provider.loadDataRepresentation(forTypeIdentifier: typeId) { data, _ in
                    defer { group.leave() }
                    guard let data, data.count <= 50 * 1024 * 1024 else {
                        recordFailure("有照片没有读出来，请重新选择。")
                        return
                    }
                    let uti = UTType(typeId)
                    let ext = uti?.preferredFilenameExtension ?? "jpg"
                    let mime = uti?.preferredMIMEType ?? "image/jpeg"
                    let safe = Self.webSafeImage(PendingFile(name: "photo-\(index + 1).\(ext)", type: mime, data: data))
                    self.lock.lock()
                    slots[index] = safe
                    self.lock.unlock()
                }
            }
        }
        group.notify(queue: .main) { [weak self] in
            guard let self else { return }
            if let failure {
                self.failAndRelease(failure)
                return
            }
            let files = slots.compactMap { $0 }
            if files.count != results.count {
                self.failAndRelease("有照片没有读出来，请重新选择。")
                return
            }
            self.deliverFiles(files)
        }
    }

    static func webSafeImage(_ file: PendingFile) -> PendingFile {
        let mime = file.type.lowercased()
        let ext = (file.name as NSString).pathExtension.lowercased()
        let unsupported = mime.contains("heic") || mime.contains("heif") || mime.contains("tiff")
            || ["heic", "heif", "tif", "tiff"].contains(ext)
        guard unsupported, let image = UIImage(data: file.data), let jpeg = image.jpegData(compressionQuality: 0.92) else {
            return file
        }
        let base = (file.name as NSString).deletingPathExtension
        let name = (base.isEmpty ? "photo" : base) + ".jpg"
        return PendingFile(name: name, type: "image/jpeg", data: jpeg)
    }

    private func copyToTemp(_ url: URL, extension ext: String) -> URL? {
        let destination = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + "." + ext)
        do {
            try FileManager.default.copyItem(at: url, to: destination)
            lock.lock()
            tempFiles.append(destination)
            lock.unlock()
            return destination
        } catch {
            return nil
        }
    }

    private func deliverFiles(_ files: [PendingFile]) {
        deliverPayloads(files, inputId: inputId, to: webView) { [weak self] ok in
            guard let self else { return }
            if ok {
                self.delivering = false
                self.finishPresentation()
            } else {
                self.failAndRelease("照片没有送进页面，请重新选择。")
            }
        }
    }

    func deliverPayloads(_ files: [PendingFile], inputId targetInput: String, to targetWebView: WKWebView?, completion: @escaping (Bool) -> Void) {
        guard !files.isEmpty, let webView = targetWebView else {
            completion(false)
            return
        }
        let input = targetInput
        let chunkSize = 3 * 1024 * 1024
        struct Piece {
            let file: Int
            let offset: Int
            let length: Int
            let part: Int
            let lastPart: Bool
        }
        var pieces: [Piece] = []
        for (index, file) in files.enumerated() {
            if file.data.isEmpty {
                pieces.append(Piece(file: index, offset: 0, length: 0, part: 0, lastPart: true))
                continue
            }
            var offset = 0
            var part = 0
            while offset < file.data.count {
                let length = min(chunkSize, file.data.count - offset)
                pieces.append(Piece(file: index, offset: offset, length: length, part: part, lastPart: offset + length >= file.data.count))
                offset += length
                part += 1
            }
        }

        func sendPiece(_ position: Int) {
            guard position < pieces.count else {
                completion(false)
                return
            }
            let piece = pieces[position]
            let file = files[piece.file]
            let isDone = position == pieces.count - 1
            DispatchQueue.global(qos: .userInitiated).async {
                let slice = piece.length > 0 ? file.data.subdata(in: piece.offset..<(piece.offset + piece.length)) : Data()
                let payload: [String: Any] = [
                    "index": piece.file,
                    "part": piece.part,
                    "lastPart": piece.lastPart,
                    "name": file.name,
                    "type": file.type,
                    "data": slice.base64EncodedString()
                ]
                guard let jsonData = try? JSONSerialization.data(withJSONObject: [payload]),
                      let json = String(data: jsonData, encoding: .utf8) else {
                    DispatchQueue.main.async { completion(false) }
                    return
                }
                let safeInput = input.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "'", with: "\\'")
                let script = "(window.xtjNativeDeliverPhotos ? window.xtjNativeDeliverPhotos('\(safeInput)', \(json), \(isDone ? "true" : "false")) : false)"
                DispatchQueue.main.async {
                    webView.evaluateJavaScript(script) { value, error in
                        if error != nil || (value as? Bool) != true {
                            completion(false)
                            return
                        }
                        if isDone {
                            completion(true)
                        } else {
                            sendPiece(position + 1)
                        }
                    }
                }
            }
        }
        sendPiece(0)
    }

    private func failAndRelease(_ message: String) {
        delivering = false
        onFailure?(message)
        finishPresentation()
    }

    private func finishPresentation() {
        presenting = false
        delivering = false
        for url in tempFiles { try? FileManager.default.removeItem(at: url) }
        tempFiles.removeAll()
        retainedPicker = nil
        onVisibilityChange?(false)
        onFinished?()
    }

    static func libraryFilter(_ accept: String) -> PHPickerFilter {
        let lowered = accept.lowercased()
        let wantsVideo = lowered.contains("video")
        let wantsImage = lowered.isEmpty || lowered.contains("image")
        if wantsVideo && wantsImage { return .any(of: [.images, .videos]) }
        if wantsVideo { return .videos }
        return .images
    }

    static func acceptsNonImages(_ accept: String) -> Bool {
        let parts = accept.split(separator: ",").map { $0.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }.filter { !$0.isEmpty }
        if parts.isEmpty { return true }
        return parts.contains { part in
            !(part == "image/*" || part.hasPrefix("image/"))
        }
    }
}
