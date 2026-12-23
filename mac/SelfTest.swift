import AppKit
import WebKit

// Hidden: `Tonewright --self-test [--dump-catalog <file>] [--picture <png>]`. No dialogs, no user files, never reads or changes a key.
final class SelfTest {
    let wv: WKWebView
    var started = false, finished = false
    init(webView: WKWebView) {
        wv = webView
        DispatchQueue.main.asyncAfter(deadline: .now() + 45) { [weak self] in self?.fail("timeout") }
    }
    func fail(_ why: String) {
        if finished { return }; finished = true
        let d = (try? JSONSerialization.data(withJSONObject: ["pass": false, "error": why], options: [.sortedKeys])) ?? Data()
        print(String(data: d, encoding: .utf8) ?? "{\"pass\":false}"); fflush(stdout); exit(2)
    }
    func call(_ op: String, _ args: [String: Any]) async -> [String: Any] {
        let js = "try { const v = await window.webkit.messageHandlers.tonewright.postMessage({op: op, args: args}); return {ok: true, v: v}; } catch (e) { return {ok: false, e: String((e && e.message) || e)}; }"
        let r = try? await wv.callAsyncJavaScript(js, arguments: ["op": op, "args": args], in: nil, contentWorld: .page)
        return (r as? [String: Any]) ?? ["ok": false, "e": "no reply"]
    }
    func begin() {
        if started { return }; started = true
        Task { @MainActor in
            var checks = [String: Any]()
            var pass = true
            func rec(_ k: String, _ ok: Bool, _ extra: [String: Any] = [:]) {
                var d = extra; d["ok"] = ok; checks[k] = d; if !ok { pass = false }
            }
            let href = (try? await wv.callAsyncJavaScript("return location.href", arguments: [:], in: nil, contentWorld: .page)) as? String ?? ""
            rec("pageLoaded", href.hasPrefix("tonewright://app/"), ["href": href])
            let trav = (try? await wv.callAsyncJavaScript("try { return (await fetch('tonewright://app/..%2f..%2f..%2fetc/hosts')).status } catch (e) { return -1 }", arguments: [:], in: nil, contentWorld: .page)) as? Int ?? -2
            rec("traversalRefused", trav != 200, ["status": trav])

            let cat = await call("catalog", [:])
            if let v = cat["v"] as? [String: Any], cat["ok"] as? Bool == true {
                let files = v["files"] as? [String: Any] ?? [:]
                rec("catalog", !files.isEmpty && v["controls"] != nil && v["hxVersion"] is String, ["files": files.count])
                if let p = dumpCatalogPath, let d = try? JSONSerialization.data(withJSONObject: v) { try? d.write(to: URL(fileURLWithPath: p)) }
            } else { rec("catalog", false, ["error": cat["e"] ?? "?"]) }

            let rigs = await call("rigsList", [:])
            let rl = rigs["v"] as? [Any]
            rec("rigsList", rigs["ok"] as? Bool == true && rl != nil, ["count": rl?.count ?? -1])

            let good = await call("httpJson", ["url": "https://itunes.apple.com/search?term=brewster&limit=1"])
            let gv = good["v"] as? [String: Any]
            rec("httpJsonAllowed", good["ok"] as? Bool == true && gv?["results"] != nil, good["ok"] as? Bool == true ? [:] : ["error": good["e"] ?? "?"])
            let bad = await call("httpJson", ["url": "https://example.com/data.json"])
            rec("httpJsonRefused", bad["ok"] as? Bool == false, ["error": bad["e"] ?? ""])
            let bad2 = await call("httpJson", ["url": "http://itunes.apple.com/search?term=a"])
            rec("httpJsonHttpRefused", bad2["ok"] as? Bool == false)

            let rs = await call("rigSave", ["rig": ["id": "Bad/../Id"]])
            rec("rigSaveBadId", rs["ok"] as? Bool == false, ["error": rs["e"] ?? ""])

            let ks = await call("keyStatus", [:])
            rec("keyStatus", ks["ok"] as? Bool == true && (ks["v"] as? [String: Any])?["hasKey"] is Bool)

            let home = (try? await wv.callAsyncJavaScript("for (let i = 0; i < 100; i++) { if (document.querySelector('[data-rig]')) break; await new Promise(r => setTimeout(r, 50)) } const b = document.querySelector('[data-rig]'); if (b) b.click(); return !!b", arguments: [:], in: nil, contentWorld: .page)) as? Bool ?? false
            rec("homeOpensPatch", home)
            let drawn = (try? await wv.callAsyncJavaScript("for (let i = 0; i < 100; i++) { if (document.querySelectorAll('[data-switch]').length) break; await new Promise(r => setTimeout(r, 50)) } return document.querySelectorAll('[data-switch]').length", arguments: [:], in: nil, contentWorld: .page)) as? Int ?? 0
            rec("boardDrawn", drawn > 0, ["switches": drawn])
            if let i = cliArgs.firstIndex(of: "--picture"), i + 1 < cliArgs.count {
                let img = try? await wv.takeSnapshot(configuration: nil)
                let png = img?.tiffRepresentation.flatMap { NSBitmapImageRep(data: $0)?.representation(using: .png, properties: [:]) }
                rec("picture", (try? png?.write(to: URL(fileURLWithPath: cliArgs[i + 1]))) != nil)
            }

            finished = true
            let out: [String: Any] = ["pass": pass, "checks": checks]
            if let d = try? JSONSerialization.data(withJSONObject: out, options: [.sortedKeys]), let s = String(data: d, encoding: .utf8) { print(s) }
            fflush(stdout)
            exit(pass ? 0 : 1)
        }
    }
}
