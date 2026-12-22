// The squirrel's own forepaws, drawn over the world: Squirrel View's furred limb on its 18 bones, moved between baked poses.
import * as THREE from '../vendor/three.module.min.js';
import { U } from './materials.js';
import { clamp, smooth } from './world.js';

const M4 = THREE.Matrix4, Q = THREE.Quaternion, V3 = THREE.Vector3;
const HEAD = `uniform mat4 bones[18]; uniform float side; uniform vec3 uKey, uFill, uL; vec4 pose(vec3 p, vec3 b, vec3 w){ mat4 m = bones[int(b.x)] * w.x + bones[int(b.y)] * w.y + bones[int(b.z)] * w.z; vec4 q = m * vec4(p, 1.); q.y *= side; return viewMatrix * vec4(-q.y, q.z, -q.x, 1.); }`;
const TAIL = `gl_FragColor = vec4(c, 1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n`;

export class Paws {
  constructor(pack, low) {
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(58, 1, 0.005, 1); this.light = { uKey: { value: new THREE.Color() }, uFill: { value: new THREE.Color() }, uL: { value: new V3() } };
    const P = pack.data('poses'), S = pack.shape('poses'); this.poses = {};
    pack.names.forEach((n, k) => { this.poses[n] = Array.from({ length: 18 }, (_, b) => { const o = (k * 18 + b) * 12, m = new M4().set(...P.slice(o, o + 12), 0, 0, 0, 1), p = new V3(), q = new Q(), s = new V3(); m.decompose(p, q, s); return { p, q }; }); });
    const at = (g, n, a, k) => g.setAttribute(n, new THREE.BufferAttribute(Float32Array.from(a), k)), skin = new THREE.BufferGeometry(); at(skin, 'position', pack.data('pawV'), 3); at(skin, 'b', pack.data('pawB'), 3); at(skin, 'w', pack.data('pawW'), 3); skin.setIndex(new THREE.BufferAttribute(pack.data('pawF'), 1)); skin.computeVertexNormals();
    const cb = pack.data('clawB'), claw = new THREE.BufferGeometry(); at(claw, 'position', pack.data('clawV'), 3); at(claw, 'b', Array.from(cb).flatMap((b) => [b, b, b]), 3); at(claw, 'w', Array.from(cb).flatMap(() => [1, 0, 0]), 3); claw.setIndex(new THREE.BufferAttribute(pack.data('clawF'), 1)); claw.computeVertexNormals();
    // fur: each hair a camera-facing ribbon of three segments
    const fp = pack.data('furP'), fb = pack.data('furB'), fw = pack.data('furW'), fh = pack.data('furH'), n = fb.length / 3, use = low ? Math.floor(n * 0.55) : n, a = { position: [], nx: [], b: [], w: [], h: [], e: [] }, ix = [];
    for (let i = 0; i < use; i++) for (let j = 0; j < 4; j++) for (const s of [-1, 1]) {
      const o = (i * 4 + j) * 3, q = (i * 4 + Math.min(3, j + 1)) * 3, r = (i * 4 + Math.max(0, j === 3 ? 2 : j)) * 3; a.position.push(fp[o], fp[o + 1], fp[o + 2]); a.nx.push(fp[q] - fp[r], fp[q + 1] - fp[r + 1], fp[q + 2] - fp[r + 2]);
      a.b.push(fb[i * 3], fb[i * 3 + 1], fb[i * 3 + 2]); a.w.push(fw[i * 3], fw[i * 3 + 1], fw[i * 3 + 2]); a.h.push(fh[i * 3], fh[i * 3 + 1], fh[i * 3 + 2]); a.e.push(s * [1, 0.95, 0.65, 0.12][j], j / 3); if (j < 3 && s < 0) { const k = i * 8 + j * 2; ix.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const fur = new THREE.BufferGeometry(); for (const k in a) at(fur, k, a[k], k === 'e' ? 2 : 3); fur.setIndex(ix);
    const shade = `float d = max(dot(n, uL), 0.), rim = pow(1. - abs(n.z), 2.); vec3 lit = uKey * (d + .10 + rim * .25) + uFill * (.75 + .5 * n.y);`;
    const mat = (vs, fs) => (side) => new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { bones: { value: Array.from({ length: 18 }, () => new M4()) }, side: { value: side }, ...this.light }, vertexShader: HEAD + vs, fragmentShader: `uniform vec3 uKey, uFill, uL;` + fs });
    const skinM = mat(`attribute vec3 b, w; varying vec3 n; varying vec3 r; void main(){ r = position; vec4 p = pose(position, b, w); n = normalize(pose(position + normal * .001, b, w).xyz - p.xyz); gl_Position = projectionMatrix * p; }`, `varying vec3 n; varying vec3 r; void main(){ vec3 N = normalize(n); { vec3 n = N; ${shade} vec3 c = mix(vec3(.075, .045, .036), vec3(.15, .088, .07), smoothstep(0., -.002, r.z)) * lit; ${TAIL} } }`);
    const clawM = mat(`attribute vec3 b, w; varying vec3 n; void main(){ vec4 p = pose(position, b, w); n = normalize(pose(position + normal * .001, b, w).xyz - p.xyz); gl_Position = projectionMatrix * p; }`, `varying vec3 n; void main(){ vec3 N = normalize(n); { vec3 n = N; ${shade} vec3 c = vec3(.055, .034, .024) * lit + uKey * .10 * pow(max(dot(N, normalize(uL + vec3(0., 0., 1.))), 0.), 24.); ${TAIL} } }`);
    const furM = mat(`attribute vec3 b, w, nx, h; attribute vec2 e; varying vec3 c0; varying vec3 T; varying float k;
      void main(){ vec4 p = pose(position, b, w), q = pose(position + nx, b, w); vec3 t = normalize(q.xyz - p.xyz); vec3 sd = normalize(cross(t, p.xyz)); float wd = (h.x > .010 ? .00007 : h.x > -.004 ? .00011 : .00016) ${low ? '* 1.5' : ''}; p.xyz += sd * e.x * wd; k = e.y; T = t;
        float u = min(h.z, 1.); vec3 arm = mix(vec3(.10, .033, .012), vec3(.42, .165, .050), u), hand = mix(vec3(.07, .027, .013), vec3(.27, .110, .042), u), fin = mix(vec3(.05, .024, .015), vec3(.19, .085, .042), u); c0 = mix(mix(arm, hand, smoothstep(-.020, .002, h.x)), fin, smoothstep(.010, .016, h.x));
        c0 = mix(c0, mix(vec3(.42, .31, .20), vec3(.72, .58, .42), u), smoothstep(-.22, -.70, h.y) * smoothstep(.0, -.006, h.x)); if (h.z > 1.2) c0 = mix(c0, vec3(.03, .02, .014), smoothstep(.15, .5, k)); gl_Position = projectionMatrix * p; }`,
      `varying vec3 c0; varying vec3 T; varying float k; void main(){ vec3 t = normalize(T); float tl = dot(t, uL), sn = sqrt(max(0., 1. - tl * tl)), tv = t.z, sv = sqrt(max(0., 1. - tv * tv)); float sp = pow(max(0., sn * sv - tl * tv), 14.); vec3 c = c0 * (.32 + .9 * k) * (uKey * (.30 + .75 * sn) + uFill) + uKey * sp * .10 * k; ${TAIL} }`);
    this.sides = [1, -1].map((s) => { const g = new THREE.Group(), ms = [skinM(s), clawM(s), furM(s)]; [skin, claw, fur].forEach((geo, i) => { const m = new THREE.Mesh(geo, ms[i]); m.frustumCulled = false; g.add(m); }); this.scene.add(g); return { s, ms, now: this.poses.rest0.map((b) => ({ p: b.p.clone(), q: b.q.clone() })), lift: 0 }; });
    this.nut = null; this.holdT = 0; this.landT = 0; this.one = new V3(1, 1, 1); this.root = new THREE.Group();
  }
  setAcorn(geo) { const c = geo.clone(); this.nut = new THREE.Mesh(c, new THREE.ShaderMaterial({ uniforms: this.light, vertexColors: true, vertexShader: 'varying vec3 n, c0; void main(){ n = normalMatrix * normal; c0 = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: `uniform vec3 uKey, uFill, uL; varying vec3 n, c0; void main(){ vec3 N = normalize(n); vec3 c = c0 * (uKey * (max(dot(N, uL), 0.) + .1) + uFill) + uKey * .25 * pow(max(dot(N, normalize(uL + vec3(0., 0., 1.))), 0.), 40.); ${TAIL} }` })); this.nut.visible = false; this.scene.add(this.nut); }

  update(dt, p, cam, aspect, lit, sway) {
    this.cam.aspect = aspect; this.cam.fov = aspect < 1 ? 74 : 56; this.cam.updateProjectionMatrix(); this.holdT = Math.max(0, this.holdT - dt); this.landT = Math.max(0, this.landT - dt);
    const inv = cam.quaternion.clone().invert(); this.light.uL.value.copy(U.uSun.value).applyQuaternion(inv).applyQuaternion(this.cam.quaternion.clone().invert()).normalize(); this.light.uKey.value.copy(U.uSunCol.value).multiplyScalar(1.15 * lit); this.light.uFill.value.copy(this.fill);
    const ph = p.stride / 0.40, run = this.poses, frame = (u) => { const x = (((u % 1) + 1) % 1) * 8, i = Math.floor(x); return [run[`run${i}`], run[`run${(i + 1) % 8}`], x - i]; }, q = new Q(), v = new V3(), m = new M4();
    for (const S of this.sides) {
      let a, b, f = 0, k = 26; const slow = p.speed < 0.08; if (this.holdT > 0) { a = b = run.hold0; k = 14; } else if (p.air) { a = b = p.vel.y > 0.4 && p.airTime < 0.1 ? run.crouch0 : run.fly0; k = 12; } else if (this.landT > 0) { a = b = run.land0; k = 30; } else if (p.charging) { a = b = run.crouch0; k = 12; } else if (slow) { a = b = run.rest0; k = 10; } else [a, b, f] = frame(ph + (S.s > 0 ? 0 : 0.17)), (k = 40);
      const e = 1 - Math.exp(-dt * k), B = S.ms[0].uniforms.bones.value; for (let i = 0; i < 18; i++) { v.lerpVectors(a[i].p, b[i].p, f); q.slerpQuaternions(a[i].q, b[i].q, f); S.now[i].p.lerp(v, e); S.now[i].q.slerp(q, e); m.compose(S.now[i].p, S.now[i].q, this.one); B[i].copy(m); } for (const n of [1, 2]) S.ms[n].uniforms.bones.value = B;
    }
    this.cam.position.set(sway.x, sway.y, 0.010); this.cam.rotation.set(-0.22 + sway.r, 0, 0);
    if (this.nut) { const h = this.holdT; this.nut.visible = h > 0.02; const t = smooth(0.95, 0.70, h), away = smooth(0.32, 0.05, h); this.nut.position.set(0, -0.027 - 0.03 * (1 - t) + 0.014 * away, -0.076 + 0.055 * away); this.nut.rotation.set(0.5 + h * 1.5, h * 5, 1.2); this.nut.scale.setScalar(0.85); }
  }
  render(r) { r.clearDepth(); r.render(this.scene, this.cam); }
}
