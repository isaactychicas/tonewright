import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { readCatalog, HX } from '../dev/catalog.mjs';
import { Catalog } from '../app/js/catalog.js';
import { DEFAULT_SETUP, prepare, validate, setValue, valueAt } from '../app/js/engine.js';
import { buildHlx, patchName } from '../app/js/helix.js';

const skip = !existsSync(HX) && 'HX Edit is not installed';
const cat = skip ? null : new Catalog(readCatalog());
const rig = JSON.parse(readFileSync(new URL('../app/rigs/lincoln-brewster.json', import.meta.url)));

test('the saved rig is valid in every setup', { skip }, () => {
  for (const pickups of ['single', 'humbucker']) for (const output of ['pa', 'amp-return', 'amp-front']) {
    const p = prepare(rig, { ...DEFAULT_SETUP, pickups, output }, cat).rig;
    const v = validate(p, cat);
    assert.deepEqual(v.errors, []); assert.deepEqual(v.warnings, []);
    const kinds = p.chain.map(b => cat.get(b.helix.model).kind);
    assert.equal(kinds.includes('cab'), output === 'pa');
    assert.equal(kinds.includes('amp'), output !== 'amp-front');
  }
});

test('patch file holds every block, snapshot and pedal assignment', { skip }, () => {
  const p = prepare(rig, { ...DEFAULT_SETUP, tempo: 92 }, cat).rig;
  const t = JSON.parse(JSON.stringify(buildHlx(p, cat))).data.tone;
  const blocks = [t.dsp0, t.dsp1].flatMap(d => Object.entries(d).filter(([k]) => k.startsWith('block')).map(([, v]) => v));
  assert.equal(blocks.length, rig.chain.length);
  assert.equal(t.global['@tempo'], 92);
  assert.deepEqual([0, 1, 2, 3].map(i => t[`snapshot${i}`]['@name']), ['CLEAN', 'RHYTHM', 'LEAD', 'SOLO']);
  let pedals = 0;
  for (const [dsp, slots] of Object.entries(t.controller)) for (const [slot, ps] of Object.entries(slots)) for (const [param, c] of Object.entries(ps)) {
    assert.ok(param in t[dsp][slot]);
    if (c['@controller'] === 2) pedals++;
    else for (let i = 0; i < 8; i++) assert.equal(typeof t[`snapshot${i}`].controllers[dsp][slot][param]['@value'], 'number');
  }
  assert.equal(pedals, 1);
});

test('edits respect snapshots, bad values are caught, names are safe', { skip }, () => {
  const r = structuredClone(rig), amp = r.chain.find(b => b.id === 'amp');
  setValue(r, amp, 'Drive', 0.9, 1);
  assert.equal(valueAt(r, amp, 'Drive', 1), 0.9); assert.equal(valueAt(r, amp, 'Drive', 0), 0.22);
  setValue(r, amp, 'Mid', 7, 0);
  assert.equal(validate(r, cat).ok, false);
  assert.equal(patchName({ artist: 'Beyoncé', song: 'x'.repeat(60) }).length, 32);
});

test('the pedal keeps its own controller', { skip }, () => {
  const { rig: r } = prepare(rig, DEFAULT_SETUP, cat);
  const tone = buildHlx(r, cat, { now: new Date(0) }).data.tone;
  const found = Object.values(tone.controller).flatMap(d => Object.values(d)).flatMap(b => Object.values(b)).filter(c => c['@controller'] === 2);
  assert.equal(found.length, 1);
});
