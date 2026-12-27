import SwiftUI
import UIKit

struct ContentView: View {
    @StateObject private var model = SiteWebViewModel()
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        ZStack {
            Color("LaunchBackground").ignoresSafeArea()
            SiteWebView(model: model)
                .ignoresSafeArea()
            GeometryReader { geo in
                VStack(spacing: 0) {
                    Rectangle()
                        .fill(.ultraThinMaterial)
                        .frame(height: geo.safeAreaInsets.top)
                    Spacer(minLength: 0)
                }
                .ignoresSafeArea()
            }
            .allowsHitTesting(false)
            NativeDockTabBar(model: model)
                .ignoresSafeArea()
                .opacity(model.tabBarHidden ? 0 : 1)
                .allowsHitTesting(!model.tabBarHidden)
            DockIconOverlay(model: model)
                .frame(height: 220)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
                .ignoresSafeArea()
                .opacity(model.tabBarHidden ? 0 : 1)
                .allowsHitTesting(false)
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
        .onAppear {
            if !model.pageThemeReady {
                model.statusBarDark = colorScheme == .dark
            }
            syncWindowChrome()
        }
        .onChange(of: colorScheme) { _, scheme in
            if !model.pageThemeReady {
                model.statusBarDark = scheme == .dark
            }
            syncWindowChrome()
        }
        .onChange(of: model.statusBarDark) { _, _ in
            syncWindowChrome()
        }
        .onChange(of: model.pageThemeReady) { _, _ in
            syncWindowChrome()
        }
        .onChange(of: model.tabBarHidden) { _, _ in
            model.syncNativeDockReserve()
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

    private func syncWindowChrome() {
        // 状态栏和底部胶囊跟页面主题走。窗口本身不锁死浅色，页面才能继续跟随系统深色。
        let style: UIUserInterfaceStyle
        if model.pageThemeReady {
            style = model.statusBarDark ? .dark : .light
        } else {
            style = .unspecified
        }
        for scene in UIApplication.shared.connectedScenes {
            guard let windowScene = scene as? UIWindowScene else { continue }
            for window in windowScene.windows where window.overrideUserInterfaceStyle != style {
                window.overrideUserInterfaceStyle = style
            }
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
