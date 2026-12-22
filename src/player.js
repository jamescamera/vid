// How a squirrel moves. It clings to whatever surface it is on; `up` is that surface's normal, `head` the way it faces along it.
import { Vector3, Quaternion } from '../vendor/three.module.min.js';
import { clamp, smooth, lerp, groundH, CLIMB_TOP, EDGE } from './world.js';

export const EYE = 0.078, GRAVITY = 7.6;
const Y = new Vector3(0, 1, 0), v1 = new Vector3(), v2 = new Vector3(), v3 = new Vector3(), n1 = new Vector3(), q1 = new Quaternion();

export class Player {
  constructor(world) {
    this.w = world; this.pos = new Vector3(); this.vel = new Vector3(); this.up = new Vector3(0, 1, 0); this.n = new Vector3(0, 1, 0); this.head = new Vector3(1, 0, 0);
    this.pitch = 0; this.air = false; this.airTime = 0; this.speed = 0; this.charge = 0; this.charging = false; this.load = 0; this.on = 'ground'; this.limb = null; this.limbT = 0; this.stride = 0; this.dip = 0; this.dipV = 0; this.stun = 0; this.events = []; this.look = new Vector3();
  }
  place(p, head) {
    this.pos.copy(p); this.air = false; this.vel.set(0, 0, 0); this.speed = 0; this.pitch = 0; this.charge = 0; this.charging = false; this.stun = 0;
    this.stick(6); this.up.copy(this.n); this.head.copy(head); this.level(); this.where();
  }
  level() { this.head.addScaledVector(this.up, -this.head.dot(this.up)); if (this.head.lengthSq() < 1e-6) this.head.set(this.up.y, -this.up.x, 0).addScaledVector(this.up, 0); this.head.normalize(); }
  stick(k = 3) { const p = this.pos; for (let i = 0; i < k; i++) { const d = this.w.dist(p.x, p.y, p.z); this.w.normal(p.x, p.y, p.z, this.n); p.addScaledVector(this.n, -d); } }
  where() { const p = this.pos; this.w.dist(p.x, p.y, p.z, true); const h = this.w.hit; this.on = h.kind; this.limb = h.limb; this.limbT = h.t; }

  turn(yaw, pitch) { this.head.applyQuaternion(q1.setFromAxisAngle(this.up, -yaw)); this.pitch = clamp(this.pitch + pitch, -1.25, 1.45); this.level(); }
  lookDir(out = this.look) { return out.copy(this.head).multiplyScalar(Math.cos(this.pitch)).addScaledVector(this.up, Math.sin(this.pitch)); }
  setLook(L) { const s = clamp(L.dot(this.up), -0.95, 0.99); this.head.copy(L).addScaledVector(this.up, -L.dot(this.up)); this.level(); this.pitch = Math.asin(s); }
  eye(out) { return out.copy(this.pos).addScaledVector(this.up, EYE - this.dip - 0.024 * smooth(0, 1, this.charge)); }
  get burden() { return 1 - 0.05 * this.load; }
  get spring() { return 1 - 0.072 * this.load; }          // three acorns still clear every gap in the wood; five do not

  launch(out) {
    const c = this.charge, L = this.lookDir(v3), v = lerp(2.5, 4.35, c) * this.spring;
    out.copy(L).multiplyScalar(v); out.y += 1.95 * this.spring; if (this.n.y < 0.5) out.addScaledVector(this.n, 0.9); return out;
  }
  /** One step of flight, shared by the leap itself and the dotted arc that promises it. Returns true on touching something. */
  fly(p, vel, dt, t) {
    vel.y -= GRAVITY * dt; p.addScaledVector(vel, dt); const d = this.w.dist(p.x, p.y, p.z, true);
    if (t > 0.16 && d < 0.42 && d > 0.004 && this.w.hit.kind === 'limb') { this.w.normal(p.x, p.y, p.z, n1); const k = 1 - d / 0.42, into = -vel.dot(n1); vel.addScaledVector(n1, -(13 * k + 8) * dt * (into > -1.2 ? 1 : 0.3)); if (n1.y > -0.2) vel.y += GRAVITY * 0.4 * k * dt; }   // it knows how to reach for a branch
    return d < 0.012 && t > 0.07;
  }
  /** Predicted path from here: fills pts, returns where it ends. */
  arc(pts) {
    const p = v1.copy(this.pos).addScaledVector(this.n, 0.02), vel = this.launch(v2), dt = 1 / 60; let t = 0, n = 0; pts.length = 0;
    while (n++ < 170) { t += dt; const hit = this.fly(p, vel, dt, t); if (n % 3 === 0 || hit) pts.push(p.clone()); if (hit) return { on: this.w.hit.kind, p: p.clone(), t }; }
    return null;
  }

  jump() {
    this.launch(this.vel); this.lookDir(this.look); this.pos.addScaledVector(this.n, 0.02); this.air = true; this.airTime = 0; this.leapFrom = this.pos.clone(); this.leapOn = this.on; this.power = this.charge; this.charge = 0; this.charging = false; this.events.push({ type: 'leap', on: this.on, power: this.power });
  }
  land() {
    const v = this.vel.length(), L = this.lookDir(v3).clone(); this.air = false; this.stick(5); this.where(); const wall = 1 - Math.abs(this.n.y);
    const want = L.clone().addScaledVector(this.n, -L.dot(this.n)); if (wall > 0.4) want.addScaledVector(v2.copy(Y).addScaledVector(this.n, -this.n.y), 0.9 * wall);
    if (want.lengthSq() < 1e-4) want.copy(Y); this.landHead = want.normalize(); this.speed = Math.min(v * 0.55, 2.6); this.dipV = Math.min(v * 0.16, 0.75);
    this.events.push({ type: 'land', on: this.on, v, air: this.airTime, dist: this.pos.distanceTo(this.leapFrom || this.pos), from: this.leapOn });
  }

  /** input: x (right), y (forward) in -1..1, leap held, sprint. */
  step(dt, input) {
    const p = this.pos; this.dipV += (-this.dip * 260 - this.dipV * 19) * dt; this.dip = clamp(this.dip + this.dipV * dt, -0.012, 0.045); this.stun = Math.max(0, this.stun - dt);
    if (this.air) {
      this.airTime += dt; const L = this.lookDir(v3).clone(), hit = this.fly(p, this.vel, dt, this.airTime);
      this.up.lerp(Y, 1 - Math.exp(-dt * 5)).normalize(); this.setLook(L); if (hit) this.land(); if (p.y < groundH(p.x, p.z) - 0.05) { p.y = groundH(p.x, p.z); this.land(); } return;
    }
    if (input.leap && !this.stun) { this.charging = true; this.charge = Math.min(1, this.charge + dt * 1.9); } else if (this.charging) { this.jump(); return; }
    let ix = this.stun ? 0 : input.x, iy = this.stun ? 0 : input.y; const m = Math.hypot(ix, iy); if (m > 1) { ix /= m; iy /= m; }
    const right = v1.crossVectors(this.head, this.up).normalize(), move = v2.copy(this.head).multiplyScalar(iy).addScaledVector(right, ix); move.addScaledVector(this.n, -move.dot(this.n)); const want = Math.min(1, m); if (move.lengthSq() > 1e-8) move.normalize();
    let top = (input.sprint ? 3.9 : 2.7) * this.burden * (iy < -0.2 ? 0.6 : 1) * (this.charging ? 0.25 : 1); if (this.on === 'trunk') top *= 0.86;
    this.speed += (top * want - this.speed) * (1 - Math.exp(-dt * (want ? 9 : 14))); if (this.speed < 0.004) this.speed = 0;
    if (want) (this.dirv ||= new Vector3()).copy(move); const dir = this.dirv && this.speed ? this.dirv.addScaledVector(this.n, -this.dirv.dot(this.n)).normalize() : move, d = this.speed * dt;
    if (d > 0) {
      const l = this.on === 'limb' ? this.limb : null; let along = 1;
      if (l && l.at(this.limbT)[3] < 0.13) {                                                  // on a limb: keep to the top, do not run off the end
        const t = l.dir(this.limbT), a = dir.x * t[0] + dir.y * t[1] + dir.z * t[2]; v3.set(t[0], t[1], t[2]).multiplyScalar(a); dir.sub(v3).multiplyScalar(0.42).add(v3); along = a;
const left = (l.n - 1 - this.limbT) * l.step; if (left < 0.16 && a > 0) { const k = smooth(0.06, 0.16, left); dir.sub(v3.multiplyScalar(1 - k)); this.speed *= k < 0.05 ? 0.5 : 0.92; }
      }
      p.addScaledVector(dir, d);
      if (l) { const rise = v3.copy(Y).addScaledVector(this.n, -this.n.y), k = clamp(1 - this.n.y, 0, 1.6); p.addScaledVector(rise, k * dt * (0.5 + 1.1 * this.speed)); }
      if (p.y > CLIMB_TOP) p.y = CLIMB_TOP; const e = Math.hypot(p.x, p.z); if (e > EDGE) { p.x *= EDGE / e; p.z *= EDGE / e; this.events.push({ type: 'edge' }); }
      this.stride += d;
    } else if (this.on === 'limb' && this.n.y < 0.8) p.addScaledVector(v3.copy(Y).addScaledVector(this.n, -this.n.y), dt * 0.6);
    const before = this.up.clone(); this.stick(3); this.where();
    this.up.lerp(this.n, 1 - Math.exp(-dt * (4 + this.speed * 3.4))).normalize(); this.head.applyQuaternion(q1.setFromUnitVectors(before, this.up)); this.level();
    if (this.landHead) { this.landHead.addScaledVector(this.up, -this.landHead.dot(this.up)).normalize(); const k = 1 - Math.exp(-dt * 7); this.head.lerp(this.landHead, k); this.level(); this.pitch *= 1 - k; if (this.head.dot(this.landHead) > 0.985 || m > 0) { if (this.head.dot(this.landHead) > 0.9) this.landHead = null; } }
  }
}
