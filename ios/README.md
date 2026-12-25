# xtj iOS App

这是 xtj 的原生 iPhone / iPad 壳：系统 WebKit 全屏打开 [https://xtj.onrender.com](https://xtj.onrender.com)，功能与网站一致。

它和「添加到主屏幕」不同：这是真正的 App，有独立图标、启动页、麦克风/相册权限，以及站外链接处理。

底部是 SwiftUI 自绘标签栏（不是 `UITabBar` / `TabView`），5 个入口图标沿用网页 Dock 原来的 SVG，均带文字标签。选中胶囊用 `matchedGeometryEffect` 弹簧滑动，不拦截拖动或竖滑手势。iOS 26 及以上外壳用 `glassEffect(.regular)`，需要 **Xcode 26** 或更新的 SDK 编译；部署目标仍是 iOS 16，更早的系统退回 `ultraThinMaterial` 毛玻璃。照片/文件入口弹出的是 SwiftUI `confirmationDialog`（系统操作菜单，支持下滑关闭），不是自绘底部小窗口。按钮与强调色为薄荷绿品牌色（`#16a085` / `#10b981`）。

App 包内自带并注入 `js/ios-app.js` 与 `css/ios-app.css`；网页 `index.html` 不引用它们，也不新增 `manifest` / 启动图链接，普通 Safari 与「添加到主屏幕」保持网页原样。

## 在这台 Mac 上用模拟器运行

需要 Xcode 26 或更新版本。

```bash
cd ios
xcodegen generate
xcodebuild -scheme XTJ -destination 'platform=iOS Simulator,name=iPhone 17 Pro' -configuration Debug
```

然后用 Xcode 打开 `ios/XTJ.xcodeproj`，选模拟器点运行。

本地网页可用环境变量覆盖首页（仅开发）：

```bash
SIMCTL_CHILD_XTJ_HOME_URL=http://127.0.0.1:4173 xcrun simctl launch booted com.xtj.app
```

## 装到自己的 iPhone（免费 Apple ID）

1. 用数据线连接 iPhone，打开 `ios/XTJ.xcodeproj`。
2. 在 Signing & Capabilities 里选你的个人团队（免费 Apple ID 即可）。工程使用自动签名，不写死 Team ID。
3. 选你的 iPhone，点运行。
4. 第一次要在 iPhone 上信任开发者：设置 → 通用 → VPN 与设备管理。

免费签名大约 7 天过期，过期后用 Xcode 再装一次即可。这不能替代 App Store 上架；上架需要苹果开发者账号（每年 99 美元）。

## 说明

- 网站数据仍走现有后端。Supabase 流量额度用完时，App 里也会暂时看不到帖子和照片。
- 麦克风、摄像头权限会弹出系统确认，不会因为域名在白名单里就直接授权。
- `ios/` 目录不会被网站静态服务公开。
