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
        }
        .preferredColorScheme(model.statusBarDark ? .dark : .light)
    }
}
