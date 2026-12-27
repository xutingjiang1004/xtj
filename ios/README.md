# xtj iOS App

这是 xtj 的 iPhone 原生壳，面向 iOS 27。系统 WKWebView 打开现有网站，功能与网站同一份前端。网页端、添加到主屏幕和安卓保持原样。iPad 仍走网页，这版 App 只做 iPhone。

底部五个入口在 App 里改用 iOS 27 系统液态玻璃标签栏胶囊，图标、文字和切页动画仍用原来那一套，并对准系统标签槽和选中胶囊。网页端、添加到主屏幕和安卓仍用原来的网页 Dock。App 壳里继续补系统能力：选图、相册保存、贴着按钮的局部系统菜单、分享、触感、离线提示。小猫 AI 关闭思考时，正文出现震动一次；开启思考时，开始思考、正文开始回复、正文回复完毕各震动一次。小猫 AI 和聊天的输入条贴在系统标签栏上方。

`js` / `css` 网页文件不会引用 App 注入脚本。`ios/XTJ/Web/ios-app.js` 与 `ios-app.css` 只打进 App 包，由 WKWebView 注入。

## 模拟器运行

需要 Xcode 27 与 iOS 27 模拟器。

```bash
cd ios
xcodegen generate
xcodebuild -scheme XTJ -destination 'platform=iOS Simulator,name=iPhone 27.2' -configuration Debug
```

本地测试页（仅 Debug，不影响 Release 生产地址）：

```bash
# 先在仓库根目录启动 Debug mock（含本地登录/信息流桩，不影响 Release）
PORT=4173 node scripts/ios-app-mock-server.js

SIMCTL_CHILD_XTJ_HOME_URL=http://127.0.0.1:4173/ xcrun simctl launch booted com.xtj.app
# 或
xcrun simctl launch booted com.xtj.app -XTJUseMock
```

线上 Supabase 额度不足返回 402 时，用上面的本地页继续验证壳、Dock、选图和保存流程。

## 装到自己的 iPhone

1. 用数据线连接 iPhone，打开 `ios/XTJ.xcodeproj`。
2. Signing & Capabilities 选你的团队。
3. 选 iPhone，点运行。免费签名大约 7 天过期。

网页内容随线上站点更新。改了 Swift 或 App 内注入脚本后，需要重新用 Xcode 安装。

## 说明

- `webView.isInspectable` 只在 Debug 打开。
- `ios/` 不会被网站静态服务公开。
- 登录 Cookie 使用系统默认 `WKWebsiteDataStore`，杀进程后应保持。
