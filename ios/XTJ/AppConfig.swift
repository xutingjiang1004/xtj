import Foundation

enum AppConfig {
    static let productionHomeURL = URL(string: "https://xtj.onrender.com")!
    static var homeURL: URL {
        if let raw = ProcessInfo.processInfo.environment["XTJ_HOME_URL"],
           let url = URL(string: raw),
           let scheme = url.scheme?.lowercased(),
           scheme == "https" || scheme == "http" {
            return url
        }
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
        return hosts
    }
    static let userAgentSuffix = "XTJiOSApp/1.0"
    static let nativeFlagScript = """
    (function () {
      try {
        var root = document.documentElement;
        root.classList.add('xtj-ios-app');
        root.classList.add('xtj-ios-native');
        root.classList.add('xtj-ios-surface');
        root.classList.add('xtj-native-tabbar');
        window.__xtjNativeApp = { platform: 'ios', version: '1.1', nativeTabBar: true };
        var style = document.createElement('style');
        style.id = 'xtj-native-shell-style';
        style.textContent = 'html.xtj-native-tabbar #dockBar{display:none!important;pointer-events:none!important}html.xtj-native-tabbar{--xtj-dock-reserve:118px;--dock-reserve:118px}';
        root.appendChild(style);
      } catch (_) {}
    })();
    """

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
}
