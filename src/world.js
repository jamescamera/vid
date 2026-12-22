// The wood itself: where the oaks stand, how their limbs reach for each other, and one distance function over all of it.
// The squirrel walks on the zero surface of that function, so trunk, limb and ground join without special cases. No rendering here.

export function rng(seed) {
  let a = seed >>> 0;
  const f = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.range = (lo, hi) => lo + (hi - lo) * f();
  f.pick = (list) => list[Math.floor(f() * list.length)];
  return f;
}
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;

// Same formula in both languages: the ground mesh and the litter are placed on the GPU.
export function groundH(x, z) {
  return 0.07 * Math.sin(x * 0.9 + 0.8) * Math.cos(z * 0.7 - 0.4) + 0.03 * Math.sin(x * 2.1 - z * 1.7 + 1.1) + 0.32 * Math.sin(x * 0.13 + 1) * Math.cos(z * 0.11);
}
export const GROUND_GLSL = `
float groundH(vec2 p){ return .07*sin(p.x*.9+.8)*cos(p.y*.7-.4)+.03*sin(p.x*2.1-p.y*1.7+1.1)+.32*sin(p.x*.13+1.)*cos(p.y*.11); }
vec3 groundN(vec2 p){ float e=.03; return normalize(vec3(groundH(p-vec2(e,0.))-groundH(p+vec2(e,0.)),2.*e,groundH(p-vec2(0.,e))-groundH(p+vec2(0.,e)))); }`;

const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

export const CLIMB_TOP = 7.4;          // above this the wood is too thin to matter
export const EDGE = 20;                // how far from home the squirrel dares to go
const BLEND_LIMB = 0.1, BLEND_GROUND = 0.3;

/** A chain of round segments: pts is a flat array of x, y, z, r. */
class Chain {
  constructor(pts, step) {
    this.p = Float64Array.from(pts); this.n = this.p.length / 4; this.step = step; this.len = step * (this.n - 1);
    let c = [0, 0, 0]; for (let i = 0; i < this.n; i++) for (let k = 0; k < 3; k++) c[k] += this.p[i * 4 + k] / this.n;
    this.c = c; this.R = 0; for (let i = 0; i < this.n; i++) this.R = Math.max(this.R, Math.hypot(this.p[i * 4] - c[0], this.p[i * 4 + 1] - c[1], this.p[i * 4 + 2] - c[2]) + this.p[i * 4 + 3]);
    this.t = 0;
  }
  bound(x, y, z) { return Math.hypot(x - this.c[0], y - this.c[1], z - this.c[2]) - this.R; }
  /** Distance; leaves the position along the chain (0..n-1) in this.t. */
  dist(x, y, z) {
    const p = this.p; let best = 1e9, bt = 0;
    for (let i = 0, o = 0; i < this.n - 1; i++, o += 4) {
      const ax = p[o], ay = p[o + 1], az = p[o + 2], bx = p[o + 4] - ax, by = p[o + 5] - ay, bz = p[o + 6] - az, px = x - ax, py = y - ay, pz = z - az;
      const t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
      const d = Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (p[o + 3] + (p[o + 7] - p[o + 3]) * t);
      if (d < best) { best = d; bt = i + t; }
    }
    this.t = bt; return best;
  }
  at(t) {
    const i = clamp(Math.floor(t), 0, this.n - 2), f = clamp(t - i, 0, 1), p = this.p, o = i * 4;
    return [0, 1, 2, 3].map((k) => p[o + k] + (p[o + 4 + k] - p[o + k]) * f);
  }
  dir(t) {
    const i = clamp(Math.floor(t), 0, this.n - 2), p = this.p, o = i * 4, d = [p[o + 4] - p[o], p[o + 5] - p[o + 1], p[o + 6] - p[o + 2]], l = Math.hypot(...d);
    return d.map((v) => v / l);
  }
}

export class World {
  /** stems: { oakA: Float32Array rows of x, y, z, r, ... } from the asset pack. */
  constructor(stems, seed = 7) {
    this.g = rng(seed); this.trees = []; this.limbs = []; this.logs = []; this.ferns = []; this.hit = { kind: 'ground', limb: null, tree: null, t: 0 };
    this.plant(stems); this.branch(); this.undergrowth();
  }

  plant(stems) {
    const g = this.g, spots = [[0, 0], [5.6, 0.5]];
    let tries = 0;
    while (spots.length < 14 && tries++ < 9000) {
      const a = g.range(0, 6.283), r = 4.6 + 10.5 * Math.sqrt(g()), x = r * Math.cos(a), z = r * Math.sin(a), d = spots.map((s) => Math.hypot(s[0] - x, s[1] - z));
      if (Math.min(...d) > 4.7 && Math.min(...d) < 6.2) spots.push([x, z]);
    }
    spots.forEach(([x, z], id) => {
      const kind = id === 0 ? 'oakB' : g.pick(['oakA', 'oakB', 'oakC']), s = id === 0 ? 1.08 : kind === 'oakC' ? g.range(1.15, 1.3) : g.range(0.92, 1.1), rot = g.range(0, 6.283), y = groundH(x, z) - 0.05;
      const src = stems[kind], n = src.length / 4, c = Math.cos(rot), q = Math.sin(rot), step = 0.25, pts = [];
      for (let h = -0.3; h < 9.2; h += step) {
        let i = 0; while (i < n - 2 && src[(i + 1) * 4 + 1] * s < h) i++;
        const o = i * 4, f = clamp((h / s - src[o + 1]) / (src[o + 5] - src[o + 1]), 0, 1), px = lerp(src[o], src[o + 4], f) * s, pz = lerp(src[o + 2], src[o + 6], f) * s, r = lerp(src[o + 3], src[o + 7], f) * s;
        // same turn as THREE's rotation about +y
        pts.push(x + px * c + pz * q, y + h, z - px * q + pz * c, r + 0.03 * (1 - smooth(7.4, 9, h)) + 0.004);
      }
      this.trees.push({ id, x, z, y, kind, s, rot, trunk: new Chain(pts, step), limbs: [] });
    });
    this.trees.forEach((t) => { t.bx = t.trunk.c[0]; t.bz = t.trunk.c[2]; });
  }

  trunkAt(tree, y) { return tree.trunk.at((y - tree.trunk.p[1]) / tree.trunk.step); }

  /** A limb from the trunk to a tip. bend is a sideways bow in metres. */
  limb(tree, y0, tip, r0, bend, opts = {}) {
    const g = this.g, a = this.trunkAt(tree, y0), dx = tip[0] - a[0], dz = tip[2] - a[2], L = Math.hypot(dx, dz), n = Math.max(8, Math.round(L / 0.12)), ux = dx / L, uz = dz / L, w1 = g.range(0, 6.283), w2 = g.range(0, 6.283), knots = [g.range(0.25, 0.4), g.range(0.5, 0.65), g.range(0.72, 0.85)], pts = [];
    for (let i = 0; i <= n; i++) {
      const q = i / n, s = q * L, mid = Math.sin(Math.PI * q), side = bend * mid + 0.035 * mid * Math.sin(q * 9 + w1), arch = 0.10 * mid * L * 0.35 + 0.025 * mid * Math.sin(q * 11 + w2);
      let r = r0 * Math.pow(1 - q * 0.94, 0.72) + 0.012; for (const k of knots) r += 0.010 * Math.exp(-Math.pow((s - k * L) / 0.06, 2));
      pts.push(a[0] + ux * s - uz * side, lerp(y0, tip[1], q) + arch, a[2] + uz * s + ux * side, r);
    }
    const limb = new Chain(pts, L / n); limb.tree = tree; limb.id = this.limbs.length; limb.root = a[3]; Object.assign(limb, opts); tree.limbs.push(limb); this.limbs.push(limb); return limb;
  }

  freeHeight(tree, az, lo, hi) {
    let best = lo, score = -1;
    for (let k = 0; k < 14; k++) {
      const y = this.g.range(lo, hi); let s = 9;
      for (const l of tree.limbs) { const da = Math.abs(Math.atan2(Math.sin(l.az - az), Math.cos(l.az - az))); s = Math.min(s, Math.abs(l.y0 - y) * (da < 0.7 ? 1 : 1.6)); }
      if (tree.id === 0) { const da = Math.abs(Math.atan2(Math.sin(az), Math.cos(az))); if (da < 0.9) s = Math.min(s, Math.abs(y - HOLLOW.y) * 1.2); }
      if (s > score) { score = s; best = y; }
    }
    return best;
  }

  branch() {
    const g = this.g, T = this.trees, E = [];
    for (let i = 0; i < T.length; i++) for (let j = i + 1; j < T.length; j++) {
      const a = T[i], b = T[j], d = Math.hypot(a.x - b.x, a.z - b.z); if (d > 7.6) continue;
      const blocked = T.some((c) => { if (c === a || c === b) return false; const t = clamp(((c.x - a.x) * (b.x - a.x) + (c.z - a.z) * (b.z - a.z)) / (d * d), 0, 1); return Math.hypot(a.x + (b.x - a.x) * t - c.x, a.z + (b.z - a.z) * t - c.z) < 1.3; });
      if (!blocked) E.push([d, i, j]);
    }
    const home = (e) => (e[1] === 0 && e[2] === 1 ? 0 : 1); E.sort((p, q) => home(p) - home(q) || p[0] - q[0]);   // bridges[0] always leads out of the hollow
    const up = T.map((_, i) => i), root = (i) => (up[i] === i ? i : (up[i] = root(up[i]))); this.bridges = [];
    for (const [d, i, j] of E) {
      const tree = root(i) !== root(j), a = T[i], b = T[j]; if (!tree && !(i === 0 && j === 1) && (g() > 0.42 || a.limbs.length > 4 || b.limbs.length > 4)) continue;
      up[root(i)] = root(j);
      const az = Math.atan2(b.z - a.z, b.x - a.x), first = i === 0 && j === 1, gap = first ? 1.15 : g.range(1.0, 1.75), split = (d - gap) * (first ? 0.56 : g.range(0.44, 0.56)), ux = Math.cos(az), uz = Math.sin(az);
      const ya = first ? HOLLOW.y - 0.36 : this.freeHeight(a, az, 2.4, 5.7) + a.y, h = ya + g.range(0.05, 0.4), yb = h - g.range(0.05, 0.35);
      const A = this.limb(a, ya, [a.x + ux * split, first ? ya + 0.06 : h, a.z + uz * split], g.range(0.075, 0.095), first ? 0.1 : g.range(-0.3, 0.3)); A.az = az; A.y0 = ya;
      const lb = d - gap - split, B = this.limb(b, yb - g.range(0, 0.3), [b.x - ux * lb, first ? ya - 0.12 : yb, b.z - uz * lb], g.range(0.07, 0.09), first ? -0.1 : g.range(-0.3, 0.3)); B.az = az + Math.PI; B.y0 = yb;
      this.bridges.push([A, B]);
    }
    for (const t of T) {                                                    // limbs that lead nowhere: good places for acorns
      const n = Math.max(1, 3 - t.limbs.length);
      for (let k = 0; k < n; k++) {
        let az = 0, sc = -1; for (let q = 0; q < 12; q++) { const c = g.range(0, 6.283); const s = Math.min(3, ...t.limbs.map((l) => Math.abs(Math.atan2(Math.sin(l.az - c), Math.cos(l.az - c)))), t.id === 0 ? Math.abs(Math.atan2(Math.sin(c), Math.cos(c))) : 3); if (s > sc) { sc = s; az = c; } }
        const y0 = this.freeHeight(t, az, 1.7, 5.4) + t.y, L = g.range(1.7, 2.7), l = this.limb(t, y0, [t.x + Math.cos(az) * L, y0 + g.range(0.05, 0.5), t.z + Math.sin(az) * L], g.range(0.055, 0.075), g.range(-0.3, 0.3)); l.az = az; l.y0 = y0; l.dead = true;
      }
    }
  }

  undergrowth() {
    const g = this.g, clear = (x, z, m) => this.trees.every((t) => Math.hypot(t.x - x, t.z - z) > m);
    let k = 0; while (this.logs.length < 3 && k++ < 400) {
      const x = g.range(-11, 11), z = g.range(-11, 11), a = g.range(0, 3.14), L = g.range(1.4, 2.1), ux = Math.cos(a), uz = Math.sin(a); if (!clear(x, z, 1.5) || !clear(x + ux * L, z + uz * L, 0.9) || !clear(x - ux * L, z - uz * L, 0.9) || this.logs.some((l) => Math.hypot(l.c[0] - x, l.c[2] - z) < 6)) continue;
      const pts = []; for (let i = 0; i <= 16; i++) { const q = i / 8 - 1, px = x + ux * L * q - uz * 0.06 * Math.sin(q * 3), pz = z + uz * L * q + ux * 0.06 * Math.sin(q * 3); pts.push(px, lerp(groundH(px, pz), groundH(x, z), 0.5) + 0.09, pz, 0.15 - 0.025 * q); }
      const log = new Chain(pts, L / 8); this.logs.push(log);
    }
    k = 0; while (this.ferns.length < 17 && k++ < 3000) {
      const a = g.range(0, 6.283), r = 1.4 + 14 * Math.sqrt(g()), x = r * Math.cos(a), z = r * Math.sin(a);
      if (!clear(x, z, 0.75) || this.ferns.some((f) => Math.hypot(f.x - x, f.z - z) < 2.7) || this.logs.some((l) => l.dist(x, groundH(x, z) + 0.1, z) < 0.45)) continue;
      this.ferns.push({ x, z, r: g.range(0.42, 0.6) });
    }
  }

  /** Signed distance to everything solid. With info, this.hit tells what is nearest. */
  dist(x, y, z, info = false) {
    let d = (y - groundH(x, z)) * 0.97, kind = 'ground', limb = null, tree = null, t = 0;
    for (const L of this.logs) if (L.bound(x, y, z) < d + 0.3) { const q = L.dist(x, y, z); if (q < d && info) kind = 'log'; d = smin(d, q, 0.08); }
    for (const T of this.trees) {
      const hx = x - T.x, hz = z - T.z; if (hx * hx + hz * hz > 30) continue;
      let td = T.trunk.bound(x, y, z) < 9 ? T.trunk.dist(x, y, z) : 1e9, tk = 'trunk', tl = null, tt = T.trunk.t;
      for (const l of T.limbs) { if (l.bound(x, y, z) > Math.min(td, d) + 0.2) continue; const q = l.dist(x, y, z); if (q < td) { tk = 'limb'; tl = l; tt = l.t; } td = smin(td, q, BLEND_LIMB); }
      if (td < d) { kind = tk; limb = tl; tree = T; t = tt; }
      d = smin(d, td, BLEND_GROUND);
    }
    if (info) { const h = this.hit; h.kind = kind; h.limb = limb; h.tree = tree; h.t = t; }
    return d;
  }
  /** One tree with its limbs and the ground: what the bark meshes are shrunk onto. */
  treeDist(T, x, y, z, ground = true) {
    let d = T.trunk.dist(x, y, z);
    for (const l of T.limbs) if (l.bound(x, y, z) < d + 0.2) d = smin(d, l.dist(x, y, z), BLEND_LIMB);
    return ground ? smin(d, (y - groundH(x, z)) * 0.97, BLEND_GROUND) : d;
  }
  /** Unit gradient into out. e sets how much detail is smoothed away. */
  normal(x, y, z, out, e = 0.02) {
    const a = this.dist(x + e, y - e, z - e), b = this.dist(x - e, y - e, z + e), c = this.dist(x - e, y + e, z - e), d = this.dist(x + e, y + e, z + e), nx = a - b - c + d, ny = -a - b + c + d, nz = -a + b - c + d, l = Math.hypot(nx, ny, nz) || 1;
    out.x = nx / l; out.y = ny / l; out.z = nz / l; return out;
  }
  inFern(p) { if (p.y - groundH(p.x, p.z) > 0.28) return false; return this.ferns.some((f) => Math.hypot(f.x - p.x, f.z - p.z) < f.r); }
}

// The hollow in the home oak, facing +x along the first bridge.
export const HOLLOW = { y: 3.1, w: 0.088, h: 0.11 };
export function hollowMouth(world) { const t = world.trunkAt(world.trees[0], HOLLOW.y); return { x: t[0] + t[3], y: HOLLOW.y, z: t[2], axis: t }; }

/** Where today's acorns lie. */
export function scatterAcorns(world, seed, n) {
  const g = rng(seed * 7919 + 13), out = [], nrm = { x: 0, y: 1, z: 0 }, far = (x, y, z, m) => out.every((a) => Math.hypot(a.x - x, a.y - y, a.z - z) > m), limbs = world.limbs.filter((l) => l.len > 1.2);
  let k = 0;
  while (out.length < n && k++ < 4000) {
    let x, y, z, on;
    if (out.length % 9 < 5) {
      const l = g.pick(limbs), t = l.n * g.range(0.5, 0.9), p = l.at(t); if (l === world.bridges[0][0] || out.some((a) => a.limb === l)) continue;
      x = p[0]; z = p[2]; y = p[1] + p[3]; on = l;
    } else {
      const a = g.range(0, 6.283), r = 2.2 + 12 * Math.sqrt(g()); x = r * Math.cos(a); z = r * Math.sin(a); y = groundH(x, z); if (world.trees.some((t) => Math.hypot(t.x - x, t.z - z) < 0.8)) continue; on = null;
    }
    for (let i = 0; i < 4; i++) { const d = world.dist(x, y, z); world.normal(x, y, z, nrm); x -= nrm.x * d; y -= nrm.y * d; z -= nrm.z * d; }
    if (!far(x, y, z, 2.0) || Math.hypot(x, z) < 1.6 || nrm.y < 0.6) continue;
    out.push({ x, y, z, limb: on, nx: nrm.x, ny: nrm.y, nz: nrm.z, spin: g.range(0, 6.283), taken: false });
  }
  return out;
}
