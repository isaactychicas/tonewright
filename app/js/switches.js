// Decides what every Helix Floor footswitch does. The patch file and the board picture both use this.
//
// Numbers match the pedal: 1-5 are the top row, 7-11 the bottom row, 6 is Mode and 12 is Tap.
import { enabledAt } from './engine.js';

export const TOP = [1, 2, 3, 4, 5], BOTTOM = [7, 8, 9, 10, 11];
export const MODE = 6, TAP = 12;
// 1 and 7 turn into Bank up and down on a pedal set to eight stomp switches, so they come last.
const TOP_FIRST = [2, 3, 4, 5], BOTTOM_FIRST = [8, 9, 10, 11], LAST = [1, 7];
const LABEL_MAX = 16;

// Stored LED values, lit and dim, as Helix writes them for each kind of block.
const GREEN = [0x84ff00, 0x080c00], PURPLE = [0x3200ff, 0x03000b];
export const LED = {
  drive: [0xd0af00, 0x080600], compressor: GREEN, eq: GREEN, gate: GREEN,
  modulation: [0x0032ff, 0x00040d], delay: [0x06ff00, 0x010900], reverb: [0xff2d00, 0x100400],
  pitch: PURPLE, filter: PURPLE, wah: PURPLE, volume: [0x00ff80, 0x000d06],
};

const fit = (s, n = LABEL_MAX) => {
  s = String(s || '').normalize('NFD').replace(/[^\x20-\x7e]/g, '').trim();
  if (s.length <= n) return s;
  const cut = s.slice(0, n + 1).replace(/\s+\S*$/, '');
  return (cut.length <= n ? cut : s.slice(0, n)).trim();
};

/**
 * The board for a prepared rig: { switches: Map(number -> switch), left: [blocks without a switch] }.
 * A switch is { n, id, name, custom, label, kind }. Snapshots are not put on switches: the pedal has its
 * own Snapshot mode (Bank up and Bank down together).
 */
export function board(rig, catalog) {
  // Amp, cab and anything under the expression pedal stay off the switches.
  const effects = rig.chain.map(b => ({ b, m: catalog.get(b.helix.model) })).filter(({ b, m }) => LED[m.kind] && !b.helix.pedal);
  const moves = ({ b }) => rig.snapshots.some((_, i) => enabledAt(rig, b, i) !== enabledAt(rig, b, 0));
  const off = ({ b }) => !enabledAt(rig, b, 0);
  // What the song switches goes on the top row, the rest below. Each row stays in signal order.
  const ranked = [...effects].sort((x, y) => (moves(y) - moves(x)) || (off(y) - off(x)));
  const inOrder = list => effects.filter(e => list.includes(e));
  const top = inOrder(ranked.slice(0, 4)), bottom = inOrder(ranked.slice(4, 8)), last = inOrder(ranked.slice(8, 10));
  const placed = [...top.map((e, i) => [TOP_FIRST[i], e]), ...bottom.map((e, i) => [BOTTOM_FIRST[i], e]), ...last.map((e, i) => [LAST[i], e])];
  const switches = new Map(placed.map(([n, { b, m }]) => {
    const twin = placed.some(([, o]) => o.b !== b && o.m.name === m.name);
    const custom = fit(b.label || (twin || m.kind === 'eq' || m.kind === 'volume' ? b.role : ''));
    return [n, { n, id: b.id, name: fit(m.name), custom, label: custom || fit(m.name), kind: m.kind }];
  }));
  return { switches, left: inOrder(ranked.slice(10)).map(e => e.b) };
}

/** Whether a switch's light is on while snapshot `snap` is active. */
export const lit = (rig, sw, snap) => enabledAt(rig, rig.chain.find(b => b.id === sw.id), snap);

/** Adds the board to a Helix tone. `where` maps a block id to its [dsp, slot]. */
export function writeSwitches(tone, rig, catalog, where) {
  for (const sw of board(rig, catalog).switches.values()) {
    const [dsp, slot] = where.get(sw.id);
    const on = lit(rig, sw, 0);
    (tone.footswitch[dsp] ??= {})[slot] = {
      '@fs_enabled': on, '@fs_index': sw.n, '@fs_label': sw.name, '@fs_ledcolor': LED[sw.kind][on ? 0 : 1],
      '@fs_momentary': false, '@fs_primary': true, ...(sw.custom && { '@fs_customlabel': sw.custom }),
    };
  }
}
