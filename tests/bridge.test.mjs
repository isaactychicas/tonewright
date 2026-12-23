import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readCatalog, HX } from '../dev/catalog.mjs';
import { Catalog } from '../app/js/catalog.js';
import { research } from '../app/js/research.js';

const skipHx = !existsSync(HX) && 'HX Edit is not installed';
const rigs = mkdtempSync(path.join(tmpdir(), 'tonewright-rigs-'));
let base, child;

const post = (op, args = {}, headers = {}) => fetch(`${base}/api/${op}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(args) });
// fetch will not let us set Host, so raw requests are used for Host and Origin tests.
const raw = (port, lines) => new Promise(resolve => {
  const s = net.connect(port, '127.0.0.1', () => s.write(lines.join('\r\n') + '\r\n\r\n'));
  let out = ''; s.on('data', d => out += d); s.on('close', () => resolve(out));
});

before(async () => {
  child = spawn(process.execPath, [path.join(import.meta.dirname, '../dev/server.mjs')], {
    env: { ...process.env, PORT: '0', TONEWRIGHT_FAKE_CLAUDE: '1', TONEWRIGHT_FAKE_DELAY: '0', TONEWRIGHT_RIGS_DIR: rigs }, stdio: ['ignore', 'pipe', 'inherit'] });
  const line = await new Promise((resolve, reject) => {
    let t = ''; child.stdout.on('data', d => { t += d; const m = /127\.0\.0\.1:(\d+)/.exec(t); if (m) resolve(m[1]); });
    child.on('exit', c => reject(new Error(`dev server exited ${c}`)));
  });
  base = `http://127.0.0.1:${line}`;
});
after(() => { child?.kill(); rmSync(rigs, { recursive: true, force: true }); });

const port = () => Number(new URL(base).port);

test('dev server: catalog has the shape readCatalog returns', { skip: skipHx }, async () => {
  const r = await post('catalog'); assert.equal(r.status, 200);
  const j = await r.json(); assert.deepEqual(Object.keys(j).sort(), ['controls', 'files', 'hxVersion']);
  assert.ok(Object.keys(j.files).length > 0);
});

test('dev server: rigsList merges bundled and saved, saved wins, bad files skipped', async () => {
  let list = await (await post('rigsList')).json();
  assert.ok(list.some(r => r.id === 'lincoln-brewster'));
  assert.equal((await (await post('rigSave', { rig: { id: 'my-rig', title: 'Mine' } })).json()).ok, true);
  assert.equal((await (await post('rigSave', { rig: { id: 'lincoln-brewster', title: 'Replaced' } })).json()).ok, true);
  writeFileSync(path.join(rigs, 'broken.json'), '{nope');
  list = await (await post('rigsList')).json();
  assert.equal(list.find(r => r.id === 'my-rig').title, 'Mine');
  assert.equal(list.filter(r => r.id === 'lincoln-brewster').length, 1);
  assert.equal(list.find(r => r.id === 'lincoln-brewster').title, 'Replaced');
  assert.equal((await (await post('rigDelete', { id: 'lincoln-brewster' })).json()).ok, true);
  list = await (await post('rigsList')).json();
  assert.notEqual(list.find(r => r.id === 'lincoln-brewster').title, 'Replaced');
});

test('dev server: rigSave refuses bad ids and writes nothing', async () => {
  const before = readdirSync(rigs).sort();
  for (const id of ['../evil', 'UPPER', 'a/b', '', 'x'.repeat(81), 'dot.dot', 5, null, undefined]) {
    const r = await post('rigSave', { rig: { id } }); assert.equal(r.status, 400, String(id)); assert.ok((await r.json()).error);
  }
  assert.equal((await post('rigDelete', { id: '../x' })).status, 400);
  assert.equal((await post('rigSave', { rig: 'text' })).status, 400);
  assert.deepEqual(readdirSync(rigs).sort(), before);
  assert.ok(!existsSync(path.join(rigs, '..', 'evil.json')));
});

test('dev server: httpJson refuses hosts and addresses that are not allowed', async () => {
  for (const url of ['https://example.com/x', 'http://itunes.apple.com/search', 'https://itunes.apple.com.evil.com/x', 'https://user@itunes.apple.com/x',
    'https://www.youtube.com/watch?v=1', 'https://open.spotify.com/track/1', 'https://itunes.apple.com:8443/x', 'file:///etc/passwd', 'nonsense', 'https://127.0.0.1/']) {
    const r = await post('httpJson', { url }); assert.equal(r.status, 400, url);
  }
});

test('dev server: keys and unknown operations', async () => {
  assert.deepEqual(await (await post('keyStatus')).json(), { hasKey: true });
  assert.deepEqual(await (await post('keyClear')).json(), { hasKey: false });
  const r = await post('keySet'); assert.equal(r.status, 400); assert.equal((await r.json()).error, 'Add a key in the Mac app.');
  assert.equal((await post('constructor')).status, 404);
  assert.equal((await fetch(`${base}/api/catalog`)).status, 405);
});

test('dev server: serves app files with MIME types and no caching', async () => {
  const r = await fetch(`${base}/js/bridge.js`); assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /^text\/javascript/); assert.equal(r.headers.get('cache-control'), 'no-store');
  const h = await fetch(`${base}/`); assert.match(h.headers.get('content-type'), /^text\/html/);
  assert.equal((await fetch(`${base}/nothing.js`)).status, 404);
});

test('dev server: path traversal is refused', async () => {
  for (const p of ['/../package.json', '/%2e%2e/package.json', '/js/..%2f..%2fpackage.json', '/..%5cpackage.json', '/%00', '/js/%2e%2e/%2e%2e/dev/server.mjs']) {
    const out = await raw(port(), [`GET ${p} HTTP/1.1`, `Host: 127.0.0.1:${port()}`, 'Connection: close']);
    assert.ok(!/"name": "tonewright"|createDevServer/.test(out), p);
    assert.match(out, /^HTTP\/1\.1 (400|403|404)/, p);
  }
});

test('dev server: foreign Host or Origin is refused', async () => {
  const p = port(), req = (host, origin) => raw(p, ['POST /api/rigsList HTTP/1.1', `Host: ${host}`, ...(origin ? [`Origin: ${origin}`] : []), 'Content-Type: application/json', 'Content-Length: 2', 'Connection: close', '', '{}']);
  assert.match(await req('evil.example', null), /^HTTP\/1\.1 403/);
  assert.match(await req(`127.0.0.1:${p}`, 'https://evil.example'), /^HTTP\/1\.1 403/);
  assert.match(await req(`127.0.0.1:${p}`, 'null'), /^HTTP\/1\.1 403/);
  assert.match(await req(`localhost:${p}`, `http://localhost:${p}`), /^HTTP\/1\.1 200/);
  assert.match(await req(`127.0.0.1:${p}`, `http://127.0.0.1:${p}`), /^HTTP\/1\.1 200/);
  assert.match(await raw(p, ['GET / HTTP/1.1', 'Host: evil.example', 'Connection: close']), /^HTTP\/1\.1 403/);
  assert.equal((await post('rigsList', {}, { origin: 'https://evil.example' })).status, 403);
});

// ---- bridge.js, dev transport ----
async function devBridge(url = base) {
  delete globalThis.window; globalThis.location = { href: `${url}/` };
  return import('../app/js/bridge.js?dev');
}

test('bridge (dev): is not native, simple calls reach the server', async () => {
  const b = await devBridge();
  assert.equal(b.isNative, false);
  assert.ok((await b.rigsList()).length >= 1);
  assert.deepEqual(await b.keyStatus(), { hasKey: true });
  await assert.rejects(b.httpJson('https://example.com/'), /not one Tonewright may look up/);
  await assert.rejects(b.rigSave({ id: 'Bad Id' }), /rig id/);
  await assert.rejects(b.keySet(), /Add a key in the Mac app/);
  await assert.rejects(b.openInHxEdit('/x.hlx'), /Open the saved file in HX Edit/);
});

test('bridge (dev): a full research() run through claude()', { skip: skipHx }, async () => {
  const b = await devBridge();
  const cat = new Catalog(readCatalog()), steps = [];
  let events = 0;
  const r = await research({ song: 'Oxygen', artist: 'Test Band' }, cat, (body, onEvent) => b.claude(body, e => { events++; onEvent(e); }), { onStep: s => steps.push(s.kind) });
  assert.equal(r.rig.song, 'Oxygen'); assert.ok(r.rig.chain.length > 3); assert.ok(events > 10);
  assert.ok(steps.includes('search') && steps.includes('read'));
});

// A server that writes the stream in awkward pieces.
async function streamServer(chunks, { status = 200, hold = false } = {}) {
  const s = http.createServer((req, res) => {
    req.resume(); req.on('end', async () => {
      res.writeHead(status, { 'content-type': status === 200 ? 'text/event-stream' : 'application/json' });
      for (const c of chunks) { res.write(c); await new Promise(r => setTimeout(r, 5)); }
      if (!hold) res.end();
    });
    res.on('close', () => s.closed?.());
  });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  return { s, url: `http://127.0.0.1:${s.address().port}` };
}

test('bridge (dev): SSE split across chunks, characters and CRLF', async () => {
  const bytes = Buffer.from('data: {"n":1,"t":"caf\u00e9 \u2603"}\n\n: comment\r\ndata: {"n":2}\r\n\r\ndata: {"n":\ndata: 3}\n\ndata: {"n":4}');
  const pieces = []; for (let i = 0; i < bytes.length; i += 3) pieces.push(bytes.subarray(i, i + 3));
  const { s, url } = await streamServer(pieces);
  try {
    const b = await devBridge(url), got = [];
    await b.claude({ messages: [] }, e => got.push(e));
    assert.deepEqual(got, [{ n: 1, t: 'caf\u00e9 \u2603' }, { n: 2 }, { n: 3 }, { n: 4 }]);
  } finally { s.close(); }
});

test('bridge (dev): an error from onEvent rejects and stops the stream', async () => {
  let closed; const gone = new Promise(r => closed = r);
  const { s, url } = await streamServer(Array.from({ length: 50 }, (_, i) => `data: {"i":${i}}\n\n`), { hold: true });
  s.closed = closed;
  try {
    const b = await devBridge(url); let n = 0;
    await assert.rejects(b.claude({}, () => { if (++n === 2) throw new Error('boom'); }), /boom/);
    assert.equal(n, 2); await gone;
  } finally { s.closeAllConnections(); s.close(); }
});

test('bridge (dev): abort rejects with Stopped. and closes the stream', async () => {
  let closed; const gone = new Promise(r => closed = r);
  const { s, url } = await streamServer(['data: {"a":1}\n\n'], { hold: true });
  s.closed = closed;
  try {
    const b = await devBridge(url), ctl = new AbortController(), got = [];
    const p = b.claude({}, e => { got.push(e); ctl.abort(); }, { signal: ctl.signal });
    await assert.rejects(p, e => e.message === 'Stopped.');
    await gone; assert.deepEqual(got, [{ a: 1 }]);
    await assert.rejects(b.claude({}, () => {}, { signal: AbortSignal.abort() }), /^Error: Stopped\.$/);
  } finally { s.closeAllConnections(); s.close(); }
});

test('bridge (dev): 401 and 429 get plain-language messages, other errors use the API message', async () => {
  for (const [status, re] of [[401, /key was not accepted/], [429, /busy or your limit/], [500, /Overloaded/]]) {
    const { s, url } = await streamServer([JSON.stringify({ error: 'Overloaded' })], { status });
    try { await assert.rejects((await devBridge(url)).claude({}, () => {}), re); } finally { s.close(); }
  }
});

// ---- bridge.js, native transport ----
function nativeStub(onClaude) {
  const calls = [];
  const win = { webkit: { messageHandlers: { tonewright: { postMessage: async m => { calls.push(m); return onClaude(m, win, calls); } } } } };
  return { win, calls };
}
async function nativeBridge(stub) {
  globalThis.window = stub.win; delete globalThis.location;
  return import(`../app/js/bridge.js?native${Math.random()}`);
}
const tick = () => new Promise(r => setTimeout(r, 0));

test('bridge (native): posts {op,args}, passes replies and rejections through, encodes saveFile', async () => {
  const stub = nativeStub(async m => { if (m.op === 'copy') throw 'Nope, plainly.'; return { echo: m.op, args: m.args }; });
  const b = await nativeBridge(stub);
  assert.equal(b.isNative, true);
  assert.deepEqual(await b.rigDelete('x'), { echo: 'rigDelete', args: { id: 'x' } });
  await assert.rejects(b.copy('t'), /^Error: Nope, plainly\.$/);
  await b.saveFile('a.hlx', 'h\u00e9'); await b.saveFile('b.bin', new Uint8Array([0, 255, 1]));
  assert.equal(stub.calls.at(-2).args.base64, Buffer.from('h\u00e9').toString('base64'));
  assert.equal(stub.calls.at(-1).args.base64, 'AP8B');
  await assert.rejects(b.openUrl('file:///x'), /web links/);
});

test('bridge (native): events arrive in order, then the promise resolves', async () => {
  const stub = nativeStub(async (m, win) => {
    if (m.op !== 'claude') return {};
    for (let i = 0; i < 5; i++) { win.__claudeEvent(m.args.id, { i }); if (i === 2) await tick(); }
    win.__claudeEvent('someone-else', { i: 99 });
    return { status: 200 };
  });
  const b = await nativeBridge(stub), got = [];
  assert.equal(await b.claude({ model: 'm' }, e => got.push(e.i)), undefined);
  assert.deepEqual(got, [0, 1, 2, 3, 4]);
  assert.deepEqual(stub.calls[0].args.body, { model: 'm' });
});

test('bridge (native): an error thrown by onEvent rejects, stops the stream, and later events are ignored', async () => {
  const stub = nativeStub(async (m, win) => {
    if (m.op === 'claudeStop') return { ok: true };
    for (let i = 0; i < 4; i++) { win.__claudeEvent(m.args.id, { i }); await tick(); }
    return { status: 200 };
  });
  const b = await nativeBridge(stub), got = [];
  await assert.rejects(b.claude({}, e => { got.push(e.i); if (e.i === 1) throw new Error('bad event'); }), /bad event/);
  await tick(); await tick(); await tick(); await tick();
  assert.deepEqual(got, [0, 1]);
  const id = stub.calls[0].args.id;
  assert.ok(stub.calls.some(c => c.op === 'claudeStop' && c.args.id === id));
});

test('bridge (native): 401, 429 and API messages', async () => {
  for (const [r, re] of [[{ status: 401, error: 'invalid x-api-key' }, /key was not accepted\. Check it in the key window\.$/], [{ status: 429 }, /busy or your limit was reached\. Wait a minute and try again\.$/], [{ status: 529, error: 'Overloaded' }, /^Error: Overloaded$/], [{ status: 500 }, /could not answer/]]) {
    const b = await nativeBridge(nativeStub(async () => r));
    await assert.rejects(b.claude({}, () => {}), re);
  }
});

test('bridge (native): abort rejects with Stopped., sends claudeStop, and ignores later events', async () => {
  let release, winRef, idRef;
  const stub = nativeStub((m, win) => {
    if (m.op === 'claude') { winRef = win; idRef = m.args.id; return new Promise(r => { release = r; }); }
    return { ok: true };
  });
  const b = await nativeBridge(stub), ctl = new AbortController(), got = [];
  const p = b.claude({}, e => got.push(e), { signal: ctl.signal });
  await tick(); winRef.__claudeEvent(idRef, { a: 1 });
  ctl.abort();
  await assert.rejects(p, e => e.message === 'Stopped.');
  winRef.__claudeEvent(idRef, { a: 2 }); release({ status: 200 }); await tick();
  assert.deepEqual(got, [{ a: 1 }]);
  assert.ok(stub.calls.some(c => c.op === 'claudeStop' && c.args.id === idRef));
  await assert.rejects(b.claude({}, () => {}, { signal: AbortSignal.abort() }), /Stopped\./);
  assert.equal(stub.calls.filter(c => c.op === 'claude').length, 1);
});

test('cleanup of globals', () => { delete globalThis.window; delete globalThis.location; });
