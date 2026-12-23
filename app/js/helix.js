// Writes a Helix Floor preset (.hlx) from a prepared rig.
import { HELIX_FLOOR, FIRMWARE_350 } from './catalog.js';
import { layout, valueAt, enabledAt } from './engine.js';
import { writeSwitches } from './switches.js';

const SNAPSHOT = 19;
const input = (model, on) => ({ '@input': on, '@model': model, decay: 0.5, noiseGate: false, threshold: -48 });
const output = to => ({ '@model': 'HD2_AppDSPFlowOutput', '@output': to, gain: 0, pan: 0.5 });

function emptyDsp(i) {
  return {
    inputA: input('HD2_AppDSPFlow1Input', i === 0 ? 1 : 0),
    inputB: input('HD2_AppDSPFlow2Input', 0),
    split: { '@model': 'HD2_AppDSPFlowSplitY', '@enabled': true, '@no_snapshot_bypass': false, '@position': 0, BalanceA: 0.5, BalanceB: 0.5, bypass: false },
    join: { '@model': 'HD2_AppDSPFlowJoin', '@enabled': true, '@no_snapshot_bypass': false, '@position': 8, 'A Level': 0, 'A Pan': 0.5, 'B Level': 0, 'B Pan': 0.5, 'B Polarity': false, Level: 0 },
    outputA: output(i === 0 ? 2 : 1),
    outputB: output(0),
  };
}

export function helixBlock(model, b, position) {
  const out = {
    '@model': model.id, '@position': position, '@no_snapshot_bypass': false,
    '@enabled': b.enabled !== false, '@path': 0, '@type': model.type,
  };
  for (const [id, def] of model.params) {
    if (id === '@enabled') continue;
    if (id === '@stereo') { out[id] = !!b.helix.stereo; continue; }
    if (id === '@trails') { out[id] = b.helix.trails ?? true; continue; }
    out[id] = b.helix.params[id] ?? def.default;
    if (def.valueType === 2) out[id] = !!out[id];
  }
  if (model.kind === 'ir' && b.helix.uuid) out['@uuid'] = b.helix.uuid;
  return out;
}

export function patchName(rig) {
  const n = rig.patchName || [rig.artist, rig.song].filter(Boolean).join(' ');
  return n.normalize('NFD').replace(/[^\x20-\x7e]/g, '').slice(0, 32).trim() || 'New patch';
}

export function buildHlx(rig, catalog, { now = new Date() } = {}) {
  const tempo = rig.tempo || 120;
  const dsps = layout(rig, catalog);
  const tone = { controller: {}, footswitch: {} };
  const where = new Map();

  dsps.forEach((d, i) => {
    const flow = emptyDsp(i);
    d.blocks.forEach((b, n) => {
      flow[`block${n}`] = helixBlock(catalog.get(b.helix.model), b, n);
      where.set(b.id, [`dsp${i}`, `block${n}`]);
    });
    tone[`dsp${i}`] = flow;
  });

  // Settings that differ between snapshots are handed to the snapshot controller.
  const perSnap = new Map();
  for (const b of rig.chain) {
    const names = new Set(rig.snapshots.flatMap(s => Object.keys(s.params?.[b.id] || {})));
    if (b.helix.pedal) names.add(b.helix.pedal.param); // Helix keeps a pedal position in every snapshot
    const [dsp, slot] = where.get(b.id);
    const m = catalog.get(b.helix.model);
    for (const p of names) {
      const def = m.params.get(p);
      ((tone.controller[dsp] ??= {})[slot] ??= {})[p] = {
        '@min': def.min, '@max': def.max, '@controller': SNAPSHOT, '@snapshot_disable': false,
      };
      tone[dsp][slot][p] = valueAt(rig, b, p, 0) ?? def.default;
    }
    if (b.helix.pedal) {
      const { param, controller, min = 0, max = 1 } = b.helix.pedal;
      ((tone.controller[dsp] ??= {})[slot] ??= {})[param] = { '@min': min, '@max': max, '@controller': controller, '@snapshot_disable': false };
    }
    perSnap.set(b.id, names);
    tone[dsp][slot]['@enabled'] = enabledAt(rig, b, 0);
  }

  for (let i = 0; i < 8; i++) {
    const src = Math.min(i, rig.snapshots.length) === i && rig.snapshots[i] ? i : 0;
    const used = !!rig.snapshots[i];
    const blocks = {}, controllers = {};
    for (const b of rig.chain) {
      const [dsp, slot] = where.get(b.id);
      (blocks[dsp] ??= { split: true })[slot] = enabledAt(rig, b, src);
      for (const p of perSnap.get(b.id)) {
        ((controllers[dsp] ??= {})[slot] ??= {})[p] = { '@fs_enabled': false, '@value': valueAt(rig, b, p, src) ?? catalog.get(b.helix.model).params.get(p).default };
      }
    }
    tone[`snapshot${i}`] = {
      '@custom_name': used, '@ledcolor': 0, '@name': used ? rig.snapshots[i].name.toUpperCase() : `SNAPSHOT ${i + 1}`,
      '@pedalstate': 2, '@tempo': tempo, '@valid': true, blocks, controllers,
    };
  }

  writeSwitches(tone, rig, catalog, where);

  tone.global = {
    '@model': '@global_params', '@topology0': 'A', '@topology1': 'A', '@tempo': tempo,
    '@current_snapshot': 0, '@pedalstate': 2, '@guitarinputZ': 0, '@guitarpad': 0,
    '@cursor_dsp': 0, '@cursor_path': 0, '@cursor_position': 0, '@cursor_group': 'block0',
    '@DtSelect': 2, '@PowercabVoicing': 0, '@PowercabMode': 0, '@PowercabSelect': 2,
  };

  return {
    schema: 'L6Preset', version: 6, meta: { original: 0, pbn: 0, premium: 0 },
    data: {
      device: HELIX_FLOOR, device_version: FIRMWARE_350,
      meta: {
        application: 'HX Edit', appversion: 58851328, build_sha: '7d01f5e',
        modifieddate: Math.floor(now.getTime() / 1000), name: patchName(rig),
      },
      tone,
    },
  };
}
