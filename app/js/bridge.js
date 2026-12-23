// The one door between the screens and the Mac. Inside the Mac app it talks to Swift;
// in a browser during development it talks to dev/server.mjs. See docs/bridge.md.
const W = () => globalThis.window ?? globalThis;
const handler = () => W().webkit?.messageHandlers?.tonewright;
export const isNative = !!handler();

const BUSY = 'Claude is busy or your limit was reached. Wait a minute and try again.';
const BAD_KEY = 'That Claude key was not accepted. Check it in the key window.';
const plain = e => typeof e === 'string' ? e : e?.message || 'Something went wrong. Try again.';
const asError = e => e instanceof Error ? e : new Error(plain(e));
const claudeMessage = (status, error) => status === 401 ? BAD_KEY : status === 429 ? BUSY
  : error || `Claude could not answer (error ${status ?? 'unknown'}). Try again in a minute.`;

async function nativeCall(op, args = {}) {
  try { return await handler().postMessage({ op, args }); } catch (e) { throw asError(e); }
}

const endpoint = op => new URL(`/api/${op}`, globalThis.location?.href ?? 'http://127.0.0.1:4173/');
async function devCall(op, args = {}) {
  let res;
  try {
    res = await fetch(endpoint(op), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(args) });
  } catch { throw new Error('The dev server is not running. Start it with npm run dev.'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `The dev server answered ${res.status}.`);
  return data;
}
const call = (op, args) => isNative ? nativeCall(op, args) : devCall(op, args);

function toBase64(data) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export const catalog = () => call('catalog');
export const rigsList = () => call('rigsList');
export const rigSave = rig => call('rigSave', { rig });
export const rigDelete = id => call('rigDelete', { id });

export async function saveFile(name, data) {
  if (isNative) return nativeCall('saveFile', { name, base64: toBase64(data) });
  const blob = new Blob([data], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return { saved: true, path: name };
}
export const openInHxEdit = path => isNative ? nativeCall('openInHxEdit', { path }) : Promise.reject(new Error('Open the saved file in HX Edit.'));
export async function copy(text) {
  if (isNative) return nativeCall('copy', { text });
  try { await navigator.clipboard.writeText(text); } catch { throw new Error('The browser did not allow copying. Select the text and copy it by hand.'); }
  return { ok: true };
}
export async function openUrl(url) {
  if (!/^https?:\/\//i.test(String(url))) throw new Error('Only web links can be opened.');
  if (isNative) return nativeCall('openUrl', { url });
  W().open(url, '_blank', 'noopener,noreferrer');
  return { ok: true };
}
export const httpJson = url => call('httpJson', { url });
export const keyStatus = () => call('keyStatus');
export const keySet = () => call('keySet');
export const keyClear = () => call('keyClear');

// ---- Claude ----
const handlers = new Map();
let seq = 0;

function claudeNative(body, onEvent, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Stopped.'));
    W().__claudeEvent = (id, ev) => handlers.get(id)?.(ev);
    const id = `c${++seq}-${Date.now().toString(36)}`;
    let done = false;
    const stop = () => { nativeCall('claudeStop', { id }).catch(() => {}); };
    const finish = (fn, v) => {
      if (done) return; done = true;
      handlers.delete(id); signal?.removeEventListener('abort', onAbort); fn(v);
    };
    const onAbort = () => { stop(); finish(reject, new Error('Stopped.')); };
    handlers.set(id, ev => {
      if (done) return;
      try { onEvent(ev); } catch (e) { stop(); finish(reject, asError(e)); }
    });
    signal?.addEventListener('abort', onAbort, { once: true });
    nativeCall('claude', { id, body }).then(
      r => r?.status === 200 ? finish(resolve) : finish(reject, new Error(claudeMessage(r?.status, r?.error))),
      e => finish(reject, e));
  });
}

async function claudeDev(body, onEvent, signal) {
  if (signal?.aborted) throw new Error('Stopped.');
  const ctl = new AbortController(), onAbort = () => ctl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  const stopped = () => new Error('Stopped.');
  let reader;
  try {
    let res;
    try {
      res = await fetch(endpoint('claude'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: `d${++seq}`, body }), signal: ctl.signal });
    } catch (e) {
      throw signal?.aborted ? stopped() : new Error('The dev server is not running. Start it with npm run dev.');
    }
    if (res.status !== 200) {
      const data = await res.json().catch(() => ({}));
      throw new Error(claudeMessage(res.status, data?.error));
    }
    reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '', data = [];
    const dispatch = () => {
      if (!data.length) return;
      const text = data.join('\n'); data = [];
      let ev; try { ev = JSON.parse(text); } catch { return; }
      onEvent(ev);
    };
    const feed = chunk => {
      buf += chunk;
      let i;
      while ((i = buf.search(/\r\n|\r(?!$)|\n/)) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + (buf.startsWith('\r\n', i) ? 2 : 1));
        if (line === '') dispatch();
        else if (line.startsWith('data:')) data.push(line.slice(line[5] === ' ' ? 6 : 5));
      }
    };
    for (;;) {
      let r;
      try { r = await reader.read(); } catch { throw signal?.aborted ? stopped() : new Error('The connection to Claude was lost. Try again.'); }
      if (r.done) break;
      feed(dec.decode(r.value, { stream: true }));
    }
    feed(dec.decode()); if (buf.startsWith('data:')) feed('\n'); dispatch();
    if (signal?.aborted) throw stopped();
  } catch (e) {
    ctl.abort(); reader?.cancel().catch(() => {});
    throw asError(e);
  } finally { signal?.removeEventListener('abort', onAbort); }
}

export function claude(body, onEvent, { signal } = {}) {
  return isNative ? claudeNative(body, onEvent, signal) : claudeDev(body, onEvent, signal);
}
