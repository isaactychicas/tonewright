import AppKit
import WebKit
import Security
import JavaScriptCore
import UniformTypeIdentifiers

typealias Reply = (Any?, String?) -> Void

let hxResources = "/Applications/Line6/HX Edit.app/Contents/Resources"
let keychainService = "app.tonewright.claude"
let keychainAccount = "api-key"

// MARK: Keychain (the key is never logged or sent to the page)
enum KeyStore {
    static func has() -> Bool {
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                kSecAttrService as String: keychainService,
                                kSecAttrAccount as String: keychainAccount,
                                kSecReturnAttributes as String: true,
                                kSecMatchLimit as String: kSecMatchLimitOne]
        return SecItemCopyMatching(q as CFDictionary, nil) == errSecSuccess
    }
    static func read() -> String? {
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                kSecAttrService as String: keychainService,
                                kSecAttrAccount as String: keychainAccount,
                                kSecReturnData as String: true,
                                kSecMatchLimit as String: kSecMatchLimitOne]
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }
    static func save(_ key: String) -> Bool {
        let base: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                   kSecAttrService as String: keychainService,
                                   kSecAttrAccount as String: keychainAccount]
        let data = Data(key.utf8)
        let st = SecItemUpdate(base as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if st == errSecSuccess { return true }
        var add = base
        add[kSecValueData as String] = data
        return SecItemAdd(add as CFDictionary, nil) == errSecSuccess
    }
    static func clear() {
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                kSecAttrService as String: keychainService,
                                kSecAttrAccount as String: keychainAccount]
        SecItemDelete(q as CFDictionary)
    }
}

// MARK: Operations
final class Bridge {
    weak var webView: WKWebView?
    let appRoot: URL
    var savedHlx = Set<String>()
    var streams = [String: ClaudeStream]()

    init(appRoot: URL) { self.appRoot = appRoot }

    static var userRigsDir: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Tonewright/rigs", isDirectory: true)
    }
    static func validId(_ s: String) -> Bool {
        s.range(of: "^[a-z0-9-]{1,80}$", options: .regularExpression) != nil
    }

    func handle(op: String, args: [String: Any], reply: @escaping Reply) {
        func ok(_ v: Any = ["ok": true]) { reply(v, nil) }
        func fail(_ m: String) { reply(nil, m) }
        switch op {
        case "catalog":
            DispatchQueue.global(qos: .userInitiated).async {
                let r = Bridge.readCatalog()
                DispatchQueue.main.async { switch r { case .success(let v): ok(v); case .failure(let e): fail(e.message) } }
            }
        case "rigsList":
            ok(rigsList())
        case "rigSave":
            guard let rig = args["rig"] as? [String: Any], let id = rig["id"] as? String, Bridge.validId(id) else {
                return fail("That rig has no valid id. Use lowercase letters, numbers and dashes.") }
            do {
                let dir = Bridge.userRigsDir
                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                let data = try JSONSerialization.data(withJSONObject: rig, options: [.prettyPrinted, .sortedKeys])
                try data.write(to: dir.appendingPathComponent(id + ".json"), options: .atomic)
                ok()
            } catch { fail("The rig could not be saved.") }
        case "rigDelete":
            guard let id = args["id"] as? String, Bridge.validId(id) else { return fail("That rig id is not valid.") }
            let f = Bridge.userRigsDir.appendingPathComponent(id + ".json")
            guard FileManager.default.fileExists(atPath: f.path) else { return fail("Only rigs you saved can be deleted.") }
            do { try FileManager.default.trashItem(at: f, resultingItemURL: nil); ok() }
            catch { fail("The rig could not be moved to the Trash.") }
        case "saveFile":
            guard let name = args["name"] as? String, let b64 = args["base64"] as? String,
                  let data = Data(base64Encoded: b64) else { return fail("Nothing to save.") }
            let clean = (name as NSString).lastPathComponent.replacingOccurrences(of: "/", with: "-")
            let panel = NSSavePanel()
            panel.nameFieldStringValue = clean.isEmpty ? "Untitled" : clean
            panel.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
            panel.canCreateDirectories = true
            panel.allowsOtherFileTypes = true
            let finish: (NSApplication.ModalResponse) -> Void = { [weak self] resp in
                guard resp == .OK, let url = panel.url else { return ok(["saved": false]) }
                do {
                    try data.write(to: url, options: .atomic)
                    if url.pathExtension.lowercased() == "hlx" { self?.savedHlx.insert(url.standardizedFileURL.path) }
                    ok(["saved": true, "path": url.path])
                } catch { fail("The file could not be saved there.") }
            }
            if let w = webView?.window { panel.beginSheetModal(for: w, completionHandler: finish) } else { finish(panel.runModal()) }
        case "openInHxEdit":
            guard let p = args["path"] as? String, p.lowercased().hasSuffix(".hlx"),
                  savedHlx.contains(URL(fileURLWithPath: p).standardizedFileURL.path) else { return fail("Open the saved file in HX Edit.") }
            guard let appURL = NSWorkspace.shared.urlForApplication(withBundleIdentifier: "com.line6.hxedit") else {
                return fail("HX Edit is not installed. Install it from line6.com, then open Tonewright again.") }
            NSWorkspace.shared.open([URL(fileURLWithPath: p)], withApplicationAt: appURL, configuration: NSWorkspace.OpenConfiguration()) { _, err in
                DispatchQueue.main.async { if err == nil { ok() } else { fail("HX Edit could not open that file.") } }
            }
        case "copy":
            guard let t = args["text"] as? String else { return fail("Nothing to copy.") }
            NSPasteboard.general.clearContents(); NSPasteboard.general.setString(t, forType: .string); ok()
        case "openUrl":
            guard let s = args["url"] as? String, let u = URL(string: s), ["http", "https"].contains(u.scheme?.lowercased() ?? ""), u.host != nil
            else { return fail("Only web links can be opened.") }
            NSWorkspace.shared.open(u); ok()
        case "httpJson":
            guard let s = args["url"] as? String else { return fail("That address is not allowed.") }
            HttpJson.fetch(s) { r in DispatchQueue.main.async { switch r { case .success(let v): ok(v); case .failure(let e): fail(e.message) } } }
        case "keyStatus":
            ok(["hasKey": KeyStore.has()])
        case "keySet":
            ok(["hasKey": promptForKey()])
        case "keyClear":
            KeyStore.clear(); ok(["hasKey": false])
        case "claude":
            startClaude(args: args, reply: reply)
        case "claudeStop":
            if let id = Bridge.idString(args["id"]) { streams[id]?.cancel() }
            ok()
        default:
            fail("Unknown operation.")
        }
    }

    // MARK: catalog
    struct Err: Error { let message: String }
    static func readCatalog() -> Result<[String: Any], Err> {
        let missing = Err(message: "HX Edit is not installed. Install it from line6.com, then open Tonewright again.")
        let fm = FileManager.default
        guard let names = try? fm.contentsOfDirectory(atPath: hxResources) else { return .failure(missing) }
        var files = [String: Any]()
        do {
            for n in names.sorted() where n.hasSuffix(".models") {
                files[n] = try jsParse(hxResources + "/" + n)
            }
            let controls = try jsParse(hxResources + "/HelixControls.json")
            return .success(["hxVersion": "", "files": files, "controls": controls])
        } catch { return .failure(missing) }
    }

    // HX Edit's files repeat some keys ("assign"); JSON.parse (last wins) matches Node, Foundation (first wins) does not.
    static func jsParse(_ path: String) throws -> Any {
        let text = try String(contentsOfFile: path, encoding: .utf8)
        guard let ctx = JSContext() else { throw Err(message: "x") }
        ctx.setObject(text, forKeyedSubscript: "t" as NSString)
        guard let v = ctx.evaluateScript("JSON.parse(t)"), ctx.exception == nil, let o = v.toObject() else { throw Err(message: "x") }
        return o
    }

    // MARK: rigs
    func rigsList() -> [Any] {
        var order = [String](); var byId = [String: [String: Any]]()
        func load(_ dir: URL) {
            let names = ((try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? []).filter { $0.hasSuffix(".json") }.sorted()
            for n in names {
                guard let d = try? Data(contentsOf: dir.appendingPathComponent(n)),
                      let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
                      let id = o["id"] as? String else { continue }
                if byId[id] == nil { order.append(id) }
                byId[id] = o
            }
        }
        load(appRoot.appendingPathComponent("rigs"))
        load(Bridge.userRigsDir)
        return order.compactMap { byId[$0] }
    }

    // MARK: key window
    func promptForKey() -> Bool {
        let alert = NSAlert()
        alert.messageText = "Add your Claude API key"
        alert.informativeText = "The key is stored only in this Mac's Keychain and is used only to call Claude. Research is billed to your own Claude API account. Tonewright never shows it again, and it never goes into the page, a log or a file."
        alert.addButton(withTitle: "Save Key")
        alert.addButton(withTitle: "Cancel")
        let field = NSSecureTextField(frame: NSRect(x: 0, y: 0, width: 340, height: 24))
        field.placeholderString = "Paste key here"
        alert.accessoryView = field
        alert.window.initialFirstResponder = field
        NSApp.activate(ignoringOtherApps: true)
        if alert.runModal() == .alertFirstButtonReturn {
            let k = field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
            field.stringValue = ""
            if !k.isEmpty { _ = KeyStore.save(k) }
        }
        return KeyStore.has()
    }

    // MARK: claude
    static func idString(_ v: Any?) -> String? {
        if let s = v as? String { return s }
        if let n = v as? NSNumber { return n.stringValue }
        return nil
    }
    func startClaude(args: [String: Any], reply: @escaping Reply) {
        guard let idRaw = args["id"], let id = Bridge.idString(idRaw) else { return reply(nil, "Missing request id.") }
        guard let body = args["body"] as? [String: Any], let data = try? JSONSerialization.data(withJSONObject: body) else {
            return reply(nil, "That request could not be read.") }
        guard let key = KeyStore.read() else { return reply(nil, "Add a Claude key first, in the key window.") }
        guard let wv = webView else { return reply(nil, "The window is closed.") }
        let s = ClaudeStream(idValue: idRaw, webView: wv, body: data, key: key) { [weak self] result in
            self?.streams[id] = nil
            reply(result, nil)
        }
        streams[id] = s
        s.start()
    }
}
