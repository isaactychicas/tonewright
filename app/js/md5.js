// MD5 of a byte array. Helix names each cab file by the MD5 of its audio data.
const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0);
export function md5(bytes) {
  const size = ((bytes.length + 8) >> 6) + 1 << 6, buf = new Uint8Array(size), dv = new DataView(buf.buffer);
  buf.set(bytes); buf[bytes.length] = 0x80;
  dv.setUint32(size - 8, bytes.length << 3, true); dv.setUint32(size - 4, Math.floor(bytes.length / 2 ** 29), true);
  let a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476;
  for (let o = 0; o < size; o += 64) {
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i++) {
      const r = i >> 4;
      const f = r === 0 ? (b & c) | (~b & d) : r === 1 ? (d & b) | (~d & c) : r === 2 ? b ^ c ^ d : c ^ (b | ~d);
      const g = [i, 5 * i + 1, 3 * i + 5, 7 * i][r] & 15, n = S[r * 4 + (i & 3)];
      const x = (a + f + K[i] + dv.getInt32(o + g * 4, true)) | 0;
      a = d; d = c; c = b; b = (b + ((x << n) | (x >>> (32 - n)))) | 0;
    }
    a0 = (a0 + a) | 0; b0 = (b0 + b) | 0; c0 = (c0 + c) | 0; d0 = (d0 + d) | 0;
  }
  const out = new DataView(new ArrayBuffer(16));
  [a0, b0, c0, d0].forEach((v, i) => out.setInt32(i * 4, v, true));
  return [...new Uint8Array(out.buffer)].map(x => x.toString(16).padStart(2, '0')).join('');
}
