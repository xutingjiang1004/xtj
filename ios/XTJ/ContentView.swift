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
        .confirmationDialog("选择照片", isPresented: $model.photoChooserVisible, titleVisibility: .visible) {
            if UIImagePickerController.isSourceTypeAvailable(.camera) {
                Button("拍照") { model.openPhotoSource(camera: true) }
            }
            Button("照片图库") { model.openPhotoSource(camera: false) }
            if model.photoChooserOffersFiles {
                Button("选取文件") { model.openFileSource() }
            }
            Button("取消", role: .cancel) { model.cancelPhotoChooser() }
        }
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

private struct ErrorGlassCard: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 26.0, *) {
            content.glassEffect(.regular, in: .rect(cornerRadius: 20))
        } else {
            content.background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        }
    }
}
