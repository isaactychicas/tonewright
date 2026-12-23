// Reads a cab WAV and rewrites it the way Helix stores IRs: mono, 48 kHz, 32-bit float, 2048 samples.
import { md5 } from './md5.js';
const tag = (dv, o) => String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));

export function readWav(buffer) {
  const dv = new DataView(buffer);
  if (dv.byteLength < 44 || tag(dv, 0) !== 'RIFF' || tag(dv, 8) !== 'WAVE') throw new Error('That isn’t a WAV file. Choose a cab file that ends in .wav.');
  let fmt, data;
  for (let o = 12; o + 8 <= dv.byteLength;) {
    const id = tag(dv, o), size = dv.getUint32(o + 4, true);
    if (id === 'fmt ') fmt = { code: dv.getUint16(o + 8, true), ch: dv.getUint16(o + 10, true), rate: dv.getUint32(o + 12, true), bits: dv.getUint16(o + 22, true), sub: size >= 26 ? dv.getUint16(o + 32, true) : 0 };
    if (id === 'data') { data = { o: o + 8, size: Math.min(size, dv.byteLength - o - 8) }; }
    o += 8 + size + (size & 1);
  }
  if (!fmt || !data || !fmt.ch || !fmt.rate) throw new Error('This WAV file is damaged. Try downloading it again.');
  const code = fmt.code === 0xfffe ? fmt.sub : fmt.code, b = fmt.bits / 8;
  const read = { '1:16': o => dv.getInt16(o, true) / 2 ** 15, '1:24': o => ((dv.getUint8(o + 2) << 24 | dv.getUint8(o + 1) << 16 | dv.getUint8(o) << 8) >> 8) / 2 ** 23,
    '1:32': o => dv.getInt32(o, true) / 2 ** 31, '3:32': o => dv.getFloat32(o, true), '3:64': o => dv.getFloat64(o, true) }[`${code}:${fmt.bits}`];
  if (!read) throw new Error('This kind of WAV can’t be read. Use a 16, 24 or 32-bit file.');
  const n = Math.floor(data.size / (b * fmt.ch)), channels = Array.from({ length: fmt.ch }, () => new Float32Array(n));
  for (let i = 0; i < n; i++) for (let c = 0; c < fmt.ch; c++) channels[c][i] = read(data.o + (i * fmt.ch + c) * b);
  return { rate: fmt.rate, channels };
}

// Windowed-sinc resampling, so a 44.1 or 96 kHz cab keeps its top end without folding.
function resample(x, from, to, length) {
  if (from === to) return x.slice(0, length);
  const out = new Float32Array(Math.min(length, Math.ceil(x.length * to / from))), cut = Math.min(1, to / from), half = 32 / cut;
  for (let i = 0; i < out.length; i++) {
    const t = i * from / to;
    let sum = 0;
    for (let k = Math.max(0, Math.ceil(t - half)); k <= Math.min(x.length - 1, t + half); k++) {
      const d = k - t, a = Math.PI * d * cut;
      sum += x[k] * (a ? Math.sin(a) / a : 1) * (0.5 + 0.5 * Math.cos(Math.PI * d / half));
    }
    out[i] = sum * cut;
  }
  // Keep each band at the level it had in the original when the sample spacing changes.
  for (let i = 0; i < out.length; i++) out[i] *= from / to;
  return out;
}

export function makeHelixIr(buffer, name) {
  const { rate, channels } = readWav(buffer);
  if (channels[0].length / rate > 10) throw new Error('This file is too long to be a cab. Cab files last under a second or two.');
  const src = resample(channels[0], rate, 48000, 2048), pcm = new Float32Array(2048);
  pcm.set(src);
  if (!pcm.some(v => Math.abs(v) > 1e-5)) throw new Error('This file is silent.');
  let peak = 0; for (const v of pcm) peak = Math.max(peak, Math.abs(v));
  if (peak > 1) for (let i = 0; i < 2048; i++) pcm[i] /= peak;
  if (channels[0].length * 48000 / rate > 2048) for (let i = 0; i < 128; i++) pcm[1920 + i] *= 0.5 + 0.5 * Math.cos(Math.PI * (i + 1) / 128);
  const clean = name.replace(/\.wav$/i, '').normalize('NFD').replace(/[^\x20-\x7e]/g, '').slice(0, 48) || 'Cab';
  const label = clean.length % 2 ? clean + '\0' : clean + '\0\0', out = new ArrayBuffer(12 + 26 + 8 + 8192 + 8 + 4 + 8 + label.length), dv = new DataView(out), bytes = new Uint8Array(out);
  let o = 0;
  const str = s => { for (const c of s) bytes[o++] = c.charCodeAt(0); }, u32 = v => { dv.setUint32(o, v, true); o += 4; }, u16 = v => { dv.setUint16(o, v, true); o += 2; };
  str('RIFF'); u32(out.byteLength - 8); str('WAVE');
  str('fmt '); u32(18); u16(3); u16(1); u32(48000); u32(192000); u16(4); u16(32); u16(0);
  str('data'); u32(8192); const at = o; for (const v of pcm) { dv.setFloat32(o, v, true); o += 4; }
  str('LIST'); u32(12 + label.length); str('INFO'); str('INAM'); u32(label.length); str(label);
  return { name: clean, uuid: md5(bytes.subarray(at, at + 8192)), bytes };
}
