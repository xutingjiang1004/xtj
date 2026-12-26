import Foundation

enum AppConfig {
    static let productionHomeURL = URL(string: "https://xtj.onrender.com")!
    static let mockHomeURL = URL(string: "http://127.0.0.1:4173/")!

    static var usesMockHome: Bool {
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-XTJUseMock") { return true }
        if ProcessInfo.processInfo.environment["XTJ_USE_MOCK"] == "1" { return true }
        #endif
        return false
    }

    static var homeURL: URL {
        if let raw = ProcessInfo.processInfo.environment["XTJ_HOME_URL"],
           let url = URL(string: raw),
           let scheme = url.scheme?.lowercased(),
           scheme == "https" || scheme == "http" {
            return url
        }
        #if DEBUG
        if usesMockHome { return mockHomeURL }
        #endif
        return productionHomeURL
    }

    static var allowedHosts: Set<String> {
        var hosts: Set<String> = [
            "xtj.onrender.com",
            "www.xtj.onrender.com"
        ]
        if let host = homeURL.host?.lowercased() {
            hosts.insert(host)
        }
        #if DEBUG
        hosts.insert("127.0.0.1")
        hosts.insert("localhost")
        #endif
        return hosts
    }

    static let userAgentSuffix = "XTJiOSApp/1.0"

    static let nativeFlagScript = """
    (function () {
      try {
        document.documentElement.classList.add('xtj-ios-app');
        document.documentElement.setAttribute('data-xtj-native-boot', '1');
        window.__xtjNativeApp = { platform: 'ios', version: '1.1' };
      } catch (_) {}
    })();
    """

    static func bundledText(name: String, ext: String) -> String {
        let candidates = [
            Bundle.main.url(forResource: name, withExtension: ext, subdirectory: "Web"),
            Bundle.main.url(forResource: name, withExtension: ext)
        ]
        for url in candidates {
            if let url, let text = try? String(contentsOf: url, encoding: .utf8) {
                return text
            }
        }
        return ""
    }

    static func jsLiteral(_ value: String) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed]),
              let text = String(data: data, encoding: .utf8) else { return "\"\"" }
        return text
    }

    static func nativeStyleInjectionScript() -> String {
        let css = bundledText(name: "ios-app", ext: "css")
        return """
        (function () {
          try {
            var root = document.documentElement;
            root.classList.add('xtj-ios-app');
            if (!document.getElementById('xtj-native-injected-css')) {
              var style = document.createElement('style');
              style.id = 'xtj-native-injected-css';
              style.textContent = \(jsLiteral(css));
              (document.head || root).appendChild(style);
            }
          } catch (_) {}
        })();
        """
    }

    static func nativeBridgeInjectionScript() -> String {
        bundledText(name: "ios-app", ext: "js")
    }

    static func dockOverlayHTML() -> String {
        var html = bundledText(name: "dock-overlay", ext: "html")
        let css = bundledText(name: "dock-overlay", ext: "css")
        let js = bundledText(name: "dock-overlay", ext: "js")
        let origin = homeURL.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        html = html.replacingOccurrences(of: "href=\"css/", with: "href=\"\(origin)/css/")
        html = html.replacingOccurrences(of: "<link rel=\"stylesheet\" href=\"dock-overlay.css\" />", with: "<style>\(css)</style>")
        html = html.replacingOccurrences(of: "<script src=\"dock-overlay.js\"></script>", with: "<script>\(js)</script>")
        return html
    }

    static func isAllowedInApp(_ url: URL) -> Bool {
        guard let scheme = url.scheme?.lowercased() else { return false }
        if scheme == "about" || scheme == "blob" || scheme == "data" { return true }
        guard scheme == "https" || scheme == "http" else { return false }
        guard let host = url.host?.lowercased() else { return false }
        if allowedHosts.contains(host) { return true }
        if host.hasSuffix(".supabase.co") { return true }
        if host.hasSuffix(".aliyuncs.com") { return true }
        return false
    }

    static func shouldOpenExternally(_ url: URL) -> Bool {
        guard let scheme = url.scheme?.lowercased() else { return false }
        if scheme == "mailto" || scheme == "tel" || scheme == "sms" { return true }
        guard scheme == "https" || scheme == "http" else { return false }
        return !isAllowedInApp(url)
    }

    static func isTrustedBridgeHost(_ host: String, scheme: String) -> Bool {
        let lowered = host.lowercased()
        if lowered.isEmpty {
            let proto = scheme.lowercased()
            return proto == "file" || proto == "about"
        }
        if allowedHosts.contains(lowered) { return true }
        return false
    }
}
