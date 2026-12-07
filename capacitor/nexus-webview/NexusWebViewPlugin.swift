import Foundation
import Capacitor
import WebKit

/// Scaffold for the App Store build. The website never compiles this file.
/// A real WKWebView is the top-level browser, so X-Frame-Options does not apply.
/// Copy it into the Capacitor iOS app target and register it as NexusWebView.
/// See README.md in this folder.
@objc(NexusWebViewPlugin)
public class NexusWebViewPlugin: CAPPlugin, CAPBridgedPlugin, WKNavigationDelegate {
    public let identifier = "NexusWebViewPlugin"
    public let jsName = "NexusWebView"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "load", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "reload", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "suspend", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "resume", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "destroy", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setFrame", returnType: CAPPluginReturnPromise)
    ]

    private var webView: WKWebView?
    private var lastURL: URL?
    private let maxDownloadBytes = 2 * 1024 * 1024

    @objc func load(_ call: CAPPluginCall) {
        guard let raw = call.getString("url"), let url = URL(string: raw), let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https" else {
            call.reject("Missing http(s) url")
            return
        }
        lastURL = url
        let view = ensureWebView()
        view.isHidden = false
        view.load(URLRequest(url: url))
        call.resolve()
    }

    @objc func reload(_ call: CAPPluginCall) {
        ensureWebView().reload()
        call.resolve()
    }

    @objc func stop(_ call: CAPPluginCall) {
        webView?.stopLoading()
        call.resolve()
    }

    @objc func suspend(_ call: CAPPluginCall) {
        webView?.stopLoading()
        webView?.isHidden = true
        call.resolve()
    }

    @objc func resume(_ call: CAPPluginCall) {
        guard let view = webView else {
            call.resolve()
            return
        }
        view.isHidden = false
        if view.url == nil, let lastURL = lastURL {
            view.load(URLRequest(url: lastURL))
        }
        call.resolve()
    }

    @objc func destroy(_ call: CAPPluginCall) {
        webView?.stopLoading()
        webView?.removeFromSuperview()
        webView = nil
        call.resolve()
    }

    @objc func setFrame(_ call: CAPPluginCall) {
        let x = call.getDouble("x") ?? 0
        let y = call.getDouble("y") ?? 0
        let width = call.getDouble("width") ?? 0
        let height = call.getDouble("height") ?? 0
        webView?.frame = CGRect(x: x, y: y, width: width, height: height)
        call.resolve()
    }

    public func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        emit(url: webView.url, title: webView.title, loading: true)
    }

    public func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        emit(url: webView.url, title: webView.title, loading: false)
    }

    public func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        notifyListeners("error", data: ["url": webView.url?.absoluteString ?? "", "message": error.localizedDescription])
        emit(url: webView.url, title: webView.title, loading: false)
    }

    public func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        let mime = navigationResponse.response.mimeType ?? ""
        let isAttachment = (navigationResponse.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition")?.lowercased().contains("attachment") == true
        if isAttachment || (!mime.isEmpty && !navigationResponse.canShowMIMEType) {
            decisionHandler(.cancel)
            if let url = navigationResponse.response.url {
                deliverDownload(url: url, mime: mime)
            }
            return
        }
        decisionHandler(.allow)
    }

    private func ensureWebView() -> WKWebView {
        if let webView = webView { return webView }
        let view = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
        view.navigationDelegate = self
        view.allowsBackForwardNavigationGestures = true
        bridge?.webView?.superview?.addSubview(view)
        webView = view
        return view
    }

    private func emit(url: URL?, title: String?, loading: Bool) {
        notifyListeners("state", data: [
            "url": url?.absoluteString ?? "",
            "title": title ?? "",
            "loading": loading,
            "canGoBack": webView?.canGoBack ?? false,
            "canGoForward": webView?.canGoForward ?? false
        ])
    }

    /// Hands a small file to the page as base64. The Browser writes it into Downloads.
    /// Larger files should be streamed to disk by a later version of this plugin.
    private func deliverDownload(url: URL, mime: String) {
        let task = URLSession.shared.dataTask(with: url) { [weak self] data, response, error in
            guard let self = self else { return }
            if let error = error {
                self.notifyListeners("error", data: ["url": url.absoluteString, "message": error.localizedDescription])
                return
            }
            guard let data = data, data.count <= self.maxDownloadBytes else {
                self.notifyListeners("error", data: ["url": url.absoluteString, "message": "That file is too large for the scaffold download path."])
                return
            }
            let name = response?.suggestedFilename ?? url.lastPathComponent
            self.notifyListeners("download", data: [
                "url": url.absoluteString,
                "filename": name,
                "mime": mime,
                "base64": data.base64EncodedString()
            ])
        }
        task.resume()
    }
}
