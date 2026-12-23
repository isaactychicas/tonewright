import Foundation
import WebKit

// MARK: httpJson (GET, https, allow-listed hosts, redirects re-checked)
final class HttpJson: NSObject, URLSessionDataDelegate {
    static func allowed(_ u: URL) -> Bool {
        guard u.scheme?.lowercased() == "https", u.user == nil, u.password == nil, u.port == nil || u.port == 443,
              let h = u.host?.lowercased() else { return false }
        switch h {
        case "itunes.apple.com": return true
        case "www.youtube.com", "open.spotify.com": return u.path == "/oembed"
        default: return false
        }
    }
    static func fetch(_ s: String, completion: @escaping (Result<Any, Bridge.Err>) -> Void) {
        guard let u = URL(string: s), allowed(u) else { return completion(.failure(.init(message: "That address is not allowed."))) }
        let f = HttpJson(completion)
        let cfg = URLSessionConfiguration.ephemeral
        cfg.timeoutIntervalForRequest = 15; cfg.timeoutIntervalForResource = 15
        cfg.httpCookieStorage = nil; cfg.urlCache = nil
        let q = OperationQueue(); q.maxConcurrentOperationCount = 1
        let session = URLSession(configuration: cfg, delegate: f, delegateQueue: q)
        var req = URLRequest(url: u); req.httpMethod = "GET"; req.setValue("application/json", forHTTPHeaderField: "Accept")
        session.dataTask(with: req).resume()
        session.finishTasksAndInvalidate()
    }
    private var buf = Data(); private var status = 0; private var refused = false; private var tooBig = false
    private var done: ((Result<Any, Bridge.Err>) -> Void)?
    private init(_ c: @escaping (Result<Any, Bridge.Err>) -> Void) { done = c }
    func urlSession(_ s: URLSession, task: URLSessionTask, willPerformHTTPRedirection r: HTTPURLResponse, newRequest req: URLRequest, completionHandler ch: @escaping (URLRequest?) -> Void) {
        if let u = req.url, HttpJson.allowed(u) { ch(req) } else { refused = true; ch(nil); task.cancel() }
    }
    func urlSession(_ s: URLSession, dataTask: URLSessionDataTask, didReceive r: URLResponse, completionHandler ch: @escaping (URLSession.ResponseDisposition) -> Void) {
        status = (r as? HTTPURLResponse)?.statusCode ?? 0
        if r.expectedContentLength > 2_000_000 { tooBig = true; ch(.cancel) } else { ch(.allow) }
    }
    func urlSession(_ s: URLSession, dataTask: URLSessionDataTask, didReceive d: Data) {
        buf.append(d)
        if buf.count > 2_000_000 { tooBig = true; dataTask.cancel() }
    }
    func urlSession(_ s: URLSession, task: URLSessionTask, didCompleteWithError e: Error?) {
        guard let c = done else { return }; done = nil
        func f(_ m: String) { c(.failure(.init(message: m))) }
        if refused { return f("That address is not allowed.") }
        if tooBig { return f("That answer was too large.") }
        if let e = e as NSError? { return f(e.code == NSURLErrorTimedOut ? "That site took too long to answer." : "That site could not be reached.") }
        guard (200..<300).contains(status) else { return f("That site answered with an error (\(status)).") }
        guard let o = try? JSONSerialization.jsonObject(with: buf, options: [.fragmentsAllowed]) else { return f("That site did not answer with JSON.") }
        c(.success(o))
    }
}

// MARK: Claude streaming
final class ClaudeStream: NSObject, URLSessionDataDelegate {
    private let idValue: Any
    private weak var webView: WKWebView?
    private let body: Data
    private let key: String
    private var finish: (([String: Any]) -> Void)?
    private var task: URLSessionDataTask?
    private var session: URLSession?
    // delegate-queue state
    private var status = 0, line = Data(), dataLines = [String](), errBuf = Data()
    // main-thread state
    private var pending = [[String: Any]](), pumping = false, result: [String: Any]?

    init(idValue: Any, webView: WKWebView, body: Data, key: String, finish: @escaping ([String: Any]) -> Void) {
        self.idValue = idValue; self.webView = webView; self.body = body; self.key = key; self.finish = finish
    }
    func start() {
        let cfg = URLSessionConfiguration.ephemeral
        cfg.timeoutIntervalForRequest = 300      // idle: no data for 5 minutes ends it
        cfg.timeoutIntervalForResource = 3600
        cfg.httpCookieStorage = nil; cfg.urlCache = nil
        let q = OperationQueue(); q.maxConcurrentOperationCount = 1; q.qualityOfService = .userInitiated
        session = URLSession(configuration: cfg, delegate: self, delegateQueue: q)
        var r = URLRequest(url: URL(string: "https://api.anthropic.com/v1/messages")!)
        r.httpMethod = "POST"; r.httpBody = body
        r.setValue("application/json", forHTTPHeaderField: "content-type")
        r.setValue(key, forHTTPHeaderField: "x-api-key")
        r.setValue("2026-10-21", forHTTPHeaderField: "anthropic-version")
        r.setValue("text/event-stream", forHTTPHeaderField: "accept")
        task = session!.dataTask(with: r); task!.resume()
    }
    func cancel() { task?.cancel() }

    // delegate queue
    func urlSession(_ s: URLSession, dataTask: URLSessionDataTask, didReceive r: URLResponse, completionHandler ch: @escaping (URLSession.ResponseDisposition) -> Void) {
        status = (r as? HTTPURLResponse)?.statusCode ?? 0; ch(.allow)
    }
    func urlSession(_ s: URLSession, dataTask: URLSessionDataTask, didReceive d: Data) {
        if status != 200 { if errBuf.count < 65536 { errBuf.append(d) }; return }
        for b in d {
            if b == 10 { handleLine(); line.removeAll(keepingCapacity: true) } else { line.append(b) }
        }
    }
    private func handleLine() {
        if line.last == 13 { line.removeLast() }
        guard !line.isEmpty else { return flushEvent() }
        guard let s = String(data: line, encoding: .utf8), s.hasPrefix("data:") else { return }
        var v = s.dropFirst(5); if v.first == " " { v = v.dropFirst() }
        dataLines.append(String(v))
    }
    private func flushEvent() {
        guard !dataLines.isEmpty else { return }
        let payload = dataLines.joined(separator: "\n"); dataLines.removeAll()
        guard let o = (try? JSONSerialization.jsonObject(with: Data(payload.utf8))) as? [String: Any] else { return }
        DispatchQueue.main.async { self.pending.append(o); self.pump() }
    }
    func urlSession(_ s: URLSession, task: URLSessionTask, didCompleteWithError e: Error?) {
        if e == nil && status == 200 { if !line.isEmpty { handleLine() }; flushEvent() }
        var r: [String: Any] = ["status": status]
        if let e = e as NSError? {
            r["status"] = 0
            r["error"] = e.code == NSURLErrorCancelled ? "Stopped."
                : e.code == NSURLErrorTimedOut ? "Claude stopped responding. Try again."
                : "Claude could not be reached. Check your internet connection."
        } else if status != 200 {
            let m = ((try? JSONSerialization.jsonObject(with: errBuf)) as? [String: Any]).flatMap { ($0["error"] as? [String: Any])?["message"] as? String }
            r["error"] = m ?? "Claude returned an error (\(status))."
        }
        DispatchQueue.main.async { self.result = r; self.pump() }
        s.finishTasksAndInvalidate()
    }

    // main thread: deliver events strictly one after another
    private func pump() {
        if pumping { return }
        if pending.isEmpty {
            if let r = result, let f = finish { finish = nil; f(r) }
            return
        }
        guard let wv = webView else { pending.removeAll(); pump(); return }
        pumping = true
        let ev = pending.removeFirst()
        wv.callAsyncJavaScript("window.__claudeEvent(id, ev)", arguments: ["id": idValue, "ev": ev], in: nil, in: .page) { [weak self] _ in
            self?.pumping = false; self?.pump()
        }
    }
}
