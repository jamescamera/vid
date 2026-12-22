// Dresses the world: bark shrunk onto the distance function, leaves, floor, light, air.
import * as THREE from '../vendor/three.module.min.js';
import { HOLLOW, groundH, rng, smooth, lerp, clamp } from './world.js';
import { U, dress, makeMaterials } from './materials.js';

const V3 = THREE.Vector3, Y = new V3(0, 1, 0);
const attr = (a, n) => new THREE.BufferAttribute(a instanceof Float32Array ? a : new Float32Array(a), n);

function bufferOf(m, { uv = 'uv', tint = true } = {}) {
  const g = new THREE.BufferGeometry(); g.setAttribute('position', attr(m.p, 3)); g.setIndex(new THREE.BufferAttribute(m.i, 1));
  if (m.uv) g.setAttribute(uv, attr(m.uv, 2)); if (m.c && tint) g.setAttribute('tint', attr(Float32Array.from(m.c, (v) => v / 255), 1)); if (m.rgb) g.setAttribute('color', attr(Float32Array.from(m.rgb, (v) => Math.pow(v / 255, 2.0)), 3));
  g.computeVertexNormals(); return g;
}

/** Leaf lying on the floor: a curled strip over one cell of the leaf atlas. */
function litterLeaf(cell, curl, roll, r) {
  const nx = 5, ny = 3, p = [], uv = [], ix = [], cx = cell % 4, cy = Math.floor(cell / 4);
  for (let i = 0; i <= nx; i++) for (let j = 0; j < ny; j++) {
    const u = i / nx, v = j / (ny - 1), x = -0.14 + 1.18 * u - 0.45, y = (v - 0.5) * 0.7; const z = 0.5 * curl * x * x * 1.6 + roll * y * y * 3 + 0.05 * Math.sin(x * 7 + r) * (Math.abs(y) * 3) + 0.12 * Math.abs(y);
    p.push(x, z, y); uv.push((cx + clamp(u, 0.004, 0.996)) / 4, (cy + clamp(v, 0.006, 0.994)) / 2);
  }
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny - 1; j++) { const a = i * ny + j; ix.push(a, a + 1, a + ny, a + 1, a + ny + 1, a + ny); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', attr(p, 3)); g.setAttribute('uv', attr(uv, 2)); g.setAttribute('tint', attr(new Float32Array(p.length / 3), 1)); g.setIndex(ix); g.computeVertexNormals(); return g;
}

function barkField(img) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height).data, w = c.width, h = c.height, wrap = (a, n) => ((a % n) + n) % n;
  return (u, v) => { const fx = wrap(u, 1) * w, fy = wrap(-v, 1) * h, i = Math.floor(fx), j = Math.floor(fy), s = fx - i, t = fy - j, q = (a, b) => d[(wrap(b, h) * w + wrap(a, w)) * 4] / 255; return lerp(lerp(q(i, j), q(i + 1, j), s), lerp(q(i, j + 1), q(i + 1, j + 1), s), t); };
}

class Shape {                                                     // several grids merged into one geometry
  constructor() { this.p = []; this.uv = []; this.c = []; this.ix = []; this.seams = []; }
  grid(rows, cols, fn, flip = false, seam = false) {
    const o = this.p.length / 3; for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const [x, y, z, u, v, c] = fn(i, j); this.p.push(x, y, z); this.uv.push(u, v); this.c.push(c, c, c); }
    for (let i = 0; i < rows - 1; i++) for (let j = 0; j < cols - 1; j++) { const a = o + i * cols + j, b = a + 1, d = a + cols, e = d + 1; if (flip) this.ix.push(a, b, d, b, e, d); else this.ix.push(a, d, b, b, d, e); }
    if (seam) this.seams.push([o, rows, cols]);
  }
  build() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', attr(this.p, 3)); g.setAttribute('uv', attr(this.uv, 2)); g.setAttribute('color', attr(this.c, 3)); g.setIndex(this.ix); g.computeVertexNormals(); const n = g.attributes.normal, a = new V3(), b = new V3();
    for (const [o, r, c] of this.seams) for (let i = 0; i < r; i++) { const k = o + i * c, l = k + c - 1; a.fromBufferAttribute(n, k); b.fromBufferAttribute(n, l); a.add(b).normalize(); n.setXYZ(k, a.x, a.y, a.z); n.setXYZ(l, a.x, a.y, a.z); }
    return g;
  }
}

function treeGeometry(world, T, bark, hi, this_low) {
  const S = new Shape(), home = T.id === 0, base = T.trunk.p[1], ys = []; const cols = hi ? (home ? 128 : this_low ? 60 : 84) : 22;
  for (let y = base + 0.12; y < 9; ) { ys.push(y); const near = home && Math.abs(y - HOLLOW.y) < 0.2; y += hi ? (near ? 0.010 : (y - base < 1.2 ? 0.028 : 0.05) * (this_low ? 1.4 : 1)) : 0.3; }
  S.grid(ys.length, cols + 1, (i, j) => {
    const y = ys[i], a = world.trunkAt(T, y); let q = (j / cols) * 2 - 1; if (home && hi) q = Math.sign(q) * Math.pow(Math.abs(q), 1.45); const th = q * Math.PI, cx = Math.cos(th), sz = Math.sin(th), u = q + 1, v = (y - base) / 1.75; let r = a[3], shade = 1;
    for (let k = 0; k < 4; k++) r = clamp(r - world.treeDist(T, a[0] + cx * r, y, a[2] + sz * r) * 0.9, a[3] * 0.8, a[3] + 0.42);
    const e = home ? Math.hypot((y - HOLLOW.y) / HOLLOW.h, (th * a[3]) / HOLLOW.w) : 9; r += (bark(u, v) - 1) * 0.034 * smooth(0.95, 1.6, e);
    if (home) { if (e < 2.2) { r += 0.016 * Math.exp(-Math.pow((e - 1.25) / 0.28, 2)); const k = smooth(1.1, 0.72, e); r = lerp(r, 0.10, k); shade = lerp(1, 0.012, smooth(1.12, 0.84, e)); } }
    return [a[0] + cx * r, y, a[2] + sz * r, u, v, shade];
  }, false, true);
  const t = new V3(), s = new V3(), up = new V3();
  for (const l of T.limbs) {
    const step = hi ? (this_low ? 0.05 : 0.032) : 0.2, m = hi ? (this_low ? 12 : 18) : 6, L = l.len, s0 = Math.max(0.06, l.root * 0.85), n = Math.ceil((L - s0) / step) + 2;
    S.grid(n, m + 1, (i, j) => {
      const last = i === n - 1, sL = Math.min(L, s0 + i * step), k = sL / l.step, a = l.at(k), d = l.dir(k); t.set(d[0], d[1], d[2]); s.crossVectors(Y, t).normalize(); up.crossVectors(t, s); const an = (j / m) * 2 * Math.PI - Math.PI, ca = Math.cos(an), sa = Math.sin(an), dx = up.x * ca + s.x * sa, dy = up.y * ca + s.y * sa, dz = up.z * ca + s.z * sa, u = 0.27 * (1 - Math.abs(an) / Math.PI) + l.id * 0.173, v = sL / 1.75 + l.id * 0.31; let r = a[3];
      for (let q = 0; q < 3; q++) r = clamp(r - world.treeDist(T, a[0] + dx * r, a[1] + dy * r, a[2] + dz * r, false) * 0.9, a[3] * 0.7, a[3] + 0.09);
      r += (bark(u, v) - 1) * Math.min(0.016, a[3] * 0.2); r *= Math.sqrt(Math.max(0.0004, 1 - Math.pow(smooth(L - 0.07, L + 0.004, sL), 2))); if (last) r = 0.001;
      return [a[0] + dx * r + (last ? t.x * 0.008 : 0), a[1] + dy * r, a[2] + dz * r + (last ? t.z * 0.008 : 0), u, v, 1];
    }, true, true);
  }
  return S.build();
}

function crownGeometry(centres, size, seed) {
  const g = rng(seed), p = [], uv = [], nrm = [], tint = [], ix = [], n = centres.length / 3, a = new V3(), b = new V3(), up = new V3(), c = new V3(); let cy = 0; for (let i = 0; i < n; i++) cy += centres[i * 3 + 1] / n;
  for (let i = 0; i < n; i++) for (let q = 0; q < 2; q++) {
    c.set(centres[i * 3], centres[i * 3 + 1], centres[i * 3 + 2]); const s = size * g.range(0.75, 1.2) * 0.5, th = g.range(0, 6.283), tilt = q ? g.range(0.9, 1.5) : g.range(-0.45, 0.45);
    a.set(Math.cos(th), 0, Math.sin(th)); up.set(-Math.sin(th) * Math.sin(tilt), Math.cos(tilt), Math.cos(th) * Math.sin(tilt)); b.crossVectors(up, a); const k = [0, 0, 0, 1, 1, 2, 3][Math.floor(g() * 7)], ux = (k % 2) / 2, uy = k < 2 ? 0.5 : 0, o = p.length / 3, tn = g();
    const nn = c.clone().setY((c.y - cy) * 1.2).normalize().multiplyScalar(0.7).addScaledVector(up, 0.6).normalize();
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { p.push(c.x + (a.x * x + b.x * y) * s, c.y + (a.y * x + b.y * y) * s, c.z + (a.z * x + b.z * y) * s); uv.push(ux + (x * 0.495 + 0.5) / 2, uy + (y * 0.495 + 0.5) / 2); nrm.push(nn.x, nn.y, nn.z); tint.push(tn); }
    ix.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  const G = new THREE.BufferGeometry(); G.setAttribute('position', attr(p, 3)); G.setAttribute('uv', attr(uv, 2)); G.setAttribute('normal', attr(nrm, 3)); G.setAttribute('tint', attr(tint, 1)); G.setIndex(ix); return G;
}

/** The upper wood of a forest oak without its stem, for oaks whose trunk is modelled in detail. */
function crownWood(W, stem) {
  const p = W.attributes.position, ix = W.index.array, out = [], inside = (i) => { const y = p.getY(i); if (y > 7.2) return false; let k = 0; while (k < stem.length / 4 - 2 && stem[(k + 1) * 4 + 1] < y) k++; return Math.hypot(p.getX(i) - stem[k * 4], p.getZ(i) - stem[k * 4 + 2]) < stem[k * 4 + 3] * 1.25; };
  for (let i = 0; i < ix.length; i += 3) if (!(inside(ix[i]) && inside(ix[i + 1]) && inside(ix[i + 2]))) out.push(ix[i], ix[i + 1], ix[i + 2]); const g = W.clone(); g.setIndex(out); return g;
}

export class Scene {
  constructor(pack, tex, world, quality) {
    this.pack = pack; this.world = world; this.q = quality; this.low = quality === 'low'; const S = (this.scene = new THREE.Scene()); this.M = makeMaterials(tex, quality); this.tex = tex; S.fog = new THREE.FogExp2(0xb9a77c, 0.032);
    this.sun = new THREE.DirectionalLight(0xffffff, 6); this.hemi = new THREE.HemisphereLight(0xcfe0ff, 0x5a4326, 1); S.add(this.sun, this.sun.target, this.hemi); const sh = this.sun.shadow; this.sun.castShadow = true; sh.mapSize.setScalar(this.low ? 1024 : 2048); const R = this.low ? 5.5 : 8; Object.assign(sh.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 50 }); sh.bias = -0.0006; sh.normalBias = 0.012; this.shadowR = R; this.lastShadow = new V3(1e3, 0, 0);
  }
  *build() {                                                      // yields its progress so that the page stays alive
    const { world: w, pack, M, scene: S } = this, bark = barkField(this.tex.barkH.image); this.trees = [];
    for (const T of w.trees) {
      const hi = new THREE.Mesh(treeGeometry(w, T, bark, true, this.low), M.bark), lo = new THREE.Mesh(treeGeometry(w, T, bark, false), M.barkFar); for (const m of [hi, lo]) { m.castShadow = m.receiveShadow = true; S.add(m); } this.trees.push({ T, hi, lo }); yield 0.1 + 0.55 * (this.trees.length / w.trees.length);
    }
    M.bark.vertexColors = true; M.barkFar.vertexColors = true;
    this.forest(); yield 0.72; this.foliage(); yield 0.82; this.floor(); yield 0.92; this.air(); this.things(); yield 1;
  }
  inst(geo, mat, list, { cast = true, receive = true } = {}) { const m = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((x, i) => m.setMatrixAt(i, x)); m.castShadow = cast; m.receiveShadow = receive; m.frustumCulled = false; this.scene.add(m); return m; }

  forest() {
    const g = rng(99), { world: w, pack, M } = this, kinds = { oakA: [], oakB: [], oakC: [] }, near = { oakA: [], oakB: [], oakC: [] }, bush = [], spots = w.trees.map((t) => [t.x, t.z]), mat = (x, y, z, r, s) => new THREE.Matrix4().compose(new V3(x, y, z), new THREE.Quaternion().setFromAxisAngle(Y, r), new V3(s, s, s));
    for (const t of w.trees) near[t.kind].push(mat(t.x, t.y, t.z, t.rot, t.s));
    const N = this.low ? 46 : 110; let k = 0, n = 0; while (n < N && k++ < 9000) { const a = g.range(0, 6.283), r = 17 + 46 * Math.pow(g(), 0.8), x = r * Math.cos(a), z = r * Math.sin(a); if (spots.some((s) => Math.hypot(s[0] - x, s[1] - z) < 3.6)) continue; spots.push([x, z]); kinds[g.pick(['oakA', 'oakB', 'oakC'])].push(mat(x, groundH(x, z) - 0.1, z, g.range(0, 6.283), g.range(0.9, 1.3))); n++; }
    k = 0; n = 0; while (n < (this.low ? 40 : 80) && k++ < 5000) { const a = g.range(0, 6.283), r = n < 14 ? g.range(5, 17) : g.range(17, 42), x = r * Math.cos(a), z = r * Math.sin(a), c = w.bridges.every(([p]) => { const o = p.tree, e = p.at(p.n - 1); return Math.hypot(x - lerp(o.x, e[0], 1), z - lerp(o.z, e[2], 1)) > 2.6; }); if (!c || w.trees.some((t) => Math.hypot(t.x - x, t.z - z) < 1.9)) continue; bush.push(mat(x, groundH(x, z), z, g.range(0, 6.283), g.range(0.5, 1.0))); n++; }
    for (const q of ['oakA', 'oakB', 'oakC']) { const W = bufferOf(pack.mesh(q + 'W')), C = crownGeometry(pack.data(q + 'C'), 1.55, 5); W.setAttribute('color', attr(new Float32Array(W.attributes.position.count * 3).fill(1), 3)); if (near[q].length) { this.inst(crownWood(W, pack.data(q + 'S')), M.barkFar, near[q]); this.inst(C, M.crown, near[q]); } this.inst(W, M.barkFar, kinds[q], { cast: false }); this.inst(C, M.crown, kinds[q], { cast: false, receive: false }); }
    const W = bufferOf(pack.mesh('bushW')); W.setAttribute('color', attr(new Float32Array(W.attributes.position.count * 3).fill(1), 3)); this.inst(W, M.barkFar, bush); this.inst(crownGeometry(pack.data('bushC'), 0.62, 8), M.crown, bush);
  }

  foliage() {
    const g = rng(5), { world: w, pack, M } = this, q = new THREE.Quaternion(), m = new THREE.Matrix4(), T = new V3(), S = new V3(), P = new V3(), D = new V3(), N = new V3(), B = new V3(); this.sprays = [[], [], [], [], [], []]; const moss = [[], [], []];
    const put = (list, p, dir, up, s) => { N.copy(up).addScaledVector(dir, -up.dot(dir)).normalize(); B.crossVectors(dir, N); m.makeBasis(dir, N, B); q.setFromRotationMatrix(m); list.push({ p: p.clone(), m: new THREE.Matrix4().compose(p, q, new V3(s, s, s)) }); };
    for (const l of w.limbs) {
      const from = l.len * 0.34; for (let s = from; s < l.len; s += (this.low ? 0.17 : 0.115)) {
        const k = s / l.step, a = l.at(k), d = l.dir(k); T.set(...d); S.crossVectors(T, Y).normalize(); const sd = g() < 0.5 ? -1 : 1, down = g.range(-0.75, 0.15); D.copy(S).multiplyScalar(sd).addScaledVector(Y, down).addScaledVector(T, g.range(0.1, 0.9)).normalize(); P.set(a[0], a[1], a[2]).addScaledVector(S, sd * a[3] * 0.8).addScaledVector(Y, down * a[3] * 0.6); put(g.pick(this.sprays), P, D, Y, g.range(0.8, 1.35));
      }
      const a = l.at(l.n - 1); T.set(...l.dir(l.n - 2)); S.crossVectors(T, Y).normalize(); for (const e of [-0.9, 0.9]) { D.copy(T).addScaledVector(S, e).addScaledVector(Y, -0.35).normalize(); put(g.pick(this.sprays), P.set(a[0], a[1] - 0.004, a[2]), D, Y, g.range(0.8, 1.1)); }
      if (!this.low || l === w.bridges[0][0]) for (let s = l.root + 0.05; s < l.len * 0.92; s += 0.05) { const k = s / l.step, b = l.at(k), an = g.range(-1.1, 1.1); if (b[3] < 0.03 || g() < 0.3) continue; T.set(...l.dir(k)); S.crossVectors(T, Y).normalize(); N.crossVectors(S, T); D.copy(N).multiplyScalar(Math.cos(an)).addScaledVector(S, Math.sin(an)); const up = D.clone(); P.set(b[0], b[1], b[2]).addScaledVector(up, b[3] - 0.006); const f = T.clone().applyAxisAngle(up, g.range(0, 6.28)); put(moss[g() * 3 | 0], P, f.addScaledVector(up, -f.dot(up)).normalize(), up, g.range(0.8, 1.5)); }
    }
    const mk = (geo, mat, n, cast) => { const x = new THREE.InstancedMesh(geo, mat, n); x.castShadow = cast; x.receiveShadow = true; x.frustumCulled = false; x.count = 0; this.scene.add(x); return x; };
    this.sets = this.sprays.map((l, i) => ({ list: l, range: this.low ? 8 : 16, mesh: [mk(bufferOf(pack.mesh(`sprayL${i}`)), M.spray, l.length, true), mk(bufferOf(pack.mesh(`sprayW${i}`)), M.sprayWood, l.length, false)] })).concat(moss.map((l, i) => ({ list: l, range: this.low ? 2.2 : 4, mesh: [mk(bufferOf(pack.mesh(`moss${i}`), { uv: 'herbUv' }), M.moss, Math.max(1, l.length), false)] })));
    const F = [[], [], [], []]; for (const f of w.ferns) { const n = 5 + (g() * 3 | 0), a0 = g.range(0, 6.28); for (let c = 0; c < 2; c++) { const ca = g.range(0, 6.28), cr = c ? f.r * 0.5 : 0, cx = f.x + Math.cos(ca) * cr, cz = f.z + Math.sin(ca) * cr; for (let i = 0; i < n; i++) { const a = a0 + c + (i / n) * 6.283 + g.range(-0.2, 0.2), s = g.range(0.65, 1.0) * (c ? 0.8 : 1); F[g() * 4 | 0].push(new THREE.Matrix4().compose(P.set(cx, groundH(cx, cz) - 0.03, cz), q.setFromAxisAngle(Y, a), new V3(s, s, s))); } } }
    F.forEach((l, i) => { const near = pack.mesh(`fern${i}`), list = l.map((m) => ({ p: new V3().setFromMatrixPosition(m), m })); this.sets.push({ list, range: this.low ? 3.5 : 6.5, mesh: [mk(bufferOf(near, { uv: 'herbUv' }), M.fern, Math.max(1, l.length), true)] }, { list, from: this.low ? 3.5 : 6.5, range: 40, mesh: [mk(bufferOf(pack.mesh(`fernF${i}`), { uv: 'herbUv' }), M.fern, Math.max(1, l.length), false)] }); });
    const fl = []; for (let i = 0; i < 26; i++) { const t = g.pick(w.trees), a = g.range(0, 6.28), r = g.range(0.65, 1.7), x = t.x + Math.cos(a) * r, z = t.z + Math.sin(a) * r, s = g.range(0.6, 1.4); fl.push(new THREE.Matrix4().compose(P.set(x, groundH(x, z) + 0.078 * s, z), q.setFromAxisAngle(new V3(g.range(-1, 1), 0, g.range(-1, 1)).normalize(), 0.15), new V3(s, s, s))); } this.inst(bufferOf(pack.mesh('fly')), M.solid, fl, { cast: false });
    for (const L of w.logs) { const s = new Shape(), tn = new V3(), sd = new V3(), up = new V3(), n = 60, c = 26, bf = barkField(this.tex.barkH.image); s.grid(n + 3, c + 1, (i, j) => { const e = i === 0 ? 1 : i === n + 2 ? 2 : 0, k = clamp((i - 1) / n, 0, 1) * (L.n - 1), a = L.at(k), d = L.dir(k); tn.set(...d); sd.crossVectors(Y, tn).normalize(); up.crossVectors(tn, sd); const an = (j / c) * 2 * Math.PI, u = j / c, v = k * L.step / 1.75, r = e ? 0.002 : a[3] + (bf(u, v) - 1) * 0.02; return [a[0] + (up.x * Math.cos(an) + sd.x * Math.sin(an)) * r, a[1] + (up.y * Math.cos(an) + sd.y * Math.sin(an)) * r, a[2] + (up.z * Math.cos(an) + sd.z * Math.sin(an)) * r, u, v, e ? 0.3 : 1]; }, true, true); const o = new THREE.Mesh(s.build(), M.bark); o.castShadow = o.receiveShadow = true; this.scene.add(o); }
    this.lastFill = new V3(1e3, 0, 0);
  }
  refill(eye) {
    if (this.lastFill.distanceTo(eye) < 0.8) return; this.lastFill.copy(eye);
    for (const s of this.sets) { let n = 0; const r2 = s.range * s.range, r1 = s.from ? s.from * s.from : -1; for (const e of s.list) { const q = e.p.distanceToSquared(eye); if (q >= r2 || q < r1) continue; for (const m of s.mesh) m.setMatrixAt(n, e.m); n++; } for (const m of s.mesh) { m.count = n; m.instanceMatrix.needsUpdate = true; } }
    for (const t of this.trees) { const near = Math.hypot(t.T.x - eye.x, t.T.z - eye.z) < (this.low ? 4.4 : 7); t.hi.visible = near; t.lo.visible = !near; }
  }

  floor() {
    const { M, pack, low } = this, g = rng(31), n = low ? 90 : 150, p = [], ix = []; const warp = (t) => Math.sign(t) * (Math.pow(Math.abs(t), 3) * 74 + Math.abs(t) * 2.2);
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) p.push(warp((i / n) * 2 - 1), 0, warp((j / n) * 2 - 1)); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const a = i * (n + 1) + j; ix.push(a, a + 1, a + n + 1, a + 1, a + n + 2, a + n + 1); }
    const G = new THREE.BufferGeometry(); G.setAttribute('position', attr(p, 3)); G.setAttribute('normal', attr(new Float32Array(p.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); G.setAttribute('uv', attr(new Float32Array((p.length / 3) * 2), 2)); G.setIndex(ix); const m = new THREE.Mesh(G, M.ground); m.frustumCulled = false; m.receiveShadow = true; this.scene.add(m);
    const field = (key, src, mat, n, tile, [s0, s1], opts = {}) => {
      const geo = new THREE.InstancedBufferGeometry(); for (const k in src.attributes) geo.setAttribute(k, src.attributes[k]); geo.setIndex(src.index); if (!geo.attributes.tint) geo.setAttribute('tint', attr(new Float32Array(src.attributes.position.count), 1)); const spot = [], pose = [], tl = opts.tilt ?? 0.3;
      for (let i = 0; i < n; i++) { spot.push(g.range(0, tile), g.range(0, tile), g.range(0, 6.283), g.range(s0, s1)); pose.push((g() + g() - 1) * tl * 1.6, (g() + g() - 1) * tl * 1.6, g() * (opts.stack ?? 0), g()); }
      geo.setAttribute('spot', new THREE.InstancedBufferAttribute(new Float32Array(spot), 4)); geo.setAttribute('pose', new THREE.InstancedBufferAttribute(new Float32Array(pose), 4)); geo.instanceCount = n; const o = new THREE.Mesh(geo, M.field(key, tile, mat, opts)); o.frustumCulled = false; o.receiveShadow = true; this.scene.add(o); return o;
    };
    const leafMat = () => new THREE.MeshLambertMaterial({ map: this.tex.leaf, alphaTest: 0.5, side: THREE.DoubleSide }), k = low ? 0.5 : 1, litterTone = 'diffuseColor.rgb *= mix(.75, 1.75, vTint);';
    [[4, 0.8, 0.25], [5, 0.5, 0.4], [7, 1.0, 0.3], [4, 0.2, 0.7], [6, 0.6, 0.2], [3, 0.5, 0.3]].forEach(([cell, curl, roll], i) => { const G2 = litterLeaf(cell, curl, roll, i); field('leafN', G2, leafMat(), Math.round([520, 700, 400, 420, 330, 120][i] * k), 5.5, [0.075, 0.12], { leaf: true, stack: 0.018, colour: litterTone }); if (i < 4) field('leafF', G2, leafMat(), Math.round([800, 1000, 500, 600][i] * k), 24, [0.12, 0.19], { leaf: true, stack: 0.012, tilt: 0.42, colour: litterTone }); });
    const herbM = () => new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), hc = 'diffuseColor.rgb = mix(vec3(.05,.12,.015), vec3(.17,.34,.05), clamp(vH.y,0.,1.)) * (.75 + .5 * vTint);';
    for (let i = 0; i < 5; i++) field('sorrel', bufferOf(pack.mesh(`sorrel${i}`), { uv: 'herbUv' }), herbM(), Math.round((low ? 40 : 100)), 6, [0.75, 1.35], { leaf: 'herb', patch: 'smoothstep(.50, .66, vnoise(c0 * .85))', tilt: 0.1, sway: 0.06, colour: hc });
    for (let i = 0; i < 3; i++) field('mossF', bufferOf(pack.mesh(`moss${i}`), { uv: 'herbUv' }), herbM(), Math.round((low ? 40 : 120)), 5, [1.2, 2.4], { leaf: 'herb', patch: 'smoothstep(.45, .6, vnoise(c0 * .35 + 7.))', tilt: 0.1, colour: 'diffuseColor.rgb = mix(vec3(.04,.07,.01), vec3(.25,.31,.05), clamp(vH.y,0.,1.));' });
    for (let i = 0; i < 4; i++) field('twig', bufferOf(pack.mesh(`twig${i}`)), new THREE.MeshLambertMaterial({ color: 0x7a5e42 }), Math.round(70 * k), 6, [0.8, 1.6], { tilt: 0.12, lift: 0.008 });
    for (let i = 0; i < 2; i++) { field('stone', bufferOf(pack.mesh(`stone${i}`)), new THREE.MeshLambertMaterial({ color: 0x5b4a39 }), Math.round(300 * k), 4, [0.0012, 0.0045], { tilt: 1 }); field('bell', bufferOf(pack.mesh(`bell${i}`)), new THREE.MeshLambertMaterial({ vertexColors: true }), 90, 9, [0.8, 1.4], { patch: 'smoothstep(.62, .7, vnoise(c0 * 1.3 + 3.))', tilt: 0.2 }); }
  }

  air() {
    const S = this.scene, g = rng(77), add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false };
    this.skyU = { uTop: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() }, uSun: U.uSun, uDisc: { value: 1 } };
    const sky = new THREE.Mesh(new THREE.SphereGeometry(90, 32, 20), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.skyU, vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); }', fragmentShader: `varying vec3 d; uniform vec3 uTop, uHor, uGlow, uSun; uniform float uDisc; void main(){ vec3 n = normalize(d); float s = max(dot(n, uSun), 0.); vec3 c = mix(uHor, uTop, pow(clamp(n.y, 0., 1.), .9)); c += uGlow * (.55 * pow(s, 5.) + .5 * pow(s, 28.) + uDisc * 3. * pow(s, 900.)); gl_FragColor = vec4(c, 1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` })); sky.renderOrder = -10; sky.frustumCulled = false; S.add(sky);
    // shafts of light: soft sheets that lie along the sunbeams and always turn their face to you
    const N = this.low ? 12 : 26, geo = new THREE.InstancedBufferGeometry(); geo.setAttribute('position', attr([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); geo.setIndex([0, 1, 2, 0, 2, 3]); const s = []; for (let i = 0; i < N; i++) s.push(g.range(0, 18), g.range(0, 18), g.range(0.12, 0.55), g()); geo.setAttribute('s', new THREE.InstancedBufferAttribute(new Float32Array(s), 4)); geo.instanceCount = N;
    this.shaftU = { uSun: U.uSun, uEye: U.uEye, uTime: U.uTime, uCol: { value: new THREE.Color() } };
    const sh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ ...add, side: THREE.DoubleSide, uniforms: this.shaftU, vertexShader: `attribute vec4 s; uniform vec3 uSun, uEye; uniform float uTime; varying vec2 q; varying float a; void main(){ vec2 c = s.xy + floor((uEye.xz - s.xy) / 18. + .5) * 18.; vec3 b = vec3(c.x, -.2, c.y); vec3 m = b + uSun * 5.; vec3 side = normalize(cross(uSun, m - uEye)); vec3 p = b + uSun * position.y * 11. + side * position.x * s.z; q = position.xy; vec3 r = m - uEye; float d = length(r - uSun * dot(r, uSun)); a = smoothstep(.7, 2.4, d) * smoothstep(9., 5., length(c - uEye.xz)) * (.55 + .45 * sin(uTime * .25 + s.w * 40.)); gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`, fragmentShader: `varying vec2 q; varying float a; uniform vec3 uCol; void main(){ float k = (1. - q.x * q.x); k *= k; k *= smoothstep(0., .25, q.y) * smoothstep(1., .55, q.y) * (.75 + .25 * sin(q.x * 9. + a * 20.)); gl_FragColor = vec4(uCol * k * a, 1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}` })); sh.frustumCulled = false; sh.renderOrder = 5; S.add(sh);
    const D = this.low ? 220 : 520, dp = []; for (let i = 0; i < D; i++) dp.push(g.range(0, 3), g.range(0, 3), g.range(0, 3)); const dg = new THREE.BufferGeometry(); dg.setAttribute('position', attr(dp, 3)); this.dustU = { uEye: U.uEye, uTime: U.uTime, uSun: U.uSun, uCol: { value: new THREE.Color() }, uPx: { value: 1 } };
    const du = new THREE.Points(dg, new THREE.ShaderMaterial({ ...add, uniforms: this.dustU, vertexShader: `uniform vec3 uEye, uSun; uniform float uTime, uPx; varying float a; void main(){ vec3 p = position + vec3(sin(uTime * .21 + position.y * 9.) * .12, -uTime * .018, cos(uTime * .17 + position.x * 7.) * .12); p = p + floor((uEye - p) / 3. + .5) * 3.; vec3 r = p - uEye; float d = length(r); a = smoothstep(1.5, .9, d) * smoothstep(.06, .2, d) * (.12 + .88 * pow(max(dot(r / d, uSun), 0.), 3.)); vec4 v = viewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * v; gl_PointSize = clamp(uPx * .0035 / -v.z, 1., 7. * uPx / 700.); }`, fragmentShader: `varying float a; uniform vec3 uCol; void main(){ float k = smoothstep(.5, .0, length(gl_PointCoord - .5)); gl_FragColor = vec4(uCol * k * a, 1.);\n#include <colorspace_fragment>\n}` })); du.frustumCulled = false; S.add(du);
    // leaves letting go
    const L = 46, lg = new THREE.InstancedBufferGeometry(), src = litterLeaf(3, 0.6, 0.3, 1); for (const k in src.attributes) lg.setAttribute(k, src.attributes[k]); lg.setIndex(src.index); const f = []; for (let i = 0; i < L; i++) f.push(g.range(0, 12), g.range(0, 7), g.range(0, 12), g()); lg.setAttribute('f', new THREE.InstancedBufferAttribute(new Float32Array(f), 4)); lg.instanceCount = L;
    const fm = dress(new THREE.MeshLambertMaterial({ map: this.tex.leaf, alphaTest: 0.5, side: THREE.DoubleSide }), { key: 'fall', leaf: true, vertHead: 'attribute vec4 f;', vert: { beginnormal_vertex: `float ft = uTime * (.32 + .2 * f.w) + f.w * 50.; vec3 fp = vec3(f.x + .35 * sin(ft * 2.6) + uTime * .12, f.y - ft, f.z + .3 * cos(ft * 2.1)); fp = fp + floor((uEye + vec3(0., 1.5, 0.) - fp) / vec3(12., 7., 12.) + .5) * vec3(12., 7., 12.); float r1 = ft * 3. + f.w * 9., r2 = sin(ft * 2.6) * 1.1; mat3 FR = mat3(cos(r1), 0., -sin(r1), 0., 1., 0., sin(r1), 0., cos(r1)) * mat3(1., 0., 0., 0., cos(r2), sin(r2), 0., -sin(r2), cos(r2)); objectNormal = FR * objectNormal;`, begin_vertex: 'transformed = FR * position * .095 + fp;' }, frag: { map_fragment: 'diffuseColor.rgb *= 1.4;' } });
    const fall = new THREE.Mesh(lg, fm); fall.frustumCulled = false; S.add(fall);
  }

  things() {
    const { pack, scene: S, M } = this; this.acornGeo = bufferOf(pack.mesh('acorn')); this.acorns = new THREE.InstancedMesh(this.acornGeo, M.solid, 40); this.acorns.castShadow = this.acorns.receiveShadow = true; this.acorns.frustumCulled = false; this.acorns.count = 0; S.add(this.acorns);
    // a glint so that an acorn can be told from the litter, and the scent you follow
    const glow = (n, attrs, vs, fs, u) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', attr(new Float32Array(n * 3), 3)); for (const k in attrs) g.setAttribute(k, attr(new Float32Array(n * attrs[k]), attrs[k])); const o = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...u, uTime: U.uTime, uPx: this.dustU.uPx }, vertexShader: vs, fragmentShader: fs })); o.frustumCulled = false; S.add(o); return o; };
    this.glint = glow(40, { k: 1 }, 'attribute float k; uniform float uTime, uPx; varying float a; void main(){ vec4 v = viewMatrix * vec4(position, 1.); a = k * (.55 + .45 * sin(uTime * 2.4 + position.x * 5.)) * smoothstep(14., 5., -v.z); gl_Position = projectionMatrix * v; gl_PointSize = uPx * (.10 / max(-v.z, .25) + .008); }', 'varying float a; void main(){ vec2 p = gl_PointCoord - .5; float r = length(p), c = exp(-r * r * 26.) * .28 + exp(-abs(p.x) * 34.) * exp(-abs(p.y) * 9.) * .8 + exp(-abs(p.y) * 34.) * exp(-abs(p.x) * 9.) * .8; gl_FragColor = vec4(vec3(1., .74, .32) * c * a * smoothstep(.5, .3, r), 1.); }', {});
    this.scentU = { uOn: { value: 0 } }; this.scent = glow(360, { hue: 3 }, 'attribute vec3 hue; uniform float uTime, uPx, uOn; varying vec3 c; void main(){ vec4 v = viewMatrix * vec4(position, 1.); c = hue * uOn; gl_Position = projectionMatrix * v; gl_PointSize = uPx * (.022 / max(-v.z, .3) + .009); c *= smoothstep(.2, .9, -v.z); }', 'varying vec3 c; void main(){ float r = length(gl_PointCoord - .5); gl_FragColor = vec4(c * exp(-r * r * 22.) * smoothstep(.5, .3, r), 1.); }', this.scentU);
    // the promise of a leap
    this.arcG = new THREE.BufferGeometry(); this.arcG.setAttribute('position', attr(new Float32Array(180), 3)); this.arc = new THREE.Points(this.arcG, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, uniforms: { uPx: this.dustU.uPx, uC: { value: new THREE.Color(1, 0.93, 0.75) } }, vertexShader: 'uniform float uPx; varying float a; void main(){ vec4 v = viewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * v; a = smoothstep(.15, .5, -v.z); gl_PointSize = uPx * (.012 / max(-v.z, .2) + .004); }', fragmentShader: 'varying float a; uniform vec3 uC; void main(){ float r = length(gl_PointCoord - .5); gl_FragColor = vec4(uC, a * .85 * smoothstep(.5, .32, r)); }' })); this.arc.frustumCulled = false; this.arc.visible = false; S.add(this.arc);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.066, 36), new THREE.MeshBasicMaterial({ color: 0xffe9b8, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthTest: false, fog: false })); this.ring.visible = false; S.add(this.ring);
  }
  setAcorns(list) {
    const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), m = new THREE.Matrix4(), N = new V3(); let n = 0; const p = this.glint.geometry.attributes.position, k = this.glint.geometry.attributes.k; k.array.fill(0);
    for (const a of list) { if (a.taken) continue; N.set(a.nx, a.ny, a.nz); q.setFromUnitVectors(Y, N).multiply(q2.setFromEuler(new THREE.Euler(1.75, a.spin, 0.3))); m.compose(new V3(a.x, a.y, a.z).addScaledVector(N, 0.014), q, new V3(1.45, 1.45, 1.45)); this.acorns.setMatrixAt(n, m); p.setXYZ(n, a.x + a.nx * 0.05, a.y + a.ny * 0.05, a.z + a.nz * 0.05); k.setX(n, 1); n++; }
    this.acorns.count = n; this.acorns.instanceMatrix.needsUpdate = true; p.needsUpdate = k.needsUpdate = true;
  }
  showArc(pts, end, normal, good) {
    const on = !!pts; this.arc.visible = on; this.ring.visible = on && !!end; if (!on) return; const p = this.arcG.attributes.position; const n = Math.min(60, pts.length); for (let i = 0; i < n; i++) p.setXYZ(i, pts[i].x, pts[i].y, pts[i].z); p.needsUpdate = true; this.arcG.setDrawRange(0, n);
    const c = good ? 0xd9f27a : 0xffe2b0; this.arc.material.uniforms.uC.value.setHex(c); if (end) { this.ring.position.copy(end).addScaledVector(normal, 0.012); this.ring.quaternion.setFromUnitVectors(new V3(0, 0, 1), normal); this.ring.material.color.setHex(c); }
  }

  /** t: 0 = mid-afternoon, 1 = nightfall. dim: how much of the light the hawk takes. */
  setTime(t, dim = 0) {
    const el = lerp(0.62, 0.05, Math.pow(t, 0.9)), az = 0.62 - 0.25 * t; U.uSun.value.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)); const night = smooth(0.8, 1, t), gold = smooth(0.1, 0.75, t), k = 1 - 0.5 * dim, C = (o, a, b, c) => o.setRGB(...[0, 1, 2].map((i) => lerp(lerp(a[i], b[i], gold), c[i], night)));
    C(this.sun.color, [1, 0.88, 0.68], [1, 0.60, 0.27], [0.35, 0.42, 0.75]); this.sun.intensity = lerp(lerp(11.5, 10, gold), 0.9, night) * k; C(this.hemi.color, [0.72, 0.86, 0.80], [0.72, 0.70, 0.72], [0.18, 0.25, 0.48]); C(this.hemi.groundColor, [0.36, 0.28, 0.14], [0.36, 0.22, 0.12], [0.05, 0.06, 0.10]); this.hemi.intensity = lerp(1.45, 0.75, night) * (1 - 0.25 * dim);
    C(this.scene.fog.color, [0.155, 0.165, 0.085], [0.20, 0.125, 0.06], [0.012, 0.02, 0.05]); this.scene.fog.color.multiplyScalar(k); this.scene.fog.density = lerp(0.036, 0.05, Math.max(gold, night)); C(U.uSunFog.value, [0.95, 0.62, 0.25], [1.25, 0.50, 0.13], [0.02, 0.03, 0.08]); U.uSunFog.value.multiplyScalar(k); U.uSunCol.value.copy(this.sun.color);
    this.skyU.uHor.value.copy(this.scene.fog.color); C(this.skyU.uTop.value, [0.66, 0.68, 0.50], [0.66, 0.42, 0.28], [0.010, 0.018, 0.05]); this.skyU.uTop.value.multiplyScalar(k); this.skyU.uGlow.value.copy(U.uSunFog.value).multiplyScalar(1.1); this.skyU.uDisc.value = 1 - night;
    this.shaftU.uCol.value.copy(this.sun.color).multiplyScalar(lerp(0.10, 0.19, gold) * (1 - night) * k); this.dustU.uCol.value.copy(this.sun.color).multiplyScalar(1.1 * (1 - 0.9 * night) * k);
  }
  update(time, eye, force) {
    U.uTime.value = time; U.uEye.value.copy(eye); this.refill(eye); const D = this.sun.shadow; this.sun.shadow.autoUpdate = false; if (force || this.lastShadow.distanceTo(eye) > (this.low ? 0.7 : 0.35)) { const s = (this.shadowR * 2) / D.mapSize.x; this.lastShadow.copy(eye); this.sun.target.position.set(Math.round(eye.x / s) * s, eye.y, Math.round(eye.z / s) * s); this.sun.position.copy(this.sun.target.position).addScaledVector(U.uSun.value, 26); D.needsUpdate = true; }
  }
}
