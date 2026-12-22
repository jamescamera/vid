// The hawk. You rarely see it: you see its shadow, and you hear the wood go quiet.
import * as THREE from '../vendor/three.module.min.js';
import { U, dress } from './materials.js';
import { clamp, lerp, smooth } from './world.js';
const V3 = THREE.Vector3;

function wing(side) {
  const p = [], c = [], ix = [], n = 14, m = 4, put = (x, y, z, k) => { p.push(x, y, z * side); c.push(...(k ? [0.62, 0.5, 0.36] : [0.24, 0.15, 0.09])); };
  for (let i = 0; i <= n; i++) { const s = i / n, lead = 0.10 + 0.07 * Math.sin(s * 2.2) - 0.13 * s * s, ch = lerp(0.27, 0.17, s); for (let j = 0; j <= m; j++) { const t = j / m; put(lead - ch * t, 0.03 * Math.sin(Math.PI * t) * (1 - s), 0.04 + s * 0.40, (i + j) % 2); } }
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j, b = a + m + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); }
  for (let f = 0; f < 6; f++) { const o = p.length / 3, a = lerp(1.15, -0.05, f / 5), L = lerp(0.20, 0.17, f / 5), x = lerp(0.05, -0.10, f / 5), z = 0.42 - 0.012 * f, dx = Math.cos(a) * 0.55, dz = Math.sin(a) * 0.6 + 0.55; put(x + 0.018, 0, z, 0); put(x - 0.018, 0, z, 1); put(x + dx * L * 0.35 - 0.02, 0.02, z + dz * L, 0); ix.push(o, o + 1, o + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
}
export class Hawk {
  constructor(scene) {
    const mat = dress(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { key: 'hawk' }), G = (this.g = new THREE.Group()), body = new THREE.SphereGeometry(1, 14, 10), paint = (g, a) => { g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => a).flat(), 3)); return g; };
    const b = new THREE.Mesh(paint(body, [0.5, 0.38, 0.26]), mat); b.scale.set(0.21, 0.065, 0.07); const h = new THREE.Mesh(paint(body.clone(), [0.28, 0.18, 0.11]), mat); h.scale.set(0.055, 0.045, 0.045); h.position.set(0.21, 0.01, 0); const beak = new THREE.Mesh(paint(new THREE.ConeGeometry(0.016, 0.05, 6), [0.75, 0.6, 0.15]), mat); beak.position.set(0.27, 0, 0); beak.rotation.z = -1.9;
    const tail = new THREE.BufferGeometry(); tail.setAttribute('position', new THREE.Float32BufferAttribute([-0.16, 0, 0.03, -0.16, 0, -0.03, -0.42, 0, 0.09, -0.44, 0, 0, -0.42, 0, -0.09], 3)); tail.setIndex([0, 2, 3, 0, 3, 1, 1, 3, 4]); tail.computeVertexNormals(); paint(tail, [0.42, 0.24, 0.12]); this.w = [1, -1].map((s) => new THREE.Mesh(wing(s), mat)); G.add(b, h, beak, new THREE.Mesh(tail, mat), ...this.w); G.scale.setScalar(1.5);
    G.traverse((o) => { o.castShadow = true; o.frustumCulled = false; }); G.visible = false; scene.add(G); this.prev = new V3(); this.dir = new V3(1, 0, 0); this.reset(30);
  }
  reset(wait) { this.state = 'away'; this.t = wait; this.seen = 0; this.g.visible = false; this.dim = 0; }
  /** c: { eye, speed, air, dodging, hidden, day, busy }. Returns an event name when something happens. */
  step(dt, c) {
    this.t -= dt; const want = this.state === 'hunt' || this.state === 'dive' ? 1 : this.state === 'cue' ? 0.5 : 0; this.dim += (want - this.dim) * (1 - Math.exp(-dt * 2.2)); let ev = null;
    if (this.state === 'away') { if (this.t <= 0) { if (c.busy) { this.t = 2; } else { this.state = 'cue'; this.t = 2.0; ev = 'cue'; } } }
    else if (this.state === 'cue') { if (this.t <= 0) { this.state = 'hunt'; this.t = this.T = Math.min(12, 7.5 + c.day * 0.5); this.a = Math.random() * 6.28; this.seen = 0; ev = 'hunt'; } }
    else if (this.state === 'hunt') {
      this.a += dt * 0.95; const s = U.uSun.value, h = Math.min(11 / Math.max(s.y, 0.2), 19), u = 1 - this.t / this.T, far = 14 * (Math.pow(clamp(0.18 - u, 0, 1) / 0.18, 1) + clamp(u - 0.86, 0, 1) / 0.14); this.move(new V3().copy(c.eye).addScaledVector(s, h).add(new V3(Math.cos(this.a) * 2.3 + far, 0, Math.sin(this.a * 1.31) * 2.3)), dt, 0.10);
      const still = c.speed < 0.12 && !c.air; this.seen = clamp(this.seen + dt * (c.hidden ? -0.9 : still ? -0.32 : (0.20 + 0.03 * Math.min(c.day, 6)) * (0.35 + c.speed / 2.4) * (c.air ? 1.1 : 1)), 0, 1);
      if (this.seen >= 1) { this.state = 'dive'; this.t = this.T = 1.55; this.from = this.g.position.clone(); ev = 'dive'; } else if (this.t <= 0) { this.leave(c); ev = 'gone'; }
    } else if (this.state === 'dive') {
      const u = 1 - this.t / this.T; this.move(new V3().lerpVectors(this.from, c.eye, Math.pow(u, 2.2) * 0.96), dt, 0); if (this.t <= 0) { ev = c.hidden || c.dodging ? 'miss' : 'hit'; this.leave(c); }
    }
    this.g.visible = this.state === 'hunt' || this.state === 'dive'; return ev;
  }
  leave(c) { this.state = 'away'; this.seen = 0; this.t = Math.max(13, 30 - 2.5 * c.day) + Math.random() * 14; }
  move(p, dt, flap) { this.prev.copy(this.g.position); this.g.position.copy(p); const v = p.clone().sub(this.prev); if (v.lengthSq() > 1e-7) this.dir.lerp(v.normalize(), this.state === 'dive' ? 0.3 : 0.06).normalize(); this.g.quaternion.setFromUnitVectors(new V3(1, 0, 0), this.dir); const b = this.state === 'dive' ? -0.75 : 0.12 + 0.16 * Math.sin(U.uTime.value * 2.2) * (flap ? 1 : 0); this.w[0].rotation.x = -b; this.w[1].rotation.x = b; this.w.forEach((w, i) => (w.scale.z = this.state === 'dive' ? 0.72 : 1)); }
}
