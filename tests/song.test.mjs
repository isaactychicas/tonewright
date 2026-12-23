import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { md5 } from '../app/js/md5.js';
import { makeHelixIr, readWav } from '../app/js/wav.js';
import { analyse, readTags } from '../app/js/audio.js';
import { parseLink, cleanTitle, findRig, identify } from '../app/js/identify.js';

function wav({ rate = 44100, bits = 24, ch = 2, n = 8000, f = i => Math.exp(-i / 300) * Math.sin(i / 5) }) {
  const b = bits / 8, buf = Buffer.alloc(44 + n * ch * b);
  buf.write('RIFF', 0); buf.writeUInt32LE(buf.length - 8, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(ch, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * ch * b, 28); buf.writeUInt16LE(ch * b, 32); buf.writeUInt16LE(bits, 34); buf.write('data', 36); buf.writeUInt32LE(n * ch * b, 40);
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) buf.writeIntLE(Math.round(f(i) * 0.8 * (2 ** (bits - 1) - 1)), 44 + (i * ch + c) * b, b);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length);
}

test('md5 matches node at awkward lengths', () => {
  for (const n of [0, 1, 55, 56, 63, 64, 65, 8192]) { const b = Uint8Array.from({ length: n }, (_, i) => i * 7); assert.equal(md5(b), createHash('md5').update(b).digest('hex')); }
});

test('cab files become Helix IRs', () => {
  for (const o of [{}, { bits: 16, ch: 1, rate: 48000 }, { rate: 96000, bits: 32 }]) {
    const ir = makeHelixIr(wav(o), 'Greenback 1.75in.wav'), back = readWav(ir.bytes.buffer);
    assert.equal(back.rate, 48000); assert.equal(back.channels.length, 1); assert.equal(back.channels[0].length, 2048);
    assert.equal(Buffer.from(ir.bytes.buffer).readUInt32LE(4), ir.bytes.length - 8);
    assert.equal(ir.uuid, createHash('md5').update(Buffer.from(ir.bytes.buffer).subarray(46, 46 + 8192)).digest('hex'));
  }
  const dc = r => makeHelixIr(wav({ rate: r, f: i => 0.4 * Math.exp(-i / (r * 0.004)) }), 'a').bytes, sum = b => readWav(b.buffer).channels[0].reduce((a, v) => a + v, 0);
  assert.ok(Math.abs(sum(dc(96000)) / sum(dc(48000)) - 2) < 0.05); // same gain per input sample as the source
  assert.throws(() => makeHelixIr(new ArrayBuffer(50), 'x'), /WAV/);
});

test('tempo is found in a drum pattern', () => {
  const rate = 22050;
  for (const bpm of [72, 92, 128]) {
    const x = new Float32Array(rate * 40), beat = 60 * rate / bpm;
    let seed = 1; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647 - 0.5;
    for (let b = 0; b * beat < x.length; b += 0.5) for (let i = 0; i < 2500; i++) { const o = Math.floor(b * beat) + i; if (o < x.length) x[o] += (b % 1 ? 0.15 * rnd() : b % 2 ? 0.8 * rnd() : Math.sin(i * 0.02) + (i < 200 ? 0.6 * rnd() : 0)) * Math.exp(-i / 500); }
    const a = analyse([x], rate);
    assert.ok(Math.abs(a.tempo - bpm) <= 1, `${bpm} read as ${a.tempo}`); assert.ok(a.steady);
  }
});

test('mp3 tags', () => {
  const fr = (id, t) => { const d = Buffer.concat([Buffer.from([3]), Buffer.from(t)]), h = Buffer.alloc(10); h.write(id); h.writeUInt32BE(d.length, 4); return Buffer.concat([h, d]); };
  const body = Buffer.concat([fr('TIT2', 'Today Is the Day'), fr('TPE1', 'Lincoln Brewster')]), h = Buffer.from([73, 68, 51, 3, 0, 0, 0, 0, body.length >> 7, body.length & 127]), b = Buffer.concat([h, body, Buffer.alloc(40)]);
  assert.deepEqual(readTags(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), { song: 'Today Is the Day', artist: 'Lincoln Brewster' });
});

test('links and titles', async () => {
  assert.match(parseLink('https://youtu.be/dQw4w9WgXcQ?t=3').lookup, /oembed/);
  assert.match(parseLink('https://open.spotify.com/intl-de/track/4uLU6hMCjMI75M1A2tKUQC?si=1').lookup, /4uLU6/);
  assert.match(parseLink('https://music.apple.com/us/album/x/123?i=456').lookup, /id=456/);
  assert.equal(parseLink('Today is the day'), null);
  assert.equal(cleanTitle('Lincoln Brewster - Today Is The Day (Official Live Video) | Integrity'), 'Lincoln Brewster - Today Is The Day');
  await assert.rejects(identify('https://example.com/x', null), /YouTube/);
  const rigs = [{ artist: 'Lincoln Brewster', song: '' }, { artist: 'Lincoln Brewster', song: 'Oxygen' }];
  assert.equal(findRig(rigs, { artist: 'LINCOLN BREWSTER', song: 'Oxygen' }), rigs[1]);
  assert.equal(findRig(rigs, { artist: 'Lincoln Brewster feat. Darlene Zschech', song: 'X' }), rigs[0]);
  assert.equal(findRig(rigs, { artist: 'Brewster', song: 'X' }), null);
});

test('silent and very short files are refused', () => {
  assert.throws(() => analyse([new Float32Array(22050 * 12)], 22050), /silent/);
  assert.throws(() => analyse([new Float32Array(22050 * 3)], 22050));
});

test('a version note in the title still finds the song’s own rig', () => {
  const rigs = [{ artist: 'Lincoln Brewster', song: '' }, { artist: 'Lincoln Brewster', song: 'Miraculum' }];
  for (const song of ['Miraculum', 'Miraculum (Instrumental)', 'Miraculum - Live']) assert.equal(findRig(rigs, { artist: 'Lincoln Brewster', song }), rigs[1]);
  assert.equal(findRig(rigs, { artist: 'Lincoln Brewster', song: 'Today Is the Day' }), rigs[0]);
});
