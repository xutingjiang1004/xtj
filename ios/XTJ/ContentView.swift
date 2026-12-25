import SwiftUI
import UIKit

struct ContentView: View {
    @StateObject private var model = SiteWebViewModel()

    var body: some View {
        ZStack {
            Color("LaunchBackground").ignoresSafeArea()
            SiteWebView(model: model)
                .ignoresSafeArea()
            if model.isLoading && !model.hasLoadedOnce {
                ProgressView()
                    .progressViewStyle(.circular)
                    .tint(Color(red: 0.02, green: 0.59, blue: 0.41))
            }
            if let message = model.errorMessage {
                errorCard(message)
            }
        }
        .overlay(alignment: .bottom) {
            if showsTabBar {
                NativeTabBar(
                    selected: model.selectedTab,
                    dark: model.statusBarDark,
                    collapsed: model.tabBarCollapsed
                ) { tab in
                    model.selectTab(tab)
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 6)
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(.spring(response: 0.36, dampingFraction: 0.86), value: showsTabBar)
        .preferredColorScheme(model.statusBarDark ? .dark : .light)
        .overlay {
            if model.photoChooserVisible {
                NativePhotoChooser(
                    dark: model.statusBarDark,
                    offersCamera: model.photoChooserOffersCamera,
                    offersFiles: model.photoChooserOffersFiles,
                    onCamera: { model.openPhotoSource(camera: true) },
                    onLibrary: { model.openPhotoSource(camera: false) },
                    onFiles: { model.openFileSource() },
                    onCancel: { model.cancelPhotoChooser() }
                )
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(.spring(response: 0.38, dampingFraction: 0.86), value: model.photoChooserVisible)
        .onChange(of: model.photoChooserVisible) { visible in
            if !visible && !model.photoPicker.isBusy && model.pendingPhotoSource == nil {
                model.nativeModalVisible = model.webModalVisible
            }
        }
        .alert("没能选上", isPresented: Binding(
            get: { model.photoError != nil },
            set: { if !$0 { model.photoError = nil } }
        )) {
            Button("好", role: .cancel) { model.photoError = nil }
        } message: {
            Text(model.photoError ?? "")
        }
    }

    private var showsTabBar: Bool {
        !model.keyboardVisible && !model.nativeModalVisible && !model.webModalVisible && model.errorMessage == nil
    }

    @ViewBuilder
    private func errorCard(_ message: String) -> some View {
        VStack(spacing: 16) {
            Text("暂时打不开 xtj")
                .font(.headline)
            Text(message)
                .font(.subheadline)
                .multilineTextAlignment(.center)
                .foregroundStyle(.secondary)
            retryButton
        }
        .padding(28)
        .modifier(ErrorGlassCard())
        .padding(24)
    }

    @ViewBuilder
    private var retryButton: some View {
        if #available(iOS 26.0, *) {
            Button("重试") { model.reload() }
                .buttonStyle(.glassProminent)
                .tint(Color(red: 0.02, green: 0.59, blue: 0.41))
        } else {
            Button("重试") { model.reload() }
                .buttonStyle(.borderedProminent)
                .tint(Color(red: 0.02, green: 0.59, blue: 0.41))
        }
    }
}

private struct NativePhotoChooser: View {
    let dark: Bool
    let offersCamera: Bool
    let offersFiles: Bool
    let onCamera: () -> Void
    let onLibrary: () -> Void
    let onFiles: () -> Void
    let onCancel: () -> Void

    var body: some View {
        ZStack(alignment: .bottom) {
            Color.black.opacity(0.28)
                .ignoresSafeArea()
                .onTapGesture(perform: onCancel)
            VStack(spacing: 8) {
                VStack(spacing: 0) {
                    if offersCamera {
                        chooserButton("拍照", action: onCamera)
                        Divider()
                    }
                    chooserButton("照片图库", action: onLibrary)
                    if offersFiles {
                        Divider()
                        chooserButton("选取文件", action: onFiles)
                    }
                }
                .modifier(ChooserGlass(dark: dark))
                Button("取消", action: onCancel)
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(Color(red: 0.04, green: 0.48, blue: 0.36))
                    .frame(maxWidth: .infinity)
                    .frame(height: 52)
                    .modifier(ChooserGlass(dark: dark))
            }
            .padding(.horizontal, 10)
            .padding(.bottom, 10)
        }
    }

    private func chooserButton(_ title: String, action: @escaping () -> Void) -> some View {
        Button(title, action: action)
            .font(.system(size: 17, weight: .medium))
            .foregroundStyle(Color(red: 0.04, green: 0.48, blue: 0.36))
            .frame(maxWidth: .infinity)
            .frame(height: 52)
    }
}

private struct ChooserGlass: ViewModifier {
    let dark: Bool

    func body(content: Content) -> some View {
        if #available(iOS 26.0, *) {
            content.glassEffect(.regular.interactive(), in: .rect(cornerRadius: 16))
        } else {
            content
                .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                .overlay {
                    RoundedRectangle(cornerRadius: 16, style: .continuous)
                        .strokeBorder(Color.white.opacity(dark ? 0.16 : 0.7), lineWidth: 0.5)
                }
        }
    }
}

private struct ErrorGlassCard: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 26.0, *) {
            content.glassEffect(.regular, in: .rect(cornerRadius: 20))
        } else {
            content.background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        }
    }
}
