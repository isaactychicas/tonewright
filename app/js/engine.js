// Turns a rig (what the player used) plus your setup into Helix blocks, and checks them.
import { FIRMWARE_350 } from './catalog.js';

export const DEFAULT_SETUP = { pickups: 'single', output: 'pa', tempo: null, ir: null };
const clone = x => structuredClone(x);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const CAB_KINDS = new Set(['cab', 'cab-legacy', 'ir']);

// Value of a setting in a given snapshot.
export function valueAt(rig, block, param, snap) {
  const s = rig.snapshots[snap]?.params?.[block.id];
  return s && param in s ? s[param] : block.helix.params[param];
}
export function enabledAt(rig, block, snap) {
  return rig.snapshots[snap]?.blocks?.[block.id] ?? block.enabled !== false;
}

// An edit stays inside the snapshot when that setting already differs between snapshots.
export function setValue(rig, block, param, value, snap) {
  if (rig.snapshots.some(s => s.params?.[block.id] && param in s.params[block.id])) {
    ((rig.snapshots[snap].params ??= {})[block.id] ??= {})[param] = value;
  } else block.helix.params[param] = value;
}

function shift(rig, block, param, delta, catalog) {
  const base = block.helix.params[param] ?? catalog.get(block.helix.model).params.get(param)?.default;
  if (base === undefined) return;
  block.helix.params[param] = clamp(base + delta, 0, 1);
  for (const s of rig.snapshots) {
    const p = s.params?.[block.id];
    if (p && param in p) p[param] = clamp(p[param] + delta, 0, 1);
  }
}

export function prepare(rigIn, setup, catalog) {
  const rig = clone(rigIn), notes = [];
  const kindOf = b => catalog.get(b.helix.model)?.kind;

  const from = rig.pickups || 'single';
  if (setup.pickups !== from) {
    const hot = setup.pickups === 'humbucker' ? 1 : -1;
    for (const b of rig.chain) {
      if (kindOf(b) === 'amp') {
        const has = n => catalog.get(b.helix.model).params.has(n);
        shift(rig, b, ['Drive', 'LeadDrive'].find(has), -0.08 * hot, catalog);
        shift(rig, b, 'Bass', -0.06 * hot, catalog);
        shift(rig, b, 'Treble', 0.04 * hot, catalog);
        shift(rig, b, 'Presence', 0.04 * hot, catalog);
      }
    }
    notes.push(hot > 0
      ? 'Less amp drive and bass, a little more top end, to suit humbuckers.'
      : 'More amp drive and a little less top end, to suit single coils.');
  }

  if (setup.output === 'pa' && setup.ir) {
    const i = rig.chain.findIndex(b => CAB_KINDS.has(kindOf(b)));
    if (i >= 0) {
      for (const s of rig.snapshots) delete s.params?.[rig.chain[i].id]; // those were the old cab's settings
      rig.chain[i] = {
        ...rig.chain[i], gear: setup.ir.name, evidence: 'yours',
        reason: 'Your own cab file replaces the built-in cab.',
        helix: {
          model: 'HD2_ImpulseResponse2048',
          params: { Index: setup.ir.slot, LowCut: 80, HighCut: 8000, Mix: 1, Level: -18 },
          uuid: setup.ir.uuid,
        },
      };
      notes.push(`Uses IR slot ${setup.ir.slot}. Import the cab file into that slot in HX Edit.`);
    }
  } else if (setup.output !== 'pa') {
    const drop = setup.output === 'amp-front' ? new Set([...CAB_KINDS, 'amp', 'preamp']) : CAB_KINDS;
    const gone = new Set(rig.chain.filter(b => drop.has(kindOf(b))).map(b => b.id));
    rig.chain = rig.chain.filter(b => !gone.has(b.id));
    for (const s of rig.snapshots) for (const id of gone) { delete s.blocks?.[id]; delete s.params?.[id]; }
    notes.push(setup.output === 'amp-front'
      ? 'Amp and cab are left out because your own amp does that job.'
      : 'The cab is left out because your real speaker does that job.');
  }
  if (setup.tempo) rig.tempo = setup.tempo;
  return { rig, notes };
}

export function blockLoad(model, b) {
  return b.helix.stereo || !model.mono ? Math.max(model.load, model.loadStereo) : model.load;
}

// HX Edit's load figures top out just under 75 per processor: none of 652 processors in real presets goes above 74.9.
export const DSP_LIMIT = 75;

// Fill DSP 1 first, keep order, never more than eight blocks or the DSP budget per side.
export function layout(rig, catalog, budget = DSP_LIMIT - 1) {
  const dsps = [{ blocks: [], load: 0 }, { blocks: [], load: 0 }];
  let d = 0;
  for (const b of rig.chain) {
    const m = catalog.get(b.helix.model);
    const load = m ? blockLoad(m, b) : 0;
    if (d === 0 && (dsps[0].blocks.length >= 8 || dsps[0].load + load > budget)) d = 1;
    dsps[d].blocks.push(b);
    dsps[d].load += load;
  }
  return dsps;
}

export function validate(rig, catalog, firmware = FIRMWARE_350) {
  const errors = [], warnings = [];
  const ids = new Set();
  const check = (m, b, p, v) => {
    const def = m.params.get(p);
    if (!def || p.startsWith('@')) return errors.push(`${m.name} has no setting called “${p}”.`);
    if (def.valueType === 2 ? typeof v !== 'boolean' : typeof v !== 'number' || !Number.isFinite(v))
      return errors.push(`${m.name}: ${def.name || p} has the wrong kind of value.`);
    if (def.valueType !== 2 && (v < def.min - 1e-6 || v > def.max + 1e-6))
      errors.push(`${m.name}: ${def.name || p} is outside its range.`);
    if (def.valueType === 0 && !Number.isInteger(v)) errors.push(`${m.name}: ${def.name || p} must be a whole number.`);
  };
  for (const b of rig.chain) {
    if (ids.has(b.id)) errors.push(`Two blocks share the id “${b.id}”.`);
    ids.add(b.id);
    const m = catalog.get(b.helix.model);
    if (!m) { errors.push(`HX Edit doesn’t have the model ${b.helix.model}.`); continue; }
    if (!m.onFloor) errors.push(`${m.name} isn’t available on Helix Floor.`);
    else if (m.since > firmware) errors.push(`${m.name} needs newer firmware than your Helix has.`);
    if (b.helix.stereo && !m.stereo) errors.push(`${m.name} has no stereo version.`);
    for (const [p, v] of Object.entries(b.helix.params)) check(m, b, p, v);
  }
  if (!rig.snapshots.length || rig.snapshots.length > 8) errors.push('A patch needs one to eight snapshots.');
  for (const s of rig.snapshots) {
    if (!s.name || s.name.length > 10) warnings.push(`Snapshot name “${s.name}” may be cut short on the pedal.`);
    for (const id of Object.keys(s.blocks || {})) if (!ids.has(id)) errors.push(`${s.name} refers to a missing block.`);
    for (const [id, ps] of Object.entries(s.params || {})) {
      const b = rig.chain.find(x => x.id === id), m = b && catalog.get(b.helix.model);
      if (!b) errors.push(`${s.name} refers to a missing block.`);
      else if (m) for (const [p, v] of Object.entries(ps)) check(m, b, p, v);
    }
  }
  const dsps = layout(rig, catalog);
  dsps.forEach((d, i) => {
    if (d.load >= DSP_LIMIT) errors.push(`Processor ${i + 1} is over its limit.`);
    if (d.blocks.length > 8) errors.push(`Processor ${i + 1} has too many blocks.`);
  });
  if (rig.tempo && (rig.tempo < 20 || rig.tempo > 240)) errors.push('Tempo must be between 20 and 240.');
  return { ok: !errors.length, errors, warnings, dsp: dsps.map(d => Math.round(d.load / DSP_LIMIT * 100)) }; // percent of each processor
}
