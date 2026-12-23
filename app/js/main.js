// The five pages: home, pedal, song, build, patch.
import * as bridge from './bridge.js';
import { Catalog } from './catalog.js';
import { identify, findRig } from './identify.js';
import { research, brief, extractJson, toRig } from './research.js';
import { analyse, readTags } from './audio.js';
import { esc, drawHelix } from './pedalboard.js';
import { drawAmp, drawCab, drawStomp, drawGear, isAmp, isCab } from './gear.js';
import { openPatch } from './patch.js';

const app = document.getElementById('app');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const PEDALS = [
  { id: 'helix-floor', brand: 'Line 6', name: 'Helix Floor', ready: true },
  { id: 'mooer', brand: 'Mooer', name: 'GE series', ready: false },
];

let catalog, rigs = [], view;
let trip = {};          // what the user picked on the way: pedal, song, audio
let leave = () => {};   // stops whatever the page being left was doing

const pause = (ms) => new Promise((done) => setTimeout(done, ms));
const rigTitle = (r) => r.song || `${r.artist}: ${r.title || 'main rig'}`;
const title = (s) => (s.song ? `${s.song} by ${s.artist}` : s.artist);

function page(name, html) {
  leave();
  leave = () => {};
  const next = document.createElement('div');
  next.className = `page ${name}`;
  next.innerHTML = html;
  view.replaceChildren(next);
  scrollTo(0, 0);
  const h = next.querySelector('h1');
  if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  return next;
}

// ---------- 1. Home ----------
function home() {
  trip = {};
  const el = page('home', `<main>
    <div class="hero">
      <div class="pitch">
        <h1>Play it with the tone on the record</h1>
        <p class="say">Name a song. Tonewright finds the amp, cab and pedals behind it and sets them up on your pedal.</p>
        <button class="go" data-go>Build a patch</button>
      </div>
      <div class="scene" aria-hidden="true">
        <div class="stack">${drawAmp('Marshall Plexi')}${drawCab('4x12')}</div>
        <div class="feet">${drawStomp('BOSS BD-2','drive')}${drawStomp('BOSS DD-3','delay')}${drawStomp('BOSS RV-5','reverb')}</div>
      </div>
    </div>
    <section class="saved">
      <h2>Your patches</h2>
      <ul>${rigs.map((r, i) => `<li><button data-rig="${i}"><b>${esc(rigTitle(r))}</b><span>${esc(r.song ? r.artist : 'Works for any of their songs')}</span></button></li>`).join('')
        || '<li class="none">Patches you build are kept here.</li>'}</ul>
    </section></main>`);
  el.querySelector('[data-go]').onclick = pickPedal;
  el.querySelectorAll('[data-rig]').forEach((b) => { b.onclick = () => ready(rigs[b.dataset.rig]); });
}

// ---------- 2. Pedal ----------
function pickPedal() {
  const el = page('pedals', `<main>
    <h1>Which pedal do you use?</h1>
    <div class="shelf">${PEDALS.map((p) => `
      <button class="unit" data-pedal="${p.id}" ${p.ready ? '' : 'disabled'}>
        <span class="art" aria-hidden="true">${p.ready ? '' : '<svg viewBox="0 0 300 160"><rect x="14" y="22" width="272" height="116" rx="12"/><rect x="34" y="38" width="92" height="46" rx="4"/><circle cx="160" cy="60" r="11"/><circle cx="200" cy="60" r="11"/><circle cx="240" cy="60" r="11"/><circle cx="60" cy="112" r="10"/><circle cx="120" cy="112" r="10"/><circle cx="180" cy="112" r="10"/><circle cx="240" cy="112" r="10"/></svg>'}</span>
        <b>${p.brand} ${p.name}</b>
        <span>${p.ready ? 'Makes a .hlx file for HX Edit' : 'Not ready yet'}</span>
      </button>`).join('')}</div></main>`);
  if (rigs[0]) {
    const art = document.createElement('div');
    art.className = 'mini';
    art.inert = true;
    art.innerHTML = drawHelix(rigs[0], catalog, { snap: 0 });
    el.querySelector('.art').append(art);
  }
  el.querySelector('[data-pedal="helix-floor"]').onclick = () => { trip.pedal = 'helix-floor'; pickSong(); };
}

// ---------- 3. Song ----------
function pickSong() {
  const el = page('song', `<main>
    <h1>What do you want to play?</h1>
    <form class="find">
      <label for="q">Song, artist or a link from YouTube, Spotify or Apple Music</label>
      <div><input id="q" autocomplete="off" spellcheck="false" placeholder="Miraculum Lincoln Brewster"><button class="go">Search</button></div>
    </form>
    <label class="drop"><input type="file" accept="audio/*,video/mp4,video/quicktime,.mp3,.m4a,.wav,.flac,.aif,.aiff,.mp4,.mov">
      <b>Or add the recording</b><span>Drop an audio or video file here, or choose one. It stays on this computer.</span></label>
    <div class="heard" hidden></div>
    <div class="found" aria-live="polite"></div></main>`);
  const q = el.querySelector('#q'), found = el.querySelector('.found');
  const heard = el.querySelector('.heard'), drop = el.querySelector('.drop');
  let turn = 0;

  async function look(text) {
    const mine = ++turn;
    found.innerHTML = '<p class="wait">Searching…</p>';
    try {
      const r = await identify(text, bridge.httpJson);
      if (mine !== turn || !el.isConnected) return;
      show(r, text);
    } catch (e) {
      if (mine === turn) found.innerHTML = `<p class="say">${esc(e.message)}</p>`;
    }
  }

  function show(r, text) {
    const words = (r.query || text).toLowerCase();
    const link = /^https?:/i.test(text) ? text : undefined;
    const general = rigs.filter((x) => !x.song && words.includes(x.artist.toLowerCase()))
      .map((x) => ({ artist: x.artist, song: '', rig: x }));
    const own = r.matches.filter((m) => findRig(rigs, m)?.song);
    const rows = [...own, ...general, ...r.matches.filter((m) => !own.includes(m))];
    if (!rows.length) {
      found.innerHTML = '<p class="say">No song found. Check the spelling, or add the artist’s name.</p>';
      return;
    }
    found.innerHTML = `<h2>Pick the right one</h2><ul>${rows.map((m, i) => {
      const kept = m.rig || findRig(rigs, m);
      const tag = m.rig || (kept && kept.song) ? 'Patch ready' : kept ? 'Artist’s rig ready' : '';
      return `<li><button data-i="${i}">${m.art ? `<img src="${esc(m.art)}" alt="" width="56" height="56">` : '<i></i>'}
        <span><b>${esc(m.song || `${m.artist}’s main live rig`)}</b><span>${esc([m.song && m.artist, m.album, m.year].filter(Boolean).join(', ') || 'Use it for any of their songs')}</span></span>${tag ? `<em>${tag}</em>` : ''}</button></li>`;
    }).join('')}</ul>`;
    found.querySelectorAll('img').forEach((img) => { img.onerror = () => img.replaceWith(document.createElement('i')); });
    found.querySelectorAll('[data-i]').forEach((b) => {
      b.onclick = () => { trip.song = { ...rows[b.dataset.i], rig: undefined, link }; build(); };
    });
  }

  async function listen(file) {
    heard.hidden = false;
    heard.innerHTML = `<p class="wait">Listening to ${esc(file.name)}…</p>`;
    trip.audio = null;
    let tags = {}, text = '';
    try {
      const bytes = await file.arrayBuffer();
      tags = readTags(bytes) || {};
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      let sound;
      try { sound = await ctx.decodeAudioData(bytes); } finally { ctx.close(); }
      const a = analyse(Array.from({ length: Math.min(2, sound.numberOfChannels) }, (_, i) => sound.getChannelData(i)), sound.sampleRate);
      trip.audio = a;
      const top = a.bands.indexOf(Math.max(...a.bands));
      const facts = [
        ['Length', `${Math.floor(a.seconds / 60)}:${String(Math.round(a.seconds % 60)).padStart(2, '0')}`],
        ['Tempo', a.tempo ? `${a.steady ? '' : 'about '}${Math.round(a.tempo)} BPM` : 'No clear beat'],
        ['Strongest in', ['the lows', 'the low mids', 'the mids', 'the upper mids', 'the highs'][top]],
        ['Stereo', a.width > 30 ? 'Wide' : a.width > 12 ? 'Medium' : 'Narrow'],
      ];
      text = `<dl>${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
    } catch (e) {
      text = `<p class="say">${/seconds|silent|quiet/i.test(e.message) ? esc(e.message) : 'This file could not be played. Try an MP3, M4A, WAV or MP4.'}</p>`;
    }
    if (!el.isConnected) return;
    heard.innerHTML = `<h2>${esc(tags.song || file.name)}</h2>${text}
      ${tags.song ? '' : '<p class="say">The file does not say which song it is. Type the song name above and press Search.</p>'}`;
    if (tags.song) { q.value = [tags.song, tags.artist].filter(Boolean).join(' '); look(q.value); } else q.focus();
  }

  el.querySelector('form').onsubmit = (e) => { e.preventDefault(); if (q.value.trim()) look(q.value.trim()); else q.focus(); };
  el.querySelector('[type=file]').onchange = (e) => { if (e.target.files[0]) listen(e.target.files[0]); };
  el.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  el.ondragleave = () => drop.classList.remove('over');
  el.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) listen(e.dataTransfer.files[0]); };
  q.focus();
}

// ---------- 4. Build ----------
function build() {
  const s = trip.song;
  const rig = findRig(rigs, s);
  const own = rig && (rig.song || !s.song);
  const el = page('build', `<main>
    <div class="top"><h1>${esc(title(s))}</h1><div class="acts"></div></div>
    <p class="say" aria-live="polite"></p>
    <div class="work"><div class="rug floor"></div><ol class="log" aria-label="What has been done"></ol></div></main>`);
  if (own) lay(el, rig, {});
  else if (rig) choose(el, rig);
  else choose(el, null);
}

const tell = (el, text) => { el.querySelector('.say').textContent = text; };
function log(el, html, kind = '') {
  const list = el.querySelector('.log');
  const li = document.createElement('li');
  li.className = kind;
  li.innerHTML = html;
  list.append(li);
  list.scrollTop = list.scrollHeight;
  return li;
}

// Nothing is saved for this song yet: research it, or start from the artist's own rig.
function choose(el, rig) {
  const s = trip.song;
  tell(el, rig ? `Nobody has researched this song here yet. ${s.artist}’s main rig is ready to use now.`
    : 'This song is new here, so its gear has to be looked up first.');
  const floor = el.querySelector('.floor');
  el.querySelector('.work').classList.add('asking');
  floor.innerHTML = `<div class="ways">
    ${rig ? `<section><h2>Use ${esc(s.artist)}’s main rig</h2><p>Free and instant. The tempo is set from your recording when it is steady.</p><button class="go" data-use>Use this rig</button></section>` : ''}
    <section><h2>Research this song</h2><p>Claude searches the web for the amp, cab and pedals on this recording. It usually costs well under a dollar on your own Claude key.</p><button class="${rig ? 'plain' : 'go'}" data-research>Research with Claude</button> <button class="link" data-key>Add or change the key</button></section>
    <section><h2>Use your own Claude app</h2><p>Copy the request into Claude, then paste the whole answer here. No key needed.</p><button class="plain" data-brief>Copy the request</button>
      <label class="paste">Claude’s answer<textarea rows="4" spellcheck="false"></textarea></label><button class="plain" data-paste>Build from the answer</button><p class="say" role="status"></p></section></div>`;
  const on = (sel, fn) => { const b = floor.querySelector(sel); if (b) b.onclick = fn; };
  const status = floor.querySelector('[role=status]');
  on('[data-use]', () => lay(el, rig, { general: true }));
  on('[data-research]', () => study(el));
  on('[data-key]', () => bridge.keySet());
  on('[data-brief]', async () => {
    try { await bridge.copy(brief(wanted(), catalog)); status.textContent = 'Copied. Paste it into Claude.'; } catch { status.textContent = 'Could not copy the request.'; }
  });
  on('[data-paste]', async () => {
    try {
      const { rig: made, errors } = toRig(extractJson(floor.querySelector('textarea').value), catalog, s, null);
      if (errors.length) throw new Error(`The answer needs fixing: ${errors[0]}`);
      await keep(made);
      lay(el, made, { fresh: true });
    } catch (e) { status.textContent = e.message; }
  });
}

const wanted = () => ({ song: trip.song.song, artist: trip.song.artist, album: trip.song.album, year: trip.song.year, link: trip.song.link, audio: trip.audio || undefined });

async function keep(rig) {
  await bridge.rigSave(rig);
  rigs = [...rigs.filter((r) => r.id !== rig.id), rig];
}

// Live research: every line in the log is something Claude really did.
async function study(el) {
  const stop = new AbortController();
  leave = () => stop.abort();
  el.querySelector('.work').classList.remove('asking');
  el.querySelector('.floor').innerHTML = `<div class="searching"><div class="stack ghost">${drawAmp('amp')}${drawCab('4x12')}</div></div>`;
  el.querySelector('.log').replaceChildren();
  tell(el, 'Looking up the gear on this recording. This can take a few minutes.');
  const acts = el.querySelector('.acts');
  acts.innerHTML = '<button data-stop>Stop</button>';
  acts.firstChild.onclick = () => stop.abort();
  let last = '';
  const onStep = ({ kind, text }) => {
    const line = { search: `Searching for <b>${esc(text)}</b>`, read: `Reading ${esc(text)}`, write: 'Choosing Helix models and settings', fix: 'Checking the settings and fixing mistakes' }[kind];
    if (line && line !== last) log(el, line, kind);
    last = line;
  };
  try {
    const { rig, cost } = await research(wanted(), catalog, (body, onEvent) => bridge.claude(body, onEvent, { signal: stop.signal }), { onStep, cancelled: () => stop.signal.aborted });
    if (!el.isConnected) return;
    await keep(rig);
    if (cost) log(el, `Research cost about $${cost.toFixed(2)}`);
    lay(el, rig, { fresh: true });
  } catch (e) {
    if (!el.isConnected) return;
    acts.replaceChildren();
    leave = () => {};
    choose(el, findRig(rigs, trip.song));
    tell(el, e.message);
  }
}

// The rig put together piece by piece, in the order the sound travels.
async function lay(el, base, { general, fresh }) {
  const a = trip.audio;
  const rig = general && a && a.tempo && a.steady ? { ...base, tempo: Math.round(a.tempo) } : base;
  const work = el.querySelector('.work'), floor = el.querySelector('.floor'), acts = el.querySelector('.acts');
  let fast = calm.matches, gone = false;
  leave = () => { gone = true; };
  work.classList.remove('asking');
  if (!fresh) el.querySelector('.log').replaceChildren();
  tell(el, general ? `Putting ${rig.artist}’s main rig together.` : fresh ? 'Found it. Putting the rig together.' : 'Putting the saved rig together.');

  const kind = (b) => { const m = catalog.get(b.helix.model); return m ? m.kind : ''; };
  const amp = rig.chain.findIndex((b) => isAmp(kind(b)));
  const part = (b, i) => (isAmp(kind(b)) || isCab(kind(b)) ? 'mid' : amp < 0 || i < amp ? 'pre' : 'post');
  const spots = rig.chain.map((b, i) => ({ b, at: part(b, i) }));
  const column = (at, name) => `<div class="side ${at}"><p>${name}</p><div>${spots.map((s, i) => (s.at === at ? `<figure data-i="${i}">${drawGear(s.b.gear, kind(s.b))}<figcaption>${esc(s.b.gear)}</figcaption></figure>` : '')).join('')}</div></div>`;
  floor.innerHTML = `<div class="rigged">${column('pre', 'Before the amp')}${column('mid', 'Amp and cab')}${column('post', 'After the amp')}</div>`;
  acts.innerHTML = '<button data-skip>Skip</button>';
  const wait = () => new Promise((done) => {
    if (fast) { done(); return; }
    const t = setTimeout(done, 650);
    acts.firstChild.onclick = () => { fast = true; clearTimeout(t); done(); };
  });

  for (const [i, { b }] of spots.entries()) {
    await wait();
    if (gone) return;
    floor.querySelector(`[data-i="${i}"]`).classList.add('in');
    const m = catalog.get(b.helix.model);
    log(el, `<b>${esc(b.gear)}</b><span>${esc(m ? m.name : b.helix.model)} on the Helix</span>`, 'gear');
  }
  if ((rig.cabs || []).length) log(el, `<b>${rig.cabs.length} free speaker cabs found online</b><span>Optional. The links are on the next page.</span>`, 'gear');
  await wait();
  if (gone) return;
  log(el, `<b>${rig.snapshots.length} snapshots</b><span>${esc(rig.snapshots.map((s) => s.name).join(', '))}</span>`, 'gear');
  if (!fast) await pause(500);
  if (gone) return;
  const box = document.createElement('div');
  box.className = 'into';
  box.inert = true;
  box.innerHTML = drawHelix(rig, catalog, { snap: 0 });
  floor.append(box);
  tell(el, 'Everything is set up inside the Helix.');
  acts.innerHTML = '<button class="main">See the patch</button>';
  acts.firstChild.onclick = () => ready(rig, general);
  if (!el.contains(document.activeElement) || document.activeElement === document.body) acts.firstChild.focus({ preventScroll: true });
}

// ---------- 5. Patch ----------
function ready(rig, general) {
  const s = trip.song;
  const el = page('ready', '');
  const opts = general && s ? {
    note: `This is ${rig.artist}’s main rig. It has not been researched for “${s.song}”.`,
    onResearch: () => { build(); view.querySelector('[data-research]')?.focus(); },
  } : {};
  openPatch(el, rig, catalog, opts);
}

// ---------- Start ----------
async function start() {
  try {
    const [raw, list] = await Promise.all([bridge.catalog(), bridge.rigsList()]);
    catalog = new Catalog(raw);
    rigs = list;
  } catch (e) {
    app.innerHTML = `<p class="wait">${esc(e.message)}</p>`;
    return;
  }
  app.innerHTML = '<header><button class="brand">Tonewright</button></header><div id="view"></div>';
  view = app.querySelector('#view');
  app.querySelector('.brand').onclick = home;
  home();
}
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => e.preventDefault());
start();
