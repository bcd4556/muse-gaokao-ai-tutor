import SwiftUI

/// 高中错题AI讲解 — iOS 客户端（自签版，WKWebView 壳）。
/// 界面为内置 www 的同一套前端（clients/www）；数据与 AI 连
/// 「客户端」页里设置的服务端 actions 地址（localStorage）。
@main
struct GaokaoTutorApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
                .ignoresSafeArea(.container, edges: .bottom)
        }
    }
}
