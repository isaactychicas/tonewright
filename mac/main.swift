import AppKit
import WebKit
import UniformTypeIdentifiers

let cliArgs = CommandLine.arguments
let isSelfTest = cliArgs.contains("--self-test")
var dumpCatalogPath: String? = nil
if let i = cliArgs.firstIndex(of: "--dump-catalog"), i + 1 < cliArgs.count { dumpCatalogPath = cliArgs[i + 1] }

let csp = "default-src 'self'; img-src 'self' data: https://*.mzstatic.com; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; connect-src 'self'"

// MARK: tonewright://app/... served from Contents/Resources/app
final class AppSchemeHandler: NSObject, WKURLSchemeHandler {
    let root: URL
    let realRoot: String
    init(root: URL) {
        self.root = root
        self.realRoot = root.resolvingSymlinksInPath().standardizedFileURL.path
    }
    static let mime: [String: String] = [
        "html": "text/html; charset=utf-8", "htm": "text/html; charset=utf-8",
        "js": "text/javascript; charset=utf-8", "mjs": "text/javascript; charset=utf-8",
        "css": "text/css; charset=utf-8", "json": "application/json; charset=utf-8",
        "svg": "image/svg+xml", "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg",
        "gif": "image/gif", "webp": "image/webp", "ico": "image/x-icon", "woff2": "font/woff2", "woff": "font/woff",
        "wav": "audio/wav", "mp3": "audio/mpeg", "m4a": "audio/mp4", "txt": "text/plain; charset=utf-8",
        "map": "application/json; charset=utf-8", "wasm": "application/wasm"]

    func fileURL(for url: URL) -> URL? {
        guard url.host?.lowercased() == "app" else { return nil }
        let path = url.path.removingPercentEncoding ?? url.path
        if path.contains("\0") || path.contains("\\") { return nil }
        var parts = [String]()
        for p in path.split(separator: "/", omittingEmptySubsequences: true) {
            if p == "." || p == ".." { return nil }
            parts.append(String(p))
        }
        if parts.isEmpty { parts = ["index.html"] }
        var f = root
        for p in parts { f.appendPathComponent(p) }
        let real = f.resolvingSymlinksInPath().standardizedFileURL
        guard real.path.hasPrefix(realRoot + "/") else { return nil }
        var isDir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: real.path, isDirectory: &isDir), !isDir.boolValue else { return nil }
        return real
    }

    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        func respond(_ code: Int, _ type: String, _ data: Data) {
            let h = ["Content-Type": type, "Content-Length": String(data.count), "Content-Security-Policy": csp,
                     "X-Content-Type-Options": "nosniff", "Cache-Control": "no-cache"]
            task.didReceive(HTTPURLResponse(url: task.request.url!, statusCode: code, httpVersion: "HTTP/1.1", headerFields: h)!)
            task.didReceive(data); task.didFinish()
        }
        guard task.request.httpMethod == "GET", let u = task.request.url, let f = fileURL(for: u),
              let data = try? Data(contentsOf: f) else { return respond(404, "text/plain; charset=utf-8", Data("Not found".utf8)) }
        respond(200, AppSchemeHandler.mime[f.pathExtension.lowercased()] ?? "application/octet-stream", data)
    }
    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {}
}

// MARK: App
final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply {
    var window: NSWindow!
    var webView: WKWebView!
    var bridge: Bridge!
    var selfTest: SelfTest?

    func applicationDidFinishLaunching(_ n: Notification) {
        let resources = Bundle.main.resourceURL ?? URL(fileURLWithPath: ".")
        let appRoot = resources.appendingPathComponent("app", isDirectory: true)
        bridge = Bridge(appRoot: appRoot)

        let cfg = WKWebViewConfiguration()
        cfg.setURLSchemeHandler(AppSchemeHandler(root: appRoot), forURLScheme: "tonewright")
        cfg.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "tonewright")
        cfg.websiteDataStore = isSelfTest ? .nonPersistent() : .default()
        webView = WKWebView(frame: .zero, configuration: cfg)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        if ProcessInfo.processInfo.environment["TONEWRIGHT_DEBUG"] != nil { webView.isInspectable = true }
        bridge.webView = webView

        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1280, height: 820),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "Tonewright"
        window.contentMinSize = NSSize(width: 1060, height: 700)
        window.isReleasedWhenClosed = false
        window.contentView = webView
        if isSelfTest {
            selfTest = SelfTest(webView: webView)
        } else {
            buildMenus()
            window.center()
            window.setFrameAutosaveName("TonewrightMainWindow")
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
        }
        webView.load(URLRequest(url: URL(string: "tonewright://app/index.html")!))
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { true }

    // Only the main frame of tonewright://app may call the bridge.
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        let o = m.frameInfo.securityOrigin
        guard m.frameInfo.isMainFrame, o.protocol == "tonewright", o.host == "app",
              let d = m.body as? [String: Any], let op = d["op"] as? String else { return replyHandler(nil, "Not allowed.") }
        bridge.handle(op: op, args: d["args"] as? [String: Any] ?? [:], reply: replyHandler)
    }

    // MARK: navigation lock
    func webView(_ wv: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let u = a.request.url else { return decisionHandler(.cancel) }
        if u.scheme == "tonewright" && u.host == "app" { return decisionHandler(.allow) }
        if u.scheme == "about" && u.absoluteString == "about:blank" && !(a.targetFrame?.isMainFrame ?? false) { return decisionHandler(.allow) }
        if ["http", "https"].contains(u.scheme?.lowercased() ?? "") && !isSelfTest { NSWorkspace.shared.open(u) }
        decisionHandler(.cancel)
    }
    func webView(_ wv: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        if let u = a.request.url, ["http", "https"].contains(u.scheme?.lowercased() ?? ""), !isSelfTest { NSWorkspace.shared.open(u) }
        return nil
    }
    func webView(_ wv: WKWebView, didFinish n: WKNavigation!) { selfTest?.begin() }
    func webView(_ wv: WKWebView, didFail n: WKNavigation!, withError e: Error) { selfTest?.fail("navigation: \(e.localizedDescription)") }
    func webView(_ wv: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { selfTest?.fail("navigation: \(e.localizedDescription)") }

    // MARK: file inputs (audio / WAV)
    func webView(_ wv: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler ch: @escaping ([URL]?) -> Void) {
        guard f.securityOrigin.protocol == "tonewright", f.securityOrigin.host == "app" else { return ch(nil) }
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection = p.allowsMultipleSelection
        panel.canChooseDirectories = false
        panel.canChooseFiles = true
        panel.allowedContentTypes = [.audio, .wav, .mp3, .mpeg4Audio, .aiff]
        panel.message = "Choose an audio file"
        let done: (NSApplication.ModalResponse) -> Void = { ch($0 == .OK ? panel.urls : nil) }
        if let w = wv.window { panel.beginSheetModal(for: w, completionHandler: done) } else { done(panel.runModal()) }
    }
    func webView(_ wv: WKWebView, runJavaScriptAlertPanelWithMessage msg: String, initiatedByFrame f: WKFrameInfo, completionHandler ch: @escaping () -> Void) {
        let a = NSAlert(); a.messageText = msg; a.runModal(); ch()
    }
    func webView(_ wv: WKWebView, runJavaScriptConfirmPanelWithMessage msg: String, initiatedByFrame f: WKFrameInfo, completionHandler ch: @escaping (Bool) -> Void) {
        let a = NSAlert(); a.messageText = msg; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Cancel")
        ch(a.runModal() == .alertFirstButtonReturn)
    }

    // MARK: menus
    func buildMenus() {
        let main = NSMenu()
        func item(_ m: NSMenu, _ t: String, _ sel: Selector?, _ k: String = "", _ mods: NSEvent.ModifierFlags = .command) {
            let i = m.addItem(withTitle: t, action: sel, keyEquivalent: k); i.keyEquivalentModifierMask = mods
        }
        func submenu(_ title: String) -> NSMenu {
            let mi = NSMenuItem(); main.addItem(mi)
            let m = NSMenu(title: title); mi.submenu = m; return m
        }
        let app = submenu("Tonewright")
        item(app, "About Tonewright", #selector(NSApplication.orderFrontStandardAboutPanel(_:)))
        app.addItem(.separator())
        item(app, "Hide Tonewright", #selector(NSApplication.hide(_:)), "h")
        item(app, "Hide Others", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option])
        item(app, "Show All", #selector(NSApplication.unhideAllApplications(_:)))
        app.addItem(.separator())
        item(app, "Quit Tonewright", #selector(NSApplication.terminate(_:)), "q")
        let file = submenu("File")
        item(file, "Close", #selector(NSWindow.performClose(_:)), "w")
        let edit = submenu("Edit")
        item(edit, "Undo", Selector(("undo:")), "z")
        item(edit, "Redo", Selector(("redo:")), "z", [.command, .shift])
        edit.addItem(.separator())
        item(edit, "Cut", #selector(NSText.cut(_:)), "x")
        item(edit, "Copy", #selector(NSText.copy(_:)), "c")
        item(edit, "Paste", #selector(NSText.paste(_:)), "v")
        item(edit, "Select All", #selector(NSText.selectAll(_:)), "a")
        let view = submenu("View")
        item(view, "Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f", [.command, .control])
        let win = submenu("Window")
        item(win, "Minimize", #selector(NSWindow.performMiniaturize(_:)), "m")
        item(win, "Zoom", #selector(NSWindow.performZoom(_:)))
        win.addItem(.separator())
        item(win, "Bring All to Front", #selector(NSApplication.arrangeInFront(_:)))
        NSApp.mainMenu = main
        NSApp.windowsMenu = win
    }
}

let application = NSApplication.shared
let appDelegate = AppDelegate()
application.delegate = appDelegate
application.setActivationPolicy(isSelfTest ? .accessory : .regular)
application.run()
