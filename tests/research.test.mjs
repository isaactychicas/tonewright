import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { readCatalog, HX } from '../dev/catalog.mjs';
import { Catalog } from '../app/js/catalog.js';
import { brief, research, toRig, rigId, extractJson } from '../app/js/research.js';
import { fakeClaude } from '../dev/fake-claude.mjs';

const skip = !existsSync(HX) && 'HX Edit is not installed';
const cat = skip ? null : new Catalog(readCatalog());
const rig = JSON.parse(readFileSync(new URL('../app/rigs/lincoln-brewster.json', import.meta.url)));
const song = { song: 'Oxygen', artist: 'Test Band', setup: { pickups: 'single' }, audio: { tempo: 92, steady: true, bands: [30, 30, 25, 10, 5], width: 40, dynamics: 9 } };

test('the brief names every usable model and the song', { skip }, () => {
  const t = brief(song, cat);
  assert.match(t, /HD2_AmpBritP75Brt \| /); assert.match(t, /Oxygen/); assert.match(t, /92 bpm/);
  console.log(`brief: ${Math.round(t.length / 1000)}k characters`);
});

test('research survives a pause and one broken answer', { skip }, async () => {
  const steps = [], bodies = [];
  const r = await research(song, cat, fakeClaude(rig, { breakFirst: true, bodies }), { onStep: s => steps.push(s.kind) });
  assert.equal(r.rig.song, 'Oxygen'); assert.equal(r.rig.artist, 'Test Band'); assert.equal(r.rig.chain.length, rig.chain.length);
  assert.equal(bodies.length, 3);
  assert.equal(bodies[1].messages.at(-1).role, 'assistant'); assert.equal(bodies[1].container, 'c1');
  assert.equal(bodies[2].messages.at(-1).role, 'user');
  assert.deepEqual(bodies[1].messages[1].content.find(b => b.type === 'server_tool_use').input, { query: 'Test Band Oxygen guitar rig' });
  assert.ok(steps.includes('search') && steps.includes('read') && steps.includes('fix'));
  assert.ok(r.cost > 0);
  assert.ok(r.rig.sources.some(s => s.unchecked) && r.rig.sources.some(s => !s.unchecked));
});

test('a refusal or a cut answer is reported', { skip }, async () => {
  for (const [stop, re] of [['refusal', /declined/], ['max_tokens', /cut off/], [null, /dropped/]])
    await assert.rejects(research(song, cat, fakeClaude(rig, { stop })), re);
});

test('a pasted answer is cleaned, not trusted', { skip }, () => {
  const bad = structuredClone(rig);
  bad.chain[4].helix.params.Drive = 4; assert.match(toRig(bad, cat, {}).errors.join(), /goes from 0 to 1/);
  bad.chain[4].helix.params.Drive = 0.4; bad.chain[4].helix.params.Nonsense = 1; bad.chain[4].sources = []; bad.sources[0].url = 'javascript:alert(1)';
  const { rig: r, errors, fixes } = toRig(extractJson('Here you go\n```json\n' + JSON.stringify(bad) + '\n```'), cat, {});
  assert.deepEqual(errors, []); assert.equal(fixes.length, 1);
  assert.equal(r.chain[4].helix.params.Drive, 0.4); assert.equal(r.chain[4].evidence, 'estimate');
  assert.ok(!r.sources.some(s => /javascript/.test(s.url)));
  bad.chain[4].helix.model = 'Made_Up'; assert.match(toRig(bad, cat).errors.join(), /Made_Up/);
  assert.throws(() => extractJson('no patch here'), /no complete patch/);
});

test('two amps are refused, and unread sources do not count as proof', { skip }, () => {
  const two = structuredClone(rig); two.chain.push({ ...structuredClone(two.chain[4]), id: 'amp2' });
  assert.notEqual(toRig(two, cat, {}).errors.length, 0);
  const { rig: r } = toRig(structuredClone(rig), cat, {}, new Set());
  assert.ok(r.chain.every(b => b.evidence === 'estimate'));
});

test('song names in any alphabet give different safe ids', () => {
  const a = rigId('히 야마', '가'), b = rigId('히 야마', '나');
  assert.notEqual(a, b); for (const id of [a, b]) assert.match(id, /^[a-z0-9-]{1,80}$/);
});
