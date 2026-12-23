# 激活 GitHub Actions 三端自动打包（只需一次）

Muse 的 GitHub 连接器没有 workflows 权限，无法直接写入
`.github/workflows/`（GitHub 返回 403）。工作流文件已备好在本目录
`clients/ci/build-clients.yml`，在 GitHub 网页端把它放到正确位置即可：

1. 打开仓库 https://github.com/bcd4556/muse-gaokao-ai-tutor
2. 点 **Add file → Create new file**，文件名填
   `.github/workflows/build-clients.yml`
3. 把 `clients/ci/build-clients.yml` 的内容整段粘贴进去，Commit。
   （或在网页端打开该文件，点编辑把路径改成上面的位置。）
4. 提交后 Actions 自动运行：并行打包 PC（Win/mac/Linux）、安卓 APK、
   iOS 未签名 IPA，并发布到 Releases 的 `clients-latest`。
   应用内「客户端」页的下载链接随即生效。
5. 之后每次改动 `clients/**` 并推送，都会自动重新打包覆盖
   `clients-latest`；也可到 Actions 页手动 Run workflow。

本地已实际打包交付的文件（不依赖 CI）：安卓 APK、PC 便携版
（Windows/macOS/Linux，Electron 官方发行包 + 内置前端）。
iOS 未签名 IPA 必须在 macOS/Xcode 环境编译，只能由上面的 CI 产出。
