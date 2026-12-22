// Reads the pack written by tools/bake.py.
const KIND = { uint8: Uint8Array, uint16: Uint16Array, uint32: Uint32Array, float32: Float32Array };
export function unpack(meta, buffer) {
  const arr = ([o, n, k]) => new KIND[k](buffer, o, n);
  return {
    meta, names: meta.poseNames,
    data: (name) => arr(meta[name].a),
    shape: (name) => meta[name].shape,
    mesh(name) {
      const m = meta[name], q = arr(m.p), p = new Float32Array(m.n * 3);
      for (let i = 0; i < p.length; i++) p[i] = m.lo[i % 3] + (q[i] / 65535) * m.ext[i % 3];
      return { p, i: arr(m.i), uv: m.uv && arr(m.uv), c: m.c && arr(m.c), rgb: m.rgb && arr(m.rgb), lo: m.lo, ext: m.ext };
    },
  };
}
export const stems = (pack) => Object.fromEntries(['oakA', 'oakB', 'oakC'].map((k) => [k, pack.data(k + 'S')]));
