import PhotosUI
import UIKit
import UniformTypeIdentifiers
import WebKit

final class NativePhotoPicker: NSObject, PHPickerViewControllerDelegate, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
    weak var webView: WKWebView?
    var onVisibilityChange: ((Bool) -> Void)?
    private var inputId = ""

    func present(inputId: String, camera: Bool, from presenter: UIViewController) {
        self.inputId = inputId
        onVisibilityChange?(true)
        if camera {
            presentCamera(from: presenter)
        } else {
            presentLibrary(from: presenter)
        }
    }

    private func presentLibrary(from presenter: UIViewController) {
        var configuration = PHPickerConfiguration(photoLibrary: .shared())
        configuration.selectionLimit = 8
        configuration.filter = .images
        let picker = PHPickerViewController(configuration: configuration)
        picker.delegate = self
        presenter.present(picker, animated: true)
    }

    private func presentCamera(from presenter: UIViewController) {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = self
        presenter.present(picker, animated: true)
    }

    func picker(_ picker: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
        picker.dismiss(animated: true)
        onVisibilityChange?(false)
        guard !results.isEmpty else { return }
        let group = DispatchGroup()
        var items: [[String: String]] = []
        let lock = NSLock()
        for (index, result) in results.enumerated() {
            group.enter()
            result.itemProvider.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { data, _ in
                defer { group.leave() }
                guard let data, let image = UIImage(data: data), let jpeg = image.jpegData(compressionQuality: 0.9) else { return }
                let item = [
                    "name": "photo-\(index + 1).jpg",
                    "type": "image/jpeg",
                    "data": jpeg.base64EncodedString()
                ]
                lock.lock()
                items.append(item)
                lock.unlock()
            }
        }
        group.notify(queue: .main) { [weak self] in
            self?.deliver(items)
        }
    }

    func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
        picker.dismiss(animated: true)
        onVisibilityChange?(false)
    }

    func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
        picker.dismiss(animated: true)
        onVisibilityChange?(false)
        guard let image = info[.originalImage] as? UIImage, let jpeg = image.jpegData(compressionQuality: 0.9) else { return }
        deliver([[
            "name": "camera.jpg",
            "type": "image/jpeg",
            "data": jpeg.base64EncodedString()
        ]])
    }

    private func deliver(_ items: [[String: String]]) {
        guard !items.isEmpty, let webView else { return }
        guard let payload = try? JSONSerialization.data(withJSONObject: items),
              let json = String(data: payload, encoding: .utf8) else { return }
        let input = inputId.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "'", with: "\\'")
        let script = "window.xtjNativeDeliverPhotos && window.xtjNativeDeliverPhotos('\(input)', \(json));"
        webView.evaluateJavaScript(script, completionHandler: nil)
    }
}
