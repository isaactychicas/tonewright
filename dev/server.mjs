// Development server for Tonewright: serves app/ and stands in for the Mac app's operations.
// Node built-ins only. Listens on 127.0.0.1 only. Never calls the real Claude API.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCatalog, HX } from './catalog.mjs';
import { fakeClaude } from './fake-claude.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(here, '..', 'app');
const BUNDLED = path.join(APP, 'rigs');
const USER_RIGS = process.env.TONEWRIGHT_RIGS_DIR || path.join(here, '.rigs');
const FAKE = process.env.TONEWRIGHT_FAKE_CLAUDE === '1';
const FAKE_DELAY = Number(process.env.TONEWRIGHT_FAKE_DELAY ?? 700);
const ID = /^[a-z0-9-]{1,80}$/;
const MAX_BODY = 2 * 1024 * 1024;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json' };
const HOSTS = { 'itunes.apple.com': null, 'www.youtube.com': '/oembed', 'open.spotify.com': '/oembed' };

class Refused extends Error { constructor(msg, status = 400) { super(msg); this.status = status; } }

const send = (res, status, data, extra = {}) => {
  const body = Buffer.from(JSON.stringify(data));
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-length': body.length, ...extra });
  res.end(body);
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > MAX_BODY) { reject(new Refused('That request is too large.', 413)); req.destroy(); } else chunks.push(c); });
    req.on('end', () => {
      try { const t = Buffer.concat(chunks).toString('utf8'); resolve(t ? JSON.parse(t) : {}); }
      catch { reject(new Refused('The request was not valid JSON.')); }
    });
    req.on('error', reject);
  });
}

// ---- operations ----
const readRigs = dir => {
  let names; try { names = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort(); } catch { return []; }
  const out = [];
  for (const f of names) { try { const r = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); if (r && typeof r === 'object' && !Array.isArray(r)) out.push(r); } catch { /* skip unreadable */ } }
  return out;
};
const checkId = id => { if (typeof id !== 'string' || !ID.test(id)) throw new Refused('A rig id can use lowercase letters, numbers and dashes, up to 80 characters.'); return id; };

function allowedUrl(u) {
  let url; try { url = new URL(u); } catch { throw new Refused('That is not a web address.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !Object.hasOwn(HOSTS, url.hostname) || (HOSTS[url.hostname] && url.pathname !== HOSTS[url.hostname]))
    throw new Refused('That address is not one Tonewright may look up.');
  return url;
}

async function httpJson(url0) {
  let url = allowedUrl(url0);
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15000), headers: { accept: 'application/json' } }).catch(e => { throw new Refused(e?.name === 'TimeoutError' ? 'The lookup took too long.' : 'The lookup could not connect. Check your internet.', 502); });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { url = allowedUrl(new URL(res.headers.get('location'), url).href); continue; }
    if (!res.ok) throw new Refused(`The lookup service answered ${res.status}.`, 502);
    const reader = res.body.getReader(); const parts = []; let n = 0;
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      n += value.length; if (n > MAX_BODY) { reader.cancel(); throw new Refused('The lookup answer was too large.', 502); }
      parts.push(value);
    }
    try { return JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { throw new Refused('The lookup did not answer in a form Tonewright understands.', 502); }
  }
  throw new Refused('The lookup went through too many redirects.', 502);
}

let fakeRun = null;
async function claude(args, res, req) {
  if (!FAKE) throw new Refused('Add a key in the Mac app.', 501);
  const body = args?.body;
  if (!body || !Array.isArray(body.messages) || !body.messages.length) throw new Refused('The request has no messages.');
  if (body.messages.length === 1 || !fakeRun) {
    const rig = JSON.parse(fs.readFileSync(path.join(BUNDLED, 'lincoln-brewster.json'), 'utf8'));
    fakeRun = fakeClaude(rig, { delay: FAKE_DELAY });
  }
  let closed = false; res.on('close', () => { closed = true; });
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  try { await fakeRun(body, e => { if (closed) throw new Error('closed'); res.write(`data: ${JSON.stringify(e)}\n\n`); }); } catch { /* client left */ }
  if (!closed) res.end();
}

const ops = {
  async catalog() {
    if (!fs.existsSync(HX)) throw new Refused('HX Edit is not installed. Install it from line6.com, then open Tonewright again.');
    return readCatalog();
  },
  async rigsList() {
    const byId = new Map(); const loose = [];
    for (const r of [...readRigs(BUNDLED), ...readRigs(USER_RIGS)]) typeof r.id === 'string' ? byId.set(r.id, r) : loose.push(r);
    return [...byId.values(), ...loose];
  },
  async rigSave({ rig } = {}) {
    if (!rig || typeof rig !== 'object' || Array.isArray(rig)) throw new Refused('There is no rig to save.');
    const id = checkId(rig.id);
    fs.mkdirSync(USER_RIGS, { recursive: true });
    const file = path.join(USER_RIGS, `${id}.json`), tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(rig, null, 2)); fs.renameSync(tmp, file);
    return { ok: true };
  },
  async rigDelete({ id } = {}) {
    fs.rmSync(path.join(USER_RIGS, `${checkId(id)}.json`), { force: true });
    return { ok: true };
  },
  httpJson: ({ url } = {}) => httpJson(url),
  async keyStatus() { return { hasKey: FAKE }; },
  async keySet() { throw new Refused('Add a key in the Mac app.'); },
  async keyClear() { return { hasKey: false }; },
};

// ---- static files ----
function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed.' }, { allow: 'GET, HEAD' });
  let rel; try { rel = decodeURIComponent(url.pathname); } catch { return send(res, 400, { error: 'Bad address.' }); }
  if (rel.includes('\0') || rel.includes('\\')) return send(res, 400, { error: 'Bad address.' });
  if (rel.endsWith('/')) rel += 'index.html';
  const root = fs.realpathSync(APP);
  let file; try { file = fs.realpathSync(path.join(root, rel)); } catch { return send(res, 404, { error: 'Not found.' }); }
  if (file !== root && !file.startsWith(root + path.sep)) return send(res, 403, { error: 'Not allowed.' });
  let st; try { st = fs.statSync(file); } catch { return send(res, 404, { error: 'Not found.' }); }
  if (!st.isFile()) return send(res, 404, { error: 'Not found.' });
  res.writeHead(200, { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'content-length': st.size, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

export function createDevServer() {
  let allowed = new Set();
  const server = http.createServer(async (req, res) => {
    try {
      const origin = req.headers.origin;
      if (!allowed.has(req.headers.host) || (origin !== undefined && !allowed.has(origin.replace(/^http:\/\//, '')))) return send(res, 403, { error: 'Only this computer may use the dev server.' });
      const url = new URL(req.url, 'http://x');
      if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url);
      if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' }, { allow: 'POST' });
      const op = url.pathname.slice(5), args = await readBody(req);
      if (op === 'claude') return await claude(args, res, req);
      if (!Object.hasOwn(ops, op)) return send(res, 404, { error: `There is no "${op}" operation.` });
      send(res, 200, await ops[op](args));
    } catch (e) {
      if (res.headersSent) return res.end();
      send(res, e instanceof Refused ? e.status : 500, { error: e instanceof Refused ? e.message : 'The dev server hit a problem.' });
    }
  });
  server.start = (port = 4173) => new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const p = server.address().port;
      allowed = new Set([`127.0.0.1:${p}`, `localhost:${p}`]);
      resolve(p);
    });
  });
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = await createDevServer().start(process.env.PORT === undefined ? 4173 : Number(process.env.PORT));
  console.log(`Tonewright dev server: http://127.0.0.1:${port}/${FAKE ? '  (fake Claude on)' : ''}`);
}
