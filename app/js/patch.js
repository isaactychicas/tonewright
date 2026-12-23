import * as bridge from './bridge.js';
// The finished patch: pedalboard, snapshots, chain, settings, cab files and saving.
import { DEFAULT_SETUP, prepare, setValue, valueAt, enabledAt, validate } from './engine.js';
import { buildHlx, patchName } from './helix.js';
import { makeHelixIr } from './wav.js';
import { board, lit } from './switches.js';
import { drawHelix, paramIds, esc, kindColour, sign } from './pedalboard.js';

const PICKUPS = { single: 'Single coils', humbucker: 'Humbuckers' };
const OUTPUT = { pa: 'PA or headphones', 'amp-return': 'Power amp and speaker', 'amp-front': 'Front of my own amp' };
const PROOF = { documented: 'Documented', estimate: 'Our estimate', yours: 'Yours' };
let app, catalog, page, base, rig, notes, setup, edits, view, saved = null, message = '';

const storeKey = () => `tonewright.${base.id}`;
function remember() { try { localStorage.setItem(storeKey(), JSON.stringify({ setup, edits })); } catch { /* storage is optional */ } }
function recall() { try { return JSON.parse(localStorage.getItem(storeKey())) || {}; } catch { return {}; } }

// The researched rig is never changed: your setup and edits are replayed on top of it.
function rebuild() {
  ({ rig, notes } = prepare(base, setup, catalog));
  for (const e of edits) {
    const b = rig.chain.find(x => x.id === e.id);
    if (!b || !rig.snapshots[e.snap]) continue;
    if ('enabled' in e) (rig.snapshots[e.snap].blocks ??= {})[b.id] = e.enabled;
    else if (e.param in b.helix.params) setValue(rig, b, e.param, e.value, e.snap);
  }
  if (!rig.chain.some(b => b.id === view.pick)) view.pick = (rig.chain.find(b => catalog.get(b.helix.model).kind === 'amp') || rig.chain[0]).id;
}
function edit(e) {
  edits = edits.filter(o => !(o.id === e.id && o.param === e.param && o.snap === e.snap));
  edits.push(e); saved = null; message = '';
  rebuild(); remember();
}
// Opens a rig in `el`, a fresh element. `page` has { note, replay }.
export function openPatch(el, r, cat, opts = {}) {
  app = el; catalog = cat; page = opts; base = r;
  const old = recall();
  setup = { ...DEFAULT_SETUP, ...old.setup }; edits = Array.isArray(old.edits) ? old.edits : [];
  view = { snap: 0, pick: null }; saved = null; message = '';
  listen(el); rebuild(); draw();
}

const select = (name, label, options, value) => `<label>${label}<select data-set="${name}">${Object.entries(options).map(([v, t]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;

function settingRow(b, m, id) {
  const p = m.params.get(id), v = valueAt(rig, b, id, view.snap), choices = catalog.choices(p), fid = `p-${id}`;
  const name = `<label for="${fid}">${esc(p.name)}</label>`;
  if (p.valueType === 2) return `<div class="row">${name}<input id="${fid}" type="checkbox" data-param="${id}"${v ? ' checked' : ''}><output>${v ? 'On' : 'Off'}</output></div>`;
  if (choices) return `<div class="row wide">${name}<select id="${fid}" data-param="${id}">${choices.map(c => `<option value="${c.value}"${c.value === Math.round(v) ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}</select></div>`;
  return `<div class="row">${name}<input id="${fid}" type="range" min="${p.min}" max="${p.max}" step="${p.valueType === 0 ? 1 : (p.max - p.min) / 200}" value="${v}" data-param="${id}"><output>${esc(catalog.format(p, v))}</output></div>`;
}

function details() {
  const b = rig.chain.find(x => x.id === view.pick), m = catalog.get(b.helix.model), on = enabledAt(rig, b, view.snap);
  const sources = (b.sources || []).map(id => (rig.sources || []).find(s => s.id === id)).filter(Boolean);
  return `<section class="about"><p class="role"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${sign(m.kind)}"/></svg>${esc(b.role)}</p>
      <h2>${esc(b.gear)}</h2><p>On your Helix this is <b>${esc(m.name)}</b>, ${on ? 'on' : 'off'} in ${esc(rig.snapshots[view.snap].name)}.</p>
      <p>${esc(b.reason)}</p>
      <p class="proof ${esc(b.evidence)}">${PROOF[b.evidence] || PROOF.estimate}${sources.length ? ': ' : ''}${sources.map(s => `<button class="link" data-url="${esc(s.url)}">${esc(s.title)}</button>${s.unchecked ? ' (link not checked)' : ''}`).join(', ')}</p></section>
    <section class="settings" aria-label="Settings"><h3>Settings</h3>${paramIds(b, m).map(id => settingRow(b, m, id)).join('')}</section>`;
}

function footnote() {
  const { left } = board(rig, catalog);
  const pedal = rig.chain.filter(b => b.helix.pedal).map(b => b.role);
  return [rig.snapshots.length > 1 && 'Snapshots on the pedal: press Bank up and Bank down together', pedal.length && `Expression pedal: ${pedal.join(', ').toLowerCase()}`, left.length && `No switch left for: ${left.map(b => b.label || b.role).join(', ')}`]
    .filter(Boolean).map(t => `<span>${esc(t)}</span>`).join('');
}

function yourRig() {
  const t = Math.round(rig.tempo * 10) / 10, cabs = base.cabs || [], ir = setup.ir;
  return `<div class="yours"><section><h3>Your rig</h3><div class="picks">${select('pickups', 'Your pickups', PICKUPS, setup.pickups)}${select('output', 'You play through', OUTPUT, setup.output)}
      <label>Tempo for the delays<span class="tempo"><input type="number" data-set="tempo" min="20" max="240" step="0.5" value="${t}"><button data-do="half">Half</button><button data-do="double">Double</button></span></label></div></section>
    <section><h3>Speaker cab</h3>${setup.output !== 'pa' ? '<p>Not needed here: your own speaker does this job.</p>' : `
      ${ir ? `<p>Using <b>${esc(ir.name)}</b> from IR slot ${ir.slot}. Import the cab file into that slot in HX Edit, then load the patch. <button class="link" data-do="noir">Go back to the Helix cab</button></p>`
        : `<p>The patch uses a cab already inside your Helix, so it works right away. ${cabs.length ? 'For a closer match, try one of these free recordings:' : 'You can use your own cab recording instead.'}</p>
      ${cabs.length ? `<ul class="cabs">${cabs.map(c => `<li><button class="link" data-url="${esc(c.url)}">${esc(c.title)}</button> by ${esc(c.author)}. ${esc(c.why)} ${esc(c.terms)}.</li>`).join('')}</ul>` : ''}
      <div class="picks"><label>Helix IR slot<input type="number" id="slot" min="1" max="128" value="1"></label><label class="file">Choose the cab file (WAV)<input type="file" accept=".wav,audio/wav" data-ir></label></div>`}`}</section></div>`;
}

async function useCab(file) {
  const slot = Math.round(Number(app.querySelector('#slot').value));
  try {
    if (!(slot >= 1 && slot <= 128)) throw new Error('The IR slot must be between 1 and 128.');
    const ir = makeHelixIr(await file.arrayBuffer(), file.name.replace(/\.wav$/i, ''));
    const r = await bridge.saveFile(`${ir.name}.wav`, ir.bytes);
    if (!r?.saved) return;
    setup = { ...setup, ir: { name: ir.name, uuid: ir.uuid, slot } }; saved = null;
    message = `Cab file saved. Import it into IR slot ${slot} in HX Edit.`;
    remember(); rebuild();
  } catch (e) { message = e.message; }
  draw();
}

function draw() {
  const focus = document.activeElement?.closest?.('[data-switch],[data-snap],[data-pick],[data-param],[data-set],[data-do]');
  const back = focus && ['switch', 'snap', 'pick', 'param', 'set', 'do'].filter(k => focus.dataset[k]).map(k => `[data-${k}="${CSS.escape(focus.dataset[k])}"]`)[0];
  const problems = validate(rig, catalog).errors;
  app.innerHTML = `<main><div class="top"><div><h1>${esc(rig.song || rig.artist)}</h1><p>${rig.song ? `${esc(rig.artist)}. ` : ''}${esc(rig.summary)}</p></div>
        <div class="acts">${edits.length ? '<button data-do="undo">Undo changes</button>' : ''}<button class="main" data-do="save"${problems.length ? ' disabled' : ''}>Save patch</button>
        ${saved && bridge.isNative ? '<button data-do="hx">Open in HX Edit</button>' : ''}</div></div>
      ${page.note ? `<p class="note">${esc(page.note)} ${page.onResearch ? '<button class="link" data-do="research">Research this song</button>' : ''}</p>` : ''}
      <p class="say" role="status">${esc(message || problems[0] || '')}</p>
      <div class="snaps" role="group" aria-label="Snapshots">${rig.snapshots.map((x, i) => `<button data-snap="${i}" aria-pressed="${i === view.snap}"><b>${esc(x.name)}</b><span>${esc(x.note || `Snapshot ${i + 1}`)}</span></button>`).join('')}</div>
      <div class="rug"><div id="board">${drawHelix(rig, catalog, view)}</div></div>
      <p class="foot">${footnote()}</p>
      <div class="chain" aria-label="Signal chain">${rig.chain.map(b => { const k = catalog.get(b.helix.model).kind; return `<button data-pick="${esc(b.id)}" aria-pressed="${b.id === view.pick}" class="${enabledAt(rig, b, view.snap) ? '' : 'off'}" style="--c:${kindColour(k)}">${esc(b.label || b.role)}</button>`; }).join('')}</div>
      <div class="detail">${details()}</div>
      ${yourRig()}
      ${notes.length ? `<ul class="notes">${notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}</main>`;
  if (back) (app.querySelector(`#board ${back}`) && focus.closest('svg') ? app.querySelector(`#board ${back}`) : [...app.querySelectorAll(back)].at(-1))?.focus({ preventScroll: true });
}

function press(n) {
  const sw = board(rig, catalog).switches.get(+n);
  view.pick = sw.id;
  edit({ id: sw.id, enabled: !lit(rig, sw, view.snap), snap: view.snap });
  draw();
}
async function act(what) {
  try {
    if (what === 'undo') { edits = []; saved = null; message = 'Back to the researched settings.'; remember(); rebuild(); }
    if (what === 'research') return page.onResearch();
    if (what === 'noir') setup = { ...setup, ir: null };
    if (what === 'half' || what === 'double') {
      const t = rig.tempo * (what === 'half' ? .5 : 2);
      if (t < 20 || t > 240) message = 'Tempo must be between 20 and 240.'; else setup = { ...setup, tempo: t };
    }
    if (['noir', 'half', 'double'].includes(what)) { saved = null; remember(); rebuild(); }
    if (what === 'save') {
      const r = await bridge.saveFile(`${patchName(rig)}.hlx`, JSON.stringify(buildHlx(rig, catalog), null, 1));
      if (r?.saved) { saved = r.path; message = 'Patch saved. In HX Edit, pick an empty preset and choose Import.'; }
    }
    if (what === 'hx') await bridge.openInHxEdit(saved);
  } catch (e) { message = e.message; }
  draw();
}

const readInput = el => el.type === 'checkbox' ? el.checked : Number(el.value);
function listen(el) {
  el.addEventListener('click', e => {
    const t = e.target.closest('[data-switch],[data-snap],[data-pick],[data-do],[data-url]');
    if (!t) return;
    if (t.dataset.switch) press(t.dataset.switch);
    else if (t.dataset.snap) { view.snap = +t.dataset.snap; draw(); }
    else if (t.dataset.pick) { view.pick = t.dataset.pick; draw(); }
    else if (t.dataset.url) bridge.openUrl(t.dataset.url).catch(err => { message = err.message; draw(); });
    else act(t.dataset.do);
  });
  el.addEventListener('keydown', e => {
    const t = e.target.closest('g[role=button]');
    if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); t.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
  });
  el.addEventListener('input', e => {
    const r = e.target;
    if (r.type !== 'range') return;
    const b = rig.chain.find(x => x.id === view.pick);
    edit({ id: b.id, param: r.dataset.param, value: readInput(r), snap: view.snap });
    r.nextElementSibling.textContent = catalog.format(catalog.get(b.helix.model).params.get(r.dataset.param), readInput(r));
    document.getElementById('board').innerHTML = drawHelix(rig, catalog, view);
  });
  el.addEventListener('change', e => {
    const { set, param } = e.target.dataset;
    if ('ir' in e.target.dataset) { if (e.target.files[0]) useCab(e.target.files[0]); return; }
    if (set) {
      const n = Number(e.target.value);
      if (set === 'tempo' && !(n >= 20 && n <= 240)) { message = 'Tempo must be between 20 and 240.'; return draw(); }
      setup = { ...setup, [set]: set === 'tempo' ? n : e.target.value }; saved = null; message = ''; remember(); rebuild(); }
    else if (!param) return;
    else if (param && e.target.type !== 'range') edit({ id: view.pick, param, value: readInput(e.target), snap: view.snap });
    draw();
  });
}
