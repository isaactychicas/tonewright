// Reads the Helix model list that HX Edit installs. Nothing from Line 6 is bundled here.

export const HELIX_FLOOR = 2162689;
export const FIRMWARE_350 = 0x03500000;

const FILE_KIND = {
  'amp.models': 'amp', 'preamp.models': 'preamp', 'cab.models': 'cab-legacy',
  'cabmicirs.models': 'cab', 'compressor.models': 'compressor', 'delay.models': 'delay',
  'distortion.models': 'drive', 'eq.models': 'eq', 'filter.models': 'filter',
  'gate.models': 'gate', 'modulation.models': 'modulation', 'pitch-synth.models': 'pitch',
  'reverb.models': 'reverb', 'volumepan.models': 'volume', 'wah.models': 'wah',
};

// @type values as stored by Helix presets.
const TYPE = { amp: 1, preamp: 1, cab: 2, 'cab-legacy': 2, ir: 5, delay: 7, reverb: 7 };

export class Catalog {
  constructor(raw) {
    this.hxVersion = raw.hxVersion || '';
    this.controls = raw.controls || {};
    this.models = new Map();
    for (const [file, kind] of Object.entries(FILE_KIND)) {
      for (const m of raw.files[file] || []) this.#add(m, kind);
    }
    for (const m of raw.files['fixed.models'] || []) {
      if (/^HD2_ImpulseResponse(1024|2048)$/.test(m.symbolicID)) this.#add(m, 'ir');
    }
  }

  #add(m, kind) {
    if (this.models.has(m.symbolicID)) return;
    const dev = (m.devices || []).find(d => d.id === HELIX_FLOOR);
    const params = new Map(m.params.map(p => [p.symbolicID, p]));
    this.models.set(m.symbolicID, {
      id: m.symbolicID, name: m.name || m.symbolicID, kind, type: TYPE[kind] ?? 0,
      load: m.load ?? 0, loadStereo: m.load_stereo ?? m.load ?? 0,
      mono: m.mono !== false, stereo: !!m.stereo,
      onFloor: !m.devices || !!dev, since: dev?.version ? Number(dev.version) : 0,
      irCab: m.ircablink, params,
    });
  }

  get(id) { return this.models.get(id); }

  available(firmware = FIRMWARE_350) {
    return [...this.models.values()].filter(m => m.onFloor && m.since <= firmware);
  }

  control(type) {
    let c = this.controls[type];
    for (let i = 0; c?.alias && i < 4; i++) c = this.controls[c.alias];
    return c;
  }

  // Values as a player reads them on the pedal.
  format(param, v) {
    const t = param.displayType, c = this.control(t);
    if (param.valueType === 2) return v ? 'On' : 'Off';
    if (Array.isArray(c?.format) && typeof c.format[0] === 'string') {
      return c.format[Math.round(v) - Math.round(param.min)] ?? String(v);
    }
    if (param.valueType === 0) return String(Math.round(v));
    if (t === 'percent') return `${Math.round(v * 100)}%`;
    if (t === 'generic_knob' || t === 'CabMicIr_Position') return (v * 10).toFixed(1);
    if (/volume|gain/.test(t || '')) return `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`;
    if (/low_cut/.test(t || '') && v <= param.min) return 'Off';
    if (/high_cut/.test(t || '') && v >= param.max) return 'Off';
    if (/freq|_cut/.test(t || '')) return v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${Math.round(v)} Hz`;
    if (/time|ms/.test(t || '') && c?.dspToDisplayScale === 1000) return `${Math.round(v * 1000)} ms`;
    if (t === 'cab_mic_distance') return `${v.toFixed(1)}"`;
    if (/angle/i.test(t || '')) return `${Math.round(v)}°`;
    const scaled = v * (c?.dspToDisplayScale || 1);
    return String(Math.round(scaled * 100) / 100);
  }

  choices(param) {
    const c = this.control(param.displayType);
    if (param.valueType !== 2 && Array.isArray(c?.format) && typeof c.format[0] === 'string') {
      const lo = Math.round(param.min), hi = Math.round(param.max);
      return c.format.slice(0, hi - lo + 1).map((label, i) => ({ value: lo + i, label }));
    }
    return null;
  }
}
