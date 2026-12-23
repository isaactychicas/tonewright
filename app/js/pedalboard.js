// Draws a Helix Floor with this patch loaded. Our own drawing: no Line 6 artwork is used.
import { board, lit, LED, MODE, TAP } from './switches.js';
import { enabledAt, valueAt, layout } from './engine.js';
import { patchName } from './helix.js';

const COLS = [122, 311, 500, 689, 878, 1067];
const spot = n => n <= 6 ? { x: COLS[n - 1], strip: 448, y: 532 } : { x: COLS[n - 7], strip: 648, y: 732 };
export const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const short = (s, n) => s.length > n ? `${s.slice(0, n - 1).trim()}…` : s;

const SCREEN = { amp: '#ff5a4d', preamp: '#ff5a4d', cab: '#ff5a4d', 'cab-legacy': '#ff5a4d', ir: '#ff5a4d' };
const ledHex = kind => `#${LED[kind][0].toString(16).padStart(6, '0')}`;
export const kindColour = kind => SCREEN[kind] || (kind === 'modulation' ? '#4d7dff' : kind === 'reverb' ? '#ff7a3d' : LED[kind] ? ledHex(kind) : '#cccccc');

// Small signs for each kind of block, drawn in a 24 by 24 box.
const SIGN = {
  drive: 'M3 15q3-9 6-9t4 6 4 6 4-9', compressor: 'M4 19 12 10h8', eq: 'M6 4v16M12 4v16M18 4v16M3 9h6M9 15h6M15 8h6',
  gate: 'M3 19h6V6h6v13h6', modulation: 'M2 12q3-9 6 0t6 0 6 0', delay: 'M4 5v14M10 8v11M16 12v7M21 15v4',
  reverb: 'M3 19a9 9 0 0 1 18 0M8 19a4 4 0 0 1 8 0', pitch: 'M5 19V5M5 5h12v14M5 10h12', filter: 'M2 18h6q4 0 5-9 1 9 8 9',
  wah: 'M4 19 20 9M4 19h16', volume: 'M3 19h18V6z', amp: 'M3 6h18v13H3zM3 11h18M7 8.5h.1M11 8.5h.1',
  cab: 'M4 3h16v18H4zM12 7a5 5 0 1 0 .1 0', ir: 'M3 12h3l2-8 3 16 3-12 2 4h5',
};
SIGN.preamp = SIGN.amp; SIGN['cab-legacy'] = SIGN.cab;
export const sign = kind => SIGN[kind] || SIGN.eq;

const knob = (x, y, r, turn = 0.5) => {
  const a = (turn * 270 - 135) * Math.PI / 180, p = k => `${(x + Math.sin(a) * r * k).toFixed(1)} ${(y - Math.cos(a) * r * k).toFixed(1)}`;
  return `<circle cx="${x}" cy="${y + r * 0.1}" r="${r * 1.12}" fill="#0c0d0e"/><circle cx="${x}" cy="${y}" r="${r}" fill="url(#rim)"/>
    <circle cx="${x}" cy="${y}" r="${r * 0.72}" fill="url(#cap)"/><path d="M${p(0.35)}L${p(0.92)}" stroke="#fff" stroke-width="${Math.max(2, r * 0.08)}" stroke-linecap="round"/>`;
};
const key = (x, y, w, label) => `<rect x="${x}" y="${y}" width="${w}" height="34" rx="3" fill="#1b1d1f" stroke="#4a4e51"/><text x="${x + w / 2}" y="${y + 22}" class="tiny">${label}</text>`;

function steel({ x, y }, colour, on) {
  const ring = colour || '#e6e9ea';
  return `<circle cx="${x}" cy="${y + 4}" r="33" fill="#000" opacity=".6"/>
    ${on && colour ? `<circle cx="${x}" cy="${y}" r="52" fill="${ring}" class="glow"/>` : ''}
    <circle cx="${x}" cy="${y}" r="28" fill="none" stroke="#2c2f31" stroke-width="9"/>
    <circle cx="${x}" cy="${y}" r="28" fill="none" stroke="${ring}" stroke-width="7" opacity="${on ? 1 : 0.26}"/>
    <path d="M${x - 19} ${y}l9.5-16.5h19l9.5 16.5-9.5 16.5h-19z" fill="url(#nut)"/>
    <circle cx="${x}" cy="${y}" r="13" fill="url(#steel)"/><ellipse cx="${x - 3}" cy="${y - 5}" rx="6" ry="3.5" fill="#fff" opacity=".75"/>`;
}

function strip({ x, strip: y }, body, cls = '') {
  return `<rect x="${x - 82}" y="${y - 25}" width="164" height="50" rx="4" class="strip ${cls}"/>${body}`;
}

function fixed(n, big, small, led = '') {
  const p = spot(n);
  return `<g>${strip(p, `<text x="${p.x}" y="${p.strip + 1}" class="mode">${big}</text><text x="${p.x}" y="${p.strip + 17}" class="hold">${small}</text>`)}${steel(p, led, true)}</g>`;
}

function userSwitch(sw, rig, view) {
  const p = spot(sw.n), on = lit(rig, sw, view.snap), colour = ledHex(sw.kind);
  const label = `<text x="${p.x}" y="${p.strip + 8}" class="name${on ? '' : ' off'}">${esc(sw.label)}</text>`;
  const says = `${sw.label}, footswitch ${sw.n}`;
  return `<g role="button" tabindex="0" class="press" aria-pressed="${on}" aria-label="${esc(says)}" data-switch="${sw.n}">
    <rect x="${p.x - 86}" y="${p.strip - 30}" width="172" height="152" rx="8" class="hit"/>
    ${strip(p, label, sw.id === view.pick ? 'picked' : '')}${steel(p, colour, on)}</g>`;
}

const blank = n => `<g>${strip(spot(n), '')}${steel(spot(n), '#e6e9ea', false)}</g>`;

function screen(rig, catalog, view) {
  const X = 262, Y = 74, W = 470, H = 250;
  const rows = layout(rig, catalog).map(d => d.blocks);
  const paths = rows.map((blocks, r) => {
    if (!blocks.length) return '';
    const y = Y + 82 + r * 58, gap = 48, x0 = X + 24, end = X + W - 24;
    return `<path d="M${x0} ${y}H${end}" stroke="#7d8488" stroke-width="2"/>
      <circle cx="${x0}" cy="${y}" r="9" fill="#101214" stroke="#79d279" stroke-width="2"/><circle cx="${end}" cy="${y}" r="9" fill="#101214" stroke="#79d279" stroke-width="2"/>
      ${blocks.map((b, i) => {
        const kind = catalog.get(b.helix.model).kind, on = enabledAt(rig, b, view.snap), c = kindColour(kind), x = x0 + 42 + i * gap;
        return `<g role="button" tabindex="0" class="press" aria-label="${esc(`${b.role}: ${catalog.get(b.helix.model).name}${on ? '' : ', off'}`)}" data-pick="${esc(b.id)}">
          <rect x="${x - 18}" y="${y - 18}" width="36" height="36" rx="5" fill="#101214" stroke="${b.id === view.pick ? '#fff' : c}" stroke-opacity="${on || b.id === view.pick ? 1 : 0.35}" stroke-width="2"/>
          <path d="${sign(kind)}" transform="translate(${x - 12} ${y - 12})" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" opacity="${on ? 1 : 0.35}"/></g>`;
      }).join('')}`;
  }).join('');

  const b = rig.chain.find(x => x.id === view.pick) || rig.chain[0], m = catalog.get(b.helix.model), c = kindColour(m.kind);
  const params = paramIds(b, m).slice(0, 6).map(id => ({ def: m.params.get(id), v: valueAt(rig, b, id, view.snap) }));
  const turn = ({ def, v }) => def.valueType === 2 ? +v : (v - def.min) / (def.max - def.min || 1);
  const w = W / 6;
  return `<rect x="${X - 8}" y="${Y - 8}" width="${W + 16}" height="${H + 16}" rx="8" fill="#050606"/><rect x="${X}" y="${Y}" width="${W}" height="${H}" fill="#0b0d0f"/>
    <text x="${X + 14}" y="${Y + 34}" class="preset">${esc(patchName(rig))}</text>
    <rect x="${X + W - 142}" y="${Y + 12}" width="128" height="28" rx="4" fill="none" stroke="#5f666a"/><text x="${X + W - 78}" y="${Y + 32}" class="snapname">${view.snap + 1} ${esc(rig.snapshots[view.snap].name)}</text>
    ${paths}
    <path d="M${X} ${Y + 176}h${W}" stroke="#34393c"/><circle cx="${X + 20}" cy="${Y + 192}" r="6" fill="none" stroke="${c}" stroke-width="2.5"/>
    <text x="${X + 34}" y="${Y + 198}" class="block"><tspan fill="${c}" font-weight="700">${esc(b.role)}</tspan> <tspan dx="4">${esc(m.name)}</tspan></text>
    ${params.map((p, i) => `<text x="${X + w * (i + 0.5)}" y="${Y + 219}" class="val">${esc(short(catalog.format(p.def, p.v), 11))}</text>
      <path d="M${X + w * i + 6} ${Y + 225}h${w - 12}" stroke="#34393c" stroke-width="3"/><path d="M${X + w * i + 6} ${Y + 225}h${((w - 12) * turn(p)).toFixed(1)}" stroke="${c}" stroke-width="3"/>
      <text x="${X + w * (i + 0.5)}" y="${Y + 242}" class="par">${esc(short(p.def.name, 11))}</text>`).join('')}
    ${[0, 1, 2, 3, 4, 5].map(i => knob(X + w * (i + 0.5), Y + H + 42, 19, params[i] ? turn(params[i]) : 0.5)).join('')}`;
}

/** view: { snap, pick }. Switches carry data-switch, screen blocks carry data-pick. */
// The pedal's own order. A rig's key order is lost on its way through the Mac app.
export const paramIds = (b, m) => [...m.params.keys()].filter(id => id in b.helix.params);

export function drawHelix(rig, catalog, view) {
  const { switches } = board(rig, catalog);
  const sw = [1, 2, 3, 4, 5, 7, 8, 9, 10, 11].map(n => switches.has(n) ? userSwitch(switches.get(n), rig, view) : blank(n)).join('');
  const jacks = [150, 190, 230, 270, 350, 390, 480, 620, 690, 940, 980, 1020, 1060, 1160, 1190, 1260, 1300, 1340];
  return `<svg class="helix" viewBox="0 0 1512 822" role="group" aria-label="Helix Floor with ${esc(patchName(rig))} loaded">
  <defs>
    <linearGradient id="body" x2="0" y2="1"><stop stop-color="#25282a"/><stop offset=".5" stop-color="#17191a"/><stop offset="1" stop-color="#0e0f10"/></linearGradient>
    <linearGradient id="panel" x2="0" y2="1"><stop stop-color="#484c4f"/><stop offset="1" stop-color="#36393c"/></linearGradient>
    <linearGradient id="rim" x2="1" y2="1"><stop stop-color="#8f9497"/><stop offset=".5" stop-color="#2a2d2f"/><stop offset="1" stop-color="#6d7275"/></linearGradient>
    <linearGradient id="cap" x2="1" y2="1"><stop stop-color="#202325"/><stop offset=".5" stop-color="#62676a"/><stop offset="1" stop-color="#1b1d1f"/></linearGradient>
    <linearGradient id="nut" x2="1" y2="1"><stop stop-color="#fbfcfc"/><stop offset=".5" stop-color="#8d9396"/><stop offset="1" stop-color="#d8dcde"/></linearGradient>
    <radialGradient id="steel" cx=".4" cy=".3"><stop stop-color="#fff"/><stop offset=".6" stop-color="#a3a9ac"/><stop offset="1" stop-color="#4c5154"/></radialGradient>
    <linearGradient id="tread" x2="0" y2="1"><stop stop-color="#3b3e40"/><stop offset=".5" stop-color="#2b2d2f"/><stop offset="1" stop-color="#1c1e1f"/></linearGradient>
    <pattern id="brush" width="7" height="5" patternUnits="userSpaceOnUse"><path d="M0 1h7M0 3.5h5" stroke="#fff" stroke-opacity=".025"/></pattern>
    <pattern id="grit" width="9" height="9" patternUnits="userSpaceOnUse"><path d="M1 2h1M5 1h1M3 5h1M7 6h1M1 8h1M5 8h1" stroke="#fff" stroke-opacity=".16" stroke-width="1.4"/></pattern>
    <filter id="soft" x="-1" y="-1" width="3" height="3"><feGaussianBlur stdDeviation="13"/></filter>
  </defs>
  ${jacks.map(x => `<rect x="${x}" y="0" width="22" height="14" rx="2" fill="#4b4f52"/>`).join('')}
  <rect x="6" y="8" width="1500" height="808" rx="14" fill="#08090a"/><rect x="6" y="30" width="1500" height="780" rx="12" fill="url(#body)"/><rect x="6" y="30" width="1500" height="780" rx="12" fill="url(#brush)"/>
  <path d="M30 60a16 16 0 0 1 16-16H1178a16 16 0 0 1 16 16V298a16 16 0 0 1-16 16H800q-18 0-18 18v42a20 20 0 0 1-20 20H232a20 20 0 0 1-20-20v-42q0-18-18-18H46a16 16 0 0 1-16-16z" fill="url(#panel)"/>
  ${key(68, 78, 52, 'SAVE')}${key(122, 78, 52, '☰')}<text x="121" y="150" class="cap">PRESET</text>${knob(121, 194, 33, 0.35)}${key(68, 250, 52, '⌂')}${key(122, 250, 52, '❐')}
  ${screen(rig, catalog, view)}
  ${key(780, 78, 64, 'BYPASS')}${key(846, 78, 64, 'ACTION')}<circle cx="845" cy="190" r="26" fill="#17191b"/><circle cx="845" cy="188" r="16" fill="url(#cap)"/>
  <path d="m838 151 7-7 7 7M838 229l7 7 7-7M806 183l-7 7 7 7M884 183l7 7-7 7" fill="none" stroke="#dfe3e5" stroke-width="2.5"/>${key(780, 250, 64, '‹ PAGE')}${key(846, 250, 64, 'PAGE ›')}
  <text x="1000" y="118" class="cap">VOLUME</text>${knob(1000, 192, 50, 0.6)}<text x="1128" y="118" class="cap">PHONES</text>${knob(1128, 192, 30, 0.4)}
  <text x="1194" y="372" class="logo">HELIX</text>
  <rect x="1274" y="84" width="160" height="42" rx="3" fill="none" stroke="#b9bec1" stroke-width="2"/><text x="1354" y="113" class="exp">EXP 1 <tspan opacity=".5">EXP 2</tspan></text>
  <rect x="6" y="420" width="1180" height="56" fill="#303436" opacity=".55"/><rect x="6" y="620" width="1180" height="56" fill="#303436" opacity=".55"/>
  <rect x="1228" y="196" width="252" height="606" rx="14" fill="#08090a"/><path d="M1246 206h216l8 570a14 14 0 0 1-14 14h-204a14 14 0 0 1-14-14z" fill="url(#tread)"/><path d="M1246 206h216l8 570a14 14 0 0 1-14 14h-204a14 14 0 0 1-14-14z" fill="url(#grit)"/>
  ${sw}${fixed(MODE, 'PRESET <tspan class="strong">STOMP</tspan>', 'HOLD TO EDIT')}
  <g class="tap" style="--beat:${(60 / (rig.tempo || 120)).toFixed(3)}s">${fixed(TAP, 'TAP', 'HOLD FOR TUNER', '#ff3030')}</g>
  </svg>`;
}
