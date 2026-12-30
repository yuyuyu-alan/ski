import SwiftUI
import UIKit
import WebKit

@main
struct SkyboundApp: App {
    var body: some Scene {
        WindowGroup { GameView() }
    }
}

private struct GameView: View {
    // Keep the full 540 m course available from the same offline build.
    private let page = Bundle.main.url(
        forResource: ProcessInfo.processInfo.arguments.contains("-FullCourse") ? "summit" : "cut",
        withExtension: "html"
    )
    @State private var failed = false

    var body: some View {
        Group {
            if let page, !failed {
                GameSurface(page: page) { failed = true }
                    .ignoresSafeArea()
            } else {
                VStack(spacing: 20) {
                    Text("雪道加载失败").font(.title2.bold())
                    if page == nil {
                        Text("缺少游戏资源，请重新安装应用。")
                    } else {
                        Button("重新加载") { failed = false }
                            .buttonStyle(.borderedProminent)
                    }
                }
            }
        }
        .statusBarHidden()
        .persistentSystemOverlays(.hidden)
    }
}

private struct GameSurface: UIViewRepresentable {
    let page: URL
    let onFailure: () -> Void
    @Environment(\.scenePhase) private var scenePhase

    func makeCoordinator() -> Coordinator {
        Coordinator(page: page, onFailure: onFailure)
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default() // Persist the game's localStorage.
        configuration.userContentController.add(context.coordinator, name: "haptic")

        // WebKit schedules the WebGL canvas on its own display clock.
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.navigationDelegate = context.coordinator
        view.allowsLinkPreview = false
        view.scrollView.isScrollEnabled = false
        view.scrollView.bounces = false
        view.scrollView.pinchGestureRecognizer?.isEnabled = false
        view.scrollView.contentInsetAdjustmentBehavior = .never
        view.loadFileURL(page, allowingReadAccessTo: page)
        return view
    }

    func updateUIView(_ view: WKWebView, context: Context) {
        if scenePhase != .active {
            view.evaluateJavaScript("window.skyPause?.()", completionHandler: nil)
        }
    }

    static func dismantleUIView(_ view: WKWebView, coordinator: Coordinator) {
        view.navigationDelegate = nil
        view.configuration.userContentController.removeScriptMessageHandler(forName: "haptic")
        view.stopLoading()
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
        private let page: URL
        private let onFailure: () -> Void
        private var recovered = false
        // Keep the feedback generators for the lifetime of this game
        // surface. A landing no longer allocates one on the main thread.
        private let takeoff = UIImpactFeedbackGenerator(style: .light)
        private let landing = UIImpactFeedbackGenerator(style: .medium)
        private let selection = UISelectionFeedbackGenerator()
        private let warning = UINotificationFeedbackGenerator()

        init(page: URL, onFailure: @escaping () -> Void) {
            self.page = page
            self.onFailure = onFailure
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            guard let url = action.request.url, url.isFileURL, action.targetFrame?.isMainFrame == true else {
                return .cancel
            }
            return url.standardizedFileURL.path == page.standardizedFileURL.path ? .allow : .cancel
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            // Recover once automatically. Repeated failures require an explicit retry.
            guard !recovered else {
                onFailure()
                return
            }
            recovered = true
            webView.loadFileURL(page, allowingReadAccessTo: page)
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            handle(error)
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            handle(error)
        }

        private func handle(_ error: Error) {
            if (error as? URLError)?.code == .cancelled { return }
            if (error as? WKError)?.code == .webContentProcessTerminated { return }
            onFailure()
        }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard message.frameInfo.isMainFrame, let event = message.body as? String else { return }
            switch event {
            case "jump": takeoff.impactOccurred()
            case "prepareLanding": landing.prepare()
            case "land": landing.impactOccurred()
            case "crystal": selection.selectionChanged()
            case "crash": warning.notificationOccurred(.warning)
            default: break
            }
        }
    }
}
