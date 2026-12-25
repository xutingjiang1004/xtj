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
        style.textContent = 'html.xtj-native-tabbar #dockBar{display:none!important;pointer-events:none!important}html.xtj-native-tabbar{--xtj-dock-reserve:68px;--dock-reserve:68px}';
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

    static func nativeStyleInjectionScript() -> String {
        let css = bundledText(name: "ios-app", ext: "css")
        return """
        (function () {
          try {
            var root = document.documentElement;
            root.classList.add('xtj-ios-app');
            root.classList.add('xtj-ios-native');
            root.classList.add('xtj-ios-surface');
            root.classList.add('xtj-native-tabbar');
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
        let js = bundledText(name: "ios-app", ext: "js")
        return """
        (function () {
          try {
            var root = document.documentElement;
            root.classList.add('xtj-ios-app');
            root.classList.add('xtj-ios-native');
            root.classList.add('xtj-ios-surface');
            root.classList.add('xtj-native-tabbar');
          } catch (_) {}
        })();
        \(js)
        """
    }

    static func nativeTabSwitchScript(_ tab: String) -> String {
        let safe = tab.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "'", with: "\\'")
        return """
        (function () {
          var tab = '\(safe)';
          try {
            if (typeof window.xtjNativeSelectTab === 'function') return window.xtjNativeSelectTab(tab) || '';
            if (typeof window.switchDockTab === 'function') window.switchDockTab(tab, true, { source: 'native-tab', animate: false });
            else {
              var button = document.querySelector('.dock-tab[data-tab=\"' + tab + '\"]');
              if (button) button.click();
            }
            var active = document.querySelector('.dock-tab.active');
            return active ? (active.getAttribute('data-tab') || '') : '';
          } catch (_) { return ''; }
        })();
        """
    }

    private static func bundledText(name: String, ext: String) -> String {
        guard let url = Bundle.main.url(forResource: name, withExtension: ext),
              let text = try? String(contentsOf: url, encoding: .utf8) else { return "" }
        return text
    }

    private static func jsLiteral(_ value: String) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: value, options: [.fragmentsAllowed]),
              let text = String(data: data, encoding: .utf8) else { return "\"\"" }
        return text
    }

    static func shouldOpenExternally(_ url: URL) -> Bool {
        guard let scheme = url.scheme?.lowercased() else { return false }
        if scheme == "mailto" || scheme == "tel" || scheme == "sms" { return true }
        guard scheme == "https" || scheme == "http" else { return false }
        return !isAllowedInApp(url)
    }
}
