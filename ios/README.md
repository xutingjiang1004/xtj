# xtj iOS App

这是 xtj 的原生 iPhone / iPad 壳：系统 WebKit 全屏打开 [https://xtj.onrender.com](https://xtj.onrender.com)，功能与网站一致。

它和「添加到主屏幕」不同：这是真正的 App，有独立图标、启动页、麦克风/相册权限，以及站外链接处理。

## 在这台 Mac 上用模拟器运行

```bash
cd ios
xcodegen generate
xcodebuild -scheme XTJ -destination 'platform=iOS Simulator,name=iPhone 27.2' -configuration Debug
```

然后用 Xcode 打开 `ios/XTJ.xcodeproj`，选模拟器点运行。

本地网页可用环境变量覆盖首页（仅开发）：

```bash
SIMCTL_CHILD_XTJ_HOME_URL=http://127.0.0.1:4173 xcrun simctl launch booted com.xtj.app
```

## 装到自己的 iPhone（免费 Apple ID）

1. 用数据线连接 iPhone，打开 `ios/XTJ.xcodeproj`。
2. 在 Signing & Capabilities 里选你的个人团队（免费 Apple ID 即可）。
3. 选你的 iPhone，点运行。
4. 第一次要在 iPhone 上信任开发者：设置 → 通用 → VPN 与设备管理。

免费签名大约 7 天过期，过期后用 Xcode 再装一次即可。这不能替代 App Store 上架；上架需要苹果开发者账号（每年 99 美元）。

## 说明

- 网站数据仍走现有后端。Supabase 流量额度用完时，App 里也会暂时看不到帖子和照片。
- 麦克风、相册权限只在你使用对应功能时弹出。
- `ios/` 目录不会被网站静态服务公开。
