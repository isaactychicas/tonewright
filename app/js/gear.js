// Simple drawings of amps, cabs and pedals. All drawn here, no brand logos.
import { esc, kindColour, sign } from './pedalboard.js';

const STYLES = [
  [/vox|ac.?15|ac.?30|matchless|morgan|divided/i, { shell: '#5B3425', face: '#2A1B16', trim: '#D9B36A', cloth: '#6B4A36', weave: '#8A6448' }],
  [/marshall|jcm|plexi|friedman|bogner|brit/i, { shell: '#1D2021', face: '#C79A45', trim: '#EAD9A8', cloth: '#2C2F30', weave: '#4A4E4F' }],
  [/tweed|bassman|5e3/i, { shell: '#C79B57', face: '#6B4A2A', trim: '#F0DDB0', cloth: '#7A5634', weave: '#94704A' }],
  [/fender|deluxe|twin|princeton|super reverb/i, { shell: '#222526', face: '#15181A', trim: '#D8DDDD', cloth: '#9AA3A5', weave: '#B9C0C1' }],
];
const PLAIN = { shell: '#E4DCC8', face: '#3A4547', trim: '#B9924E', cloth: '#8C7B63', weave: '#A8967B' };
export const ampStyle = name => (STYLES.find(([re]) => re.test(name || '')) || [0, PLAIN])[1];

export const isCab = kind => /^cab|^ir$/.test(kind);
export const isAmp = kind => kind === 'amp' || kind === 'preamp';

let seq = 0;
const knob = (x, y, r, c) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#15181A" stroke="${c}" stroke-width="2"/><path d="M${x} ${y - 1}V${y - r + 2}" stroke="${c}" stroke-width="2.5"/>`;
const svg = (w, h, name, body) => `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(name)}">${body}</svg>`;

export function drawAmp(name) {
  const s = ampStyle(name), id = `w${seq++}`;
  return svg(360, 150, name, `
    <defs><pattern id="${id}" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="${s.cloth}"/><path d="M0 6 6 0" stroke="${s.weave}" stroke-width="1.5"/></pattern></defs>
    <rect x="40" y="142" width="26" height="8" fill="#111"/><rect x="294" y="142" width="26" height="8" fill="#111"/>
    <rect x="4" y="14" width="352" height="130" rx="10" fill="${s.shell}"/>
    <path d="M130 14q50-18 100 0" fill="none" stroke="#111" stroke-width="7"/>
    <rect x="20" y="28" width="320" height="58" fill="url(#${id})" stroke="${s.trim}" stroke-width="2.5"/>
    <rect x="20" y="94" width="320" height="38" fill="${s.face}" stroke="${s.trim}" stroke-width="1.5"/>
    ${[0, 1, 2, 3, 4, 5].map(i => knob(84 + i * 36, 113, 11, s.trim)).join('')}
    <circle cx="44" cy="113" r="6" fill="#E9493B"/><rect x="300" y="104" width="8" height="18" rx="2" fill="${s.trim}"/><rect x="316" y="104" width="8" height="18" rx="2" fill="${s.trim}"/>`);
}

export function drawCab(name) {
  const s = ampStyle(name), id = `w${seq++}`;
  const n = Number((/(\d)\s*x\s*1\d/i.exec(name || '') || [0, 4])[1]);
  const at = n === 1 ? [[180, 150, 92]] : n === 2 ? [[100, 150, 68], [260, 150, 68]] : [[106, 88, 58], [254, 88, 58], [106, 212, 58], [254, 212, 58]];
  return svg(360, 310, name, `
    <defs><pattern id="${id}" width="8" height="8" patternUnits="userSpaceOnUse"><rect width="8" height="8" fill="${s.cloth}"/><path d="M0 8 8 0M0 0l8 8" stroke="${s.weave}" stroke-width="1.2"/></pattern></defs>
    <rect x="4" y="4" width="352" height="296" rx="10" fill="${s.shell}"/>
    <rect x="22" y="22" width="316" height="260" fill="url(#${id})" stroke="${s.trim}" stroke-width="3"/>
    ${at.map(([x, y, r]) => `<g fill="none" stroke="#000" stroke-opacity=".34"><circle cx="${x}" cy="${y}" r="${r}" fill="#000" fill-opacity=".2" stroke-width="3"/><circle cx="${x}" cy="${y}" r="${r * .62}"/><circle cx="${x}" cy="${y}" r="${r * .26}" fill="#000" fill-opacity=".25"/></g>`).join('')}
    <rect x="30" y="300" width="30" height="8" fill="#111"/><rect x="300" y="300" width="30" height="8" fill="#111"/>`);
}

export function drawStomp(name, kind) {
  const c = kindColour(kind);
  return svg(120, 190, name, `
    <rect x="0" y="66" width="10" height="18" rx="2" fill="#8D989B"/><rect x="110" y="66" width="10" height="18" rx="2" fill="#8D989B"/>
    <rect x="8" y="6" width="104" height="178" rx="11" fill="${c}"/><rect x="8" y="6" width="104" height="178" rx="11" fill="none" stroke="#000" stroke-opacity=".28" stroke-width="2"/>
    ${knob(36, 34, 13, '#F1F4F1')}${knob(84, 34, 13, '#F1F4F1')}
    <rect x="20" y="62" width="80" height="56" rx="4" fill="#F1F4F1"/>
    <path d="${sign(kind)}" transform="translate(36 66) scale(2)" fill="none" stroke="#182527" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="60" cy="130" r="4.5" fill="#FF5A46"/>
    <circle cx="60" cy="158" r="16" fill="#AEB8BB" stroke="#59666A" stroke-width="3"/><circle cx="60" cy="158" r="8" fill="#D8DFE0"/>`);
}

export const drawGear = (name, kind) => isCab(kind) ? drawCab(name) : isAmp(kind) ? drawAmp(name) : drawStomp(name, kind);
