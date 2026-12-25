import SwiftUI
import UIKit

struct ContentView: View {
    @StateObject private var model = SiteWebViewModel()

    var body: some View {
        ZStack(alignment: .bottom) {
            Color("LaunchBackground").ignoresSafeArea()
            SiteWebView(model: model)
                .ignoresSafeArea()
            if model.isLoading && !model.hasLoadedOnce {
                ProgressView()
                    .progressViewStyle(.circular)
                    .tint(Color(red: 0.02, green: 0.59, blue: 0.41))
            }
            if let message = model.errorMessage {
                VStack(spacing: 16) {
                    Text("暂时打不开 xtj")
                        .font(.headline)
                    Text(message)
                        .font(.subheadline)
                        .multilineTextAlignment(.center)
                        .foregroundStyle(.secondary)
                    Button("重试") {
                        model.reload()
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(Color(red: 0.02, green: 0.59, blue: 0.41))
                }
                .padding(28)
                .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                .padding(24)
            }
            if !model.keyboardVisible && !model.nativeModalVisible && model.errorMessage == nil {
                NativeTabBar(selected: model.selectedTab, dark: model.statusBarDark) { tab in
                    model.selectTab(tab)
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 6)
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
            if model.photoChooserVisible {
                PhotoChooserSheet(
                    showsCamera: UIImagePickerController.isSourceTypeAvailable(.camera),
                    onCamera: { openPhotoSource(camera: true) },
                    onLibrary: { openPhotoSource(camera: false) },
                    onCancel: {
                        model.photoChooserVisible = false
                        model.nativeModalVisible = false
                    }
                )
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(.spring(response: 0.36, dampingFraction: 0.86), value: model.keyboardVisible)
        .preferredColorScheme(model.statusBarDark ? .dark : .light)
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in
            model.keyboardVisible = true
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
            model.keyboardVisible = false
        }
    }

    private func openPhotoSource(camera: Bool) {
        model.photoChooserVisible = false
        guard let presenter = topViewController() else {
            model.nativeModalVisible = false
            return
        }
        let picker = NativePhotoPicker()
        picker.webView = model.webView
        picker.onVisibilityChange = { visible in
            model.nativeModalVisible = visible
        }
        // Keep the picker alive for the duration of the presentation.
        PhotoPickerRetainer.shared.picker = picker
        picker.present(inputId: model.pendingPhotoInputId, camera: camera, from: presenter)
    }

    private func topViewController() -> UIViewController? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let window = scenes.flatMap(\.windows).first { $0.isKeyWindow } ?? scenes.first?.windows.first
        var controller = window?.rootViewController
        while let presented = controller?.presentedViewController {
            controller = presented
        }
        return controller
    }
}

private final class PhotoPickerRetainer {
    static let shared = PhotoPickerRetainer()
    var picker: NativePhotoPicker?
}

private struct PhotoChooserSheet: View {
    let showsCamera: Bool
    let onCamera: () -> Void
    let onLibrary: () -> Void
    let onCancel: () -> Void

    var body: some View {
        ZStack(alignment: .bottom) {
            Color.black.opacity(0.28)
                .ignoresSafeArea()
                .onTapGesture(perform: onCancel)
            VStack(spacing: 8) {
                VStack(spacing: 0) {
                    if showsCamera {
                        sheetButton("拍照", action: onCamera)
                        Divider()
                    }
                    sheetButton("照片图库", action: onLibrary)
                }
                .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                sheetButton("取消", action: onCancel)
                    .fontWeight(.semibold)
                    .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            }
            .padding(.horizontal, 10)
            .padding(.bottom, 10)
        }
    }

    private func sheetButton(_ title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 20))
                .foregroundStyle(Color(red: 0.106, green: 0.478, blue: 0.408))
                .frame(maxWidth: .infinity)
                .frame(height: 56)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
    }
}
