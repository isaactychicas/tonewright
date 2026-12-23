// Listens to a song on this Mac. Tempo and tone colour come from the whole mix, so they are hints, not the guitar alone.
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len;
    for (let k = 0; k < len / 2; k++) {
      const wr = Math.cos(ang * k), wi = Math.sin(ang * k);
      for (let i = k; i < n; i += len) {
        const j = i + len / 2, xr = re[j] * wr - im[j] * wi, xi = re[j] * wi + im[j] * wr;
        re[j] = re[i] - xr; im[j] = im[i] - xi; re[i] += xr; im[i] += xi;
      }
    }
  }
}

export function analyse(channels, rate) {
  const L = channels[0], R = channels[1] || L, N = 1024, hop = Math.round(rate / 100);
  // Up to two minutes from near the middle, where the band is most likely in.
  const span = Math.min(L.length, rate * 120), start = Math.floor((L.length - span) / 2), frames = Math.floor((span - N) / hop);
  if (L.length < rate * 10) throw new Error('This clip is too short. Use at least ten seconds of the song.');
  const win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
  const edges = [80, 250, 800, 2500, 6000, 12000], bands = [0, 0, 0, 0, 0], flux = new Float64Array(frames), level = [];
  let prev = new Float64Array(N / 2), mid = 0, side = 0;
  for (let f = 0; f < frames; f++) {
    const re = new Float64Array(N), im = new Float64Array(N), o = start + f * hop; let e = 0;
    for (let i = 0; i < N; i++) {
      const m = (L[o + i] + R[o + i]) / 2, s = (L[o + i] - R[o + i]) / 2;
      re[i] = m * win[i]; e += m * m; mid += m * m; side += s * s;
    }
    fft(re, im);
    const mag = new Float64Array(N / 2);
    for (let k = 1; k < N / 2; k++) {
      const p = re[k] ** 2 + im[k] ** 2, hz = k * rate / N;
      mag[k] = Math.log1p(Math.sqrt(p) * 100);
      if (f) flux[f] += Math.max(0, mag[k] - prev[k]);
      const b = edges.findIndex(x => hz < x) - 1; if (b >= 0) bands[b] += p;
    }
    prev = mag; level.push(10 * Math.log10(e / N + 1e-9));
  }
  if (Math.max(...level) < -60) throw new Error('This file is silent, so there is nothing to listen to.');
  const env = Float64Array.from(flux, (_, i) => { let s = 0, c = 0; for (let j = Math.max(0, i - 50); j < Math.min(frames, i + 50); j++) { s += flux[j]; c++; } return Math.max(0, flux[i] - s / c); });
  const fps = rate / hop, ac = lag => { const a = Math.floor(lag), w = lag - a; let s = 0; for (let i = 0; i + a + 1 < frames; i++) s += env[i] * ((1 - w) * env[i + a] + w * env[i + a + 1]); return s / (frames - a); };
  const zero = ac(0) || 1; let best = { score: -1 }, sum = 0, count = 0;
  for (let bpm = 60; bpm <= 180; bpm += 0.5) {
    const lag = 60 * fps / bpm, pulse = [1, 2, 3, 4].reduce((p, k) => p * Math.max(0, ac(lag * k)) / zero, 1) ** 0.25;
    const score = pulse * Math.exp(-0.5 * (Math.log2(bpm / 100) / 0.8) ** 2);
    sum += score; count++; if (score > best.score) best = { bpm, score };
  }
  const total = bands.reduce((a, b) => a + b, 0) || 1, sorted = level.sort((a, b) => a - b);
  return {
    seconds: Math.round(L.length / rate), tempo: Math.round(best.bpm), steady: best.score > 1.5 * sum / count && best.score > 0.1,
    bands: bands.map(b => Math.round(100 * b / total)), width: Math.round(100 * Math.sqrt(side / (mid + side || 1))),
    dynamics: Math.round(sorted[Math.floor(frames * 0.95)] - sorted[Math.floor(frames * 0.2)]),
  };
}

// Song title and artist from an MP3's own tags.
export function readTags(buffer) {
  const b = new Uint8Array(buffer), out = {};
  if (String.fromCharCode(b[0], b[1], b[2]) !== 'ID3') return out;
  const v = b[3], sync = o => b[o] << 21 | b[o + 1] << 14 | b[o + 2] << 7 | b[o + 3], end = Math.min(b.length, 10 + sync(6));
  if (v < 3) return out;
  for (let o = 10; o + 10 < end && b[o];) {
    const id = String.fromCharCode(...b.subarray(o, o + 4)), size = v === 4 ? sync(o + 4) : (b[o + 4] * 2 ** 24 + (b[o + 5] << 16 | b[o + 6] << 8 | b[o + 7]));
    if (id === 'TIT2' || id === 'TPE1') {
      const enc = ['iso-8859-1', 'utf-16', 'utf-16be', 'utf-8'][b[o + 10]] || 'utf-8';
      out[id === 'TIT2' ? 'song' : 'artist'] = new TextDecoder(enc).decode(b.subarray(o + 11, o + 10 + size)).split('\0')[0].trim();
    }
    if (size <= 0) break;
    o += 10 + size;
  }
  return out;
}
