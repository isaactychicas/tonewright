import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { readCatalog, HX } from '../dev/catalog.mjs';
import { Catalog } from '../app/js/catalog.js';
import { DEFAULT_SETUP, prepare } from '../app/js/engine.js';
import { buildHlx } from '../app/js/helix.js';
import { board, lit, LED } from '../app/js/switches.js';

const skip = !existsSync(HX) && 'HX Edit is not installed';
const cat = skip ? null : new Catalog(readCatalog());
const rig = JSON.parse(readFileSync(new URL('../app/rigs/lincoln-brewster.json', import.meta.url)));
const build = r => JSON.parse(JSON.stringify(buildHlx(r, cat))).data.tone;
const blocks = t => Object.entries(t.footswitch).flatMap(([d, bs]) => Object.entries(bs).map(([b, f]) => ({ d, b, f, block: t[d][b] })));

const TOP_FOUR = ['Solo Boost', 'drive', 'Quarter Delay', 'Dotted Delay'];
const song = JSON.parse(readFileSync(new URL('../app/rigs/lincoln-brewster-miraculum.json', import.meta.url)));
const noCommands = t => {
  assert.deepEqual(Object.keys(t).filter(k => k.startsWith('commandFS')), []);
  for (let s = 0; s < 8; s++) assert.deepEqual(Object.keys(t[`snapshot${s}`].commands || {}), []);
};

test('eight effects fill both rows: the ones that change on top, the rest below', { skip }, () => {
  const p = prepare(rig, DEFAULT_SETUP, cat).rig;
  const name = id => cat.get(p.chain.find(b => b.id === id).helix.model).name;
  const { switches, left } = board(p, cat);
  const at = n => switches.get(n)?.label;
  assert.deepEqual([2, 3, 4, 5].map(at), TOP_FOUR.map(l => l === 'drive' ? name('drive') : l));
  assert.deepEqual([8, 9, 10, 11].map(at), ['comp', 'flanger', 'chorus', 'reverb'].map(name));
  assert.deepEqual([1, 7].map(at), [undefined, undefined]);
  assert.deepEqual(left, []);
  assert.equal(lit(p, switches.get(2), 0), false); assert.equal(lit(p, switches.get(2), 3), true);
});

test('switch lights in the file agree with the blocks', { skip }, () => {
  for (const r of [rig, song]) {
    const t = build(prepare(r, DEFAULT_SETUP, cat).rig), used = new Set();
    for (const { f, block } of blocks(t)) {
      assert.equal(f['@fs_enabled'], block['@enabled']);
      assert.equal(f['@fs_ledcolor'], LED[cat.get(block['@model']).kind][block['@enabled'] ? 0 : 1]);
      assert.ok(f['@fs_label'].length <= 16 && (f['@fs_customlabel'] || '').length <= 16);
      assert.ok(!used.has(f['@fs_index'])); used.add(f['@fs_index']);
    }
    for (const n of [2, 3, 4, 5, 8, 9, 10, 11]) assert.ok(used.has(n), `switch ${n} is empty`);
    for (const n of [6, 12]) assert.ok(!used.has(n));
    noCommands(t);
  }
});

test('too many effects: the ones that change come first, the rest are reported', { skip }, () => {
  const r = prepare(rig, DEFAULT_SETUP, cat).rig;
  const drive = r.chain.find(b => b.id === 'drive');
  for (let i = 0; i < 4; i++) r.chain.unshift({ ...structuredClone(drive), id: `extra${i}`, label: `A very long drive name ${i}`, enabled: true });
  const { switches, left } = board(r, cat);
  assert.equal(switches.size, 10); assert.equal(left.length, 2);
  const ids = [...switches.values()].map(s => s.id);
  for (const id of ['boost', 'drive', 'quarter', 'dotted']) assert.ok(ids.includes(id));
  for (const s of switches.values()) assert.ok(s.label.length <= 16);
});

test('a small patch uses only the switches it needs', { skip }, () => {
  const r = prepare(rig, DEFAULT_SETUP, cat).rig;
  r.snapshots = r.snapshots.slice(0, 1);
  r.chain = r.chain.filter(b => !['boost', 'flanger', 'quarter', 'comp', 'chorus'].includes(b.id));
  assert.deepEqual([...board(r, cat).switches.keys()].sort(), [2, 3, 4]);
  noCommands(build(r));
});

test('the song patch does not reuse the artist patch sound', { skip }, () => {
  const model = (r, id) => r.chain.find(b => b.id === id).helix.model;
  for (const id of ['drive', 'amp', 'reverb']) assert.notEqual(model(rig, id), model(song, id));
  // The same cab or delay model is fine when it suits both amps, as long as it is set up differently.
  const helix = (r, id) => r.chain.find(b => b.id === id).helix;
  for (const id of ['cab', 'dotted']) assert.notDeepEqual(helix(rig, id), helix(song, id));
});
