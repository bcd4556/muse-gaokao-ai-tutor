# 三端客户端（PC / 安卓 / iOS 自签版）

与 Muse 里同一套前端界面（错题本、AI 视频讲解、练习测试、交流社区、客户端页），
三端各用一个原生壳加载内置网页资源 `clients/www`：

| 端 | 壳 | 产物 | 签名 |
| --- | --- | --- | --- |
| PC · Windows | Electron（`clients/pc`） | `gaokao-ai-tutor-windows.exe` | 未签名安装包 |
| PC · macOS | Electron | `gaokao-ai-tutor-macos.dmg` | 未签名，首次右键「打开」 |
| PC · Linux | Electron | `gaokao-ai-tutor-linux.AppImage` | 免安装 |
| 安卓 | 原生 WebView（`clients/android`） | `gaokao-ai-tutor-android.apk` | 测试（debug）签名，可直接装 |
| iOS | SwiftUI + WKWebView（`clients/ios`） | `gaokao-ai-tutor-ios-unsigned.ipa` | **未签名，AltStore / Sideloadly 自签** |

下载：[GitHub Releases · clients-latest](https://github.com/bcd4556/muse-gaokao-ai-tutor/releases/tag/clients-latest)
（固定链接，`clients/**` 有更新时 GitHub Actions 自动重新打包并覆盖）。

## 服务端地址（重要）

在 Muse 里打开时，数据与 AI 走 Muse 的服务端，无需设置。
独立客户端没有 Muse 宿主，首次使用请在应用内底部「客户端」页填写
**服务端 actions 地址**（如 `https://你的服务器/actions`），保存后重新加载；
错题、练习、社区与 AI 讲解都连这个地址。地址存在本机 localStorage，不上传。

## iOS 自签安装

1. 下载 `gaokao-ai-tutor-ios-unsigned.ipa`（未签名，不能直接装）。
2. 电脑安装 AltServer（[AltStore](https://altstore.io)）或 Sideloadly；
   手机与电脑同一 Wi-Fi，并用数据线连接一次。
3. 用自己的 Apple ID 签名安装 IPA。免费账号签的 App **7 天过期**，
   到期在 AltStore 里一键续签（保持同 Wi-Fi 即可）。
4. 首次打开若提示未受信任：设置 → 通用 → VPN 与设备管理 → 信任你的 Apple ID。

## 自动打包（GitHub Actions）

`.github/workflows/build-clients.yml`：push 到 `main` 且改动 `clients/**`
（或手动 workflow_dispatch）时并行构建三端，产物发布到 Releases 的
`clients-latest` 预发布。本地环境无 JDK / Android SDK / Xcode 时也靠它出包。

## 本地构建

先同步前端（改过 `client/src` 后必须）：

```bash
bun run build:client          # 或在 Muse 里重新构建 Space
bash clients/scripts/sync-www.sh
```

- **PC**：`cd clients/pc && npm run sync-www && npm install && npm run dist:win`（mac/linux 同理换脚本）
- **安卓**：把 `clients/www` 复制到 `clients/android/app/src/main/assets/www`，
  图标用 `python3 clients/scripts/make_icons.py` 生成到各 `mipmap-*`，
  然后 `cd clients/android && gradle assembleDebug`（需 JDK 17 + Android SDK 34）
- **iOS**：把 `clients/www` 复制到 `clients/ios/GaokaoTutor/www`，
  `python3 clients/scripts/make_icons.py clients/ios/GaokaoTutor/Assets.xcassets/AppIcon.appiconset 1024`，
  `cd clients/ios && xcodegen generate` 后用 Xcode 打开，或命令行未签名打包：

  ```bash
  xcodebuild -project GaokaoTutor.xcodeproj -scheme GaokaoTutor \
    -configuration Release -sdk iphoneos -derivedDataPath build \
    CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" build
  mkdir Payload && cp -R build/Build/Products/Release-iphoneos/GaokaoTutor.app Payload/
  zip -r gaokao-ai-tutor-ios-unsigned.ipa Payload
  ```

## 为什么 `clients/www` 是预构建产物

前端依赖 Muse 本地的 `@hatch/space-sdk`，CI 无法从源码重建，
所以把构建好的 bundle（约 310KB）提交进仓库，三端壳直接打包它。
改前端后跑 `sync-www.sh` 更新并提交即可。
