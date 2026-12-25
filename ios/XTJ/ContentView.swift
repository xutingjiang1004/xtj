import SwiftUI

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
            if let toast = model.toastMessage {
                VStack {
                    Spacer()
                    Text(toast)
                        .font(.subheadline)
                        .padding(.horizontal, 16)
                        .padding(.vertical, 10)
                        .glassEffect(.regular, in: .capsule)
                        .padding(.bottom, 120)
                }
                .transition(.opacity)
                .onAppear {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1.8) {
                        if model.toastMessage == toast { model.toastMessage = nil }
                    }
                }
            }
        }
        .preferredColorScheme(model.statusBarDark ? .dark : .light)
        .confirmationDialog("选择照片", isPresented: $model.photoChooserVisible, titleVisibility: .visible) {
            if model.photoChooserOffersCamera {
                Button("拍照") { model.openPhotoSource(camera: true) }
            }
            Button("照片图库") { model.openPhotoSource(camera: false) }
            if model.photoChooserOffersFiles {
                Button("选取文件") { model.openFileSource() }
            }
            Button("取消", role: .cancel) { model.cancelPhotoChooser() }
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

    @ViewBuilder
    private func errorCard(_ message: String) -> some View {
        VStack(spacing: 16) {
            Text("暂时打不开 xtj")
                .font(.headline)
            Text(message)
                .font(.subheadline)
                .multilineTextAlignment(.center)
                .foregroundStyle(.secondary)
            Button("重试") { model.reload() }
                .buttonStyle(.glassProminent)
                .tint(Color(red: 0.02, green: 0.59, blue: 0.41))
            #if DEBUG
            Button("改用本地测试页") {
                UserDefaults.standard.set(true, forKey: "xtj.debug.forceMockHint")
                model.webView?.load(URLRequest(url: AppConfig.mockHomeURL))
                model.errorMessage = nil
                model.isLoading = true
            }
            .tint(Color(red: 0.02, green: 0.59, blue: 0.41))
            #endif
        }
        .padding(28)
        .glassEffect(.regular, in: .rect(cornerRadius: 20))
        .padding(24)
    }
}
