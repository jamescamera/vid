// One More Acorn: the day, the rules, and everything that listens to the player.
import * as THREE from '../vendor/three.module.min.js';
import { World, hollowMouth, scatterAcorns, HOLLOW, clamp, lerp, smooth, groundH } from './world.js';
import { Player, EYE } from './player.js';
import { unpack, stems } from './assets.js';
import { Scene } from './scene.js';
import { Paws } from './paws.js';
import { Hawk } from './hawk.js';
import { Sound } from './sound.js';

const $ = (id) => document.getElementById(id), V3 = THREE.Vector3, BASE = 'assets/', CHEEKS = 5, store = { get(k, d) { try { return JSON.parse(localStorage.getItem('one-more-acorn.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('one-more-acorn.' + k, JSON.stringify(v)); } catch { /* private window */ } } };
const touch = matchMedia('(pointer: coarse)').matches, calm = matchMedia('(prefers-reduced-motion: reduce)').matches; document.body.classList.toggle('touch', touch);
const quality = store.get('detail', touch ? 'low' : 'high');

const G = (window.game = { phase: 'load', paused: false, day: store.get('day', 1), winter: store.get('winter', 0), stored: 0, load: 0, time: 0, clock: 0, scratched: false, input: { x: 0, y: 0, leap: false, sprint: false }, slow: 1, lid: 1, lidTo: 1, told: {} });
const need = (d = G.day) => Math.min(3 + 2 * d, 15), dayLength = () => Math.min(170 + 14 * G.day, 260);
const setPhase = (p) => { G.phase = p; document.body.dataset.phase = p; };
const sound = (G.sound = new Sound());

// ------------------------------------------------------------- loading
const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.autoClear = false;
const camera = new THREE.PerspectiveCamera(74, 1, 0.012, 130); let px = Math.min(devicePixelRatio, quality === 'low' ? 1.25 : 1.75);
const progress = (v) => $('go').style.setProperty('--p', Math.round(v * 100) + '%');
function resize() { const w = innerWidth, h = innerHeight; renderer.setPixelRatio(px); renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = clamp(w < h ? 88 : 74, 40, 100); camera.updateProjectionMatrix(); if (G.scene) G.scene.dustU.uPx.value = h * px; }

async function boot() {
  const tl = new THREE.TextureLoader(), tex = {}, load = async (k, f, o = {}) => { const t = await tl.loadAsync(BASE + f); t.wrapS = t.wrapT = o.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; if (!o.data) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = quality === 'low' ? 2 : 8; tex[k] = t; };
  const [meta, bin] = await Promise.all([fetch(BASE + 'assets.json').then((r) => { if (!r.ok) throw new Error('assets are missing: run tools/bake.sh first'); return r.json(); }), fetch(BASE + 'assets.bin').then((r) => r.arrayBuffer()), load('bark', 'bark_col.webp'), load('barkN', 'bark_nrm.webp', { data: 1 }), load('micro', 'bark_micro.webp', { data: 1 }), load('barkH', 'bark_h.png', { data: 1 }), load('humus', 'humus_col.webp'), load('humusN', 'humus_nrm.webp', { data: 1 }), load('leaf', 'leaf.webp', { clamp: 1 }), load('cluster', 'cluster.webp', { clamp: 1 }), sound.load(BASE).catch(() => {})]);
  progress(0.1); const pack = unpack(meta, bin); G.world = new World(stems(pack)); G.scene = new Scene(pack, tex, G.world, quality); for (const p of G.scene.build()) { progress(0.1 + 0.85 * p); await new Promise((r) => setTimeout(r)); }
  G.paws = new Paws(pack, quality === 'low'); G.paws.fill = new THREE.Color(); G.paws.setAcorn(G.scene.acornGeo); G.player = new Player(G.world); G.hawk = new Hawk(G.scene.scene); G.mouth = hollowMouth(G.world); G.den = new V3(G.mouth.axis[0] + 0.115, HOLLOW.y + 0.006, G.mouth.axis[2]);
  dawn(); resize(); G.scene.setTime(0.12); G.scene.update(0, G.den, true); frameTitle(); renderer.compile(G.scene.scene, camera); setPhase('title'); const go = $('go'); go.disabled = false; labelTitle(); G.lid = 1; G.lidTo = calm ? 0 : 0.16; requestAnimationFrame(loop);
}
const labelTitle = () => { $('go').textContent = G.day > 1 ? `Wake up on day ${G.day}` : 'Wake up'; $('fresh').hidden = G.day < 2; };

// ------------------------------------------------------------- the day
function dawn() {
  G.stored = 0; G.load = 0; G.time = 0; G.scratched = false; G.acorns = scatterAcorns(G.world, G.day, need() + 6); G.scene.setAcorns(G.acorns); G.hawk.reset(G.day === 1 ? 48 : Math.max(20, 38 - 3 * G.day)); G.sniff = 0; G.sniffWait = 0; G.player.load = 0; G.scent = []; hud();
}
const outside = () => { const l = G.world.bridges[0][0], a = l.at((G.mouth.axis[3] + 0.24) / l.step); return new V3(a[0], a[1] + a[3], a[2]); };
function step_out() { G.left = false; G.player.place(outside(), new V3(1, 0, 0.05).normalize()); G.move = { from: G.den.clone(), t: 0, T: 1.15, out: true }; setPhase('play'); G.lidTo = 0; }
function wake() { sound.start(); lock(); G.lidTo = 0; sound.play('sniff', 0.5); step_out(); G.scene.showArc(null); say(touch ? 'Left thumb runs, right thumb looks. The limb leads to the next oak.' : 'Look with the mouse, run with W. The limb leads to the next oak.', 6); }
function enterDen() {
  const got = G.load; G.stored += got; G.load = G.player.load = 0; setPhase('den'); G.move = { from: camera.position.clone(), fq: camera.quaternion.clone(), t: 0, T: 0.8, out: false }; G.denT = 0; G.scratched = false; G.input.x = G.input.y = 0; G.input.leap = false; G.scene.showArc(null); G.hawk.reset(Math.max(G.hawk.t, 9));
  for (let i = 0; i < got; i++) setTimeout(() => sound.any('drop', 3, 0.6), 600 + i * 130); setTimeout(hud, 600);
}
function denDone() {
  if (G.stored >= need()) { release(); const left = Math.round((1 - G.time) * dayLength()), over = G.stored - need(); card('The hollow is full.', over ? `${G.stored} acorns, ${over} more than you need. ${left} seconds of light left.` : `${G.stored} acorns, enough for day ${G.day}. There are ${left} seconds of light left. Do you go back for one more?`, [['Sleep', sleep, 1], left > 15 && G.acorns.some((a) => !a.taken) ? ['One more acorn', () => { closeCard(); lock(); step_out(); }] : null]); }
  else step_out();
}
function sleep() {
  G.winter += G.stored; const d = G.day, got = G.stored; G.day++; store.set('day', G.day); store.set('winter', G.winter); G.lidTo = 1; setPhase('over');
  card(`Day ${d} is done.`, `You stored ${got} acorns today and ${G.winter} this autumn. Tomorrow you need ${need()}, and the hawk will be hungrier.`, [[`Wake up on day ${G.day}`, () => { closeCard(); dawn(); wake(); }, 1]]);
}
function lose(title, text) { if (G.phase === 'over') return; release(); setPhase('over'); G.lidTo = 1; G.scene.showArc(null); G.input.leap = false; setTimeout(() => card(title, text, [[`Try day ${G.day} again`, () => { closeCard(); dawn(); wake(); }, 1]]), 900); }

function takeAcorns() {
  const p = G.player.pos; if (G.player.air && G.player.airTime < 0.1) return; for (const a of G.acorns) {
    if (a.taken || (a.x - p.x) ** 2 + (a.y - p.y) ** 2 + (a.z - p.z) ** 2 > 0.034) continue; if (G.load >= CHEEKS) { say('Your cheeks are full. Take these home.', 2.5); return; }
    a.taken = true; G.load++; G.player.load = G.load; G.paws.holdT = 0.95; G.scene.setAcorns(G.acorns); sound.any('nut', 3, 0.6); setTimeout(() => sound.any('nut', 3, 0.35), 230); hud(); if (G.load === 1 && !G.told.home) { G.told.home = 1; say('Got one. The green mark points home, or keep going and carry up to five.', 5); } else if (G.load === 4 && !G.told.heavy) { G.told.heavy = 1; say('You are getting heavy. Your leaps are shorter now.', 4); } else if (G.load === CHEEKS) say('Cheeks full. Run home!', 3); return;
  }
}
function hit() {
  const p = G.player; sound.play('land', 1); sound.play('rustle', 0.8); G.shake = 1; if (G.scratched) { lose('The hawk had you.', G.stored ? `You had ${G.stored} of ${need()} acorns in the hollow.` : 'You never made it back to the hollow today.'); return; }
  G.scratched = true; p.stun = 0.9; if (!p.air) { p.pos.addScaledVector(p.n, 0.03); p.vel.set(Math.random() - 0.5, 1.2, Math.random() - 0.5).addScaledVector(p.n, 0.8); p.air = true; p.airTime = 0; p.leapOn = 'hawk'; p.leapFrom = p.pos.clone(); }
  const n = G.load; for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, r = 0.4 + Math.random() * 0.8, x = p.pos.x + Math.cos(a) * r, z = p.pos.z + Math.sin(a) * r, y = groundH(x, z), free = G.acorns.find((q) => q.taken); if (free) Object.assign(free, { x, y, z, nx: 0, ny: 1, nz: 0, taken: false }); }
  G.load = p.load = 0; G.scene.setAcorns(G.acorns); hud(); say(n ? 'It got its claws in you, and your acorns fell. One more hit and you are done.' : 'It got its claws in you. One more hit and you are done. The hollow is safe.', 5);
}

// ------------------------------------------------------------- interface
function hud() { $('stored').textContent = G.stored; $('need').textContent = need(); $('pantry').classList.toggle('full', G.stored >= need()); $('dayno').textContent = `Day ${G.day}`; const c = $('cheeks'); if (!c.children.length) c.innerHTML = Array(CHEEKS).fill('<svg viewBox="0 0 24 24"><use href="#nut"/></svg>').join(''); [...c.children].forEach((e, i) => e.classList.toggle('on', i < G.load)); }
let hintT = 0; function say(t, s = 3) { $('hint').textContent = t; $('hint').classList.add('on'); hintT = s; }
function card(h, t, buttons) { const c = $('card'); c.children[0].textContent = h; c.children[1].textContent = t; const r = c.children[2]; r.textContent = ''; for (const b of buttons.filter(Boolean)) { const e = document.createElement('button'); e.textContent = b[0]; e.className = b[2] ? 'big' : 'plain'; e.onclick = b[1]; r.append(e); } c.hidden = false; r.firstChild?.focus({ preventScroll: true }); G.carded = true; document.body.classList.add('carded'); }
function closeCard() { $('card').hidden = true; G.carded = false; document.body.classList.remove('carded'); }
function pause() { if (G.phase !== 'play' || G.paused) return; G.paused = true; for (const k in keys) keys[k] = false; release(); card('Paused', 'The hawk waits too.', [['Go on', () => { closeCard(); G.paused = false; lock(); sound.ctx?.resume(); }, 1], ['Give up today', () => { closeCard(); G.paused = false; dawn(); setPhase('title'); labelTitle(); G.lidTo = 0.16; }]]); sound.ctx?.suspend(); }

const view = $('view'), keys = {}; let locked = false, drag = null;
function lock() { if (touch) return; try { const p = view.requestPointerLock?.(); p?.catch?.(() => {}); } catch { /* the frame may refuse; dragging still works */ } }
function release() { if (document.pointerLockElement) { G.letGo = true; document.exitPointerLock(); } }
document.addEventListener('pointerlockchange', () => { const now = document.pointerLockElement === view; if (locked && !now && !G.letGo) pause(); if (!now) G.letGo = false; locked = now; });
document.addEventListener('pointerlockerror', () => { if (!G.told.drag) { G.told.drag = 1; say('Hold the mouse button and drag to look. Run with W.', 6); } });
const look = (dx, dy, k) => { if (G.phase === 'play' && !G.paused && !G.move) G.player.turn(dx * k, -dy * k); };
document.addEventListener('mousemove', (e) => { if (locked) look(clamp(e.movementX, -180, 180), clamp(e.movementY, -180, 180), 0.0021); else if (drag && !touch) { look(e.clientX - drag[0], e.clientY - drag[1], 0.0045); drag = [e.clientX, e.clientY]; } });
view.addEventListener('mousedown', (e) => { if (touch) return; if (G.phase === 'play' && !locked) lock(); drag = [e.clientX, e.clientY]; }); addEventListener('mouseup', () => (drag = null));
addEventListener('keydown', (e) => { if (e.ctrlKey || e.metaKey) return; if (G.phase === 'play' && !G.paused && /^(Space|Arrow|Tab)/.test(e.code)) e.preventDefault(); if (e.repeat) return; keys[e.code] = true; if (G.phase === 'play') { if (e.code === 'KeyE' || e.code === 'KeyF') sniff(); if (e.code === 'KeyP' || (e.code === 'Escape' && !locked)) pause(); } if (e.code === 'KeyM') toggleSound(); });
addEventListener('keyup', (e) => (keys[e.code] = false)); addEventListener('blur', () => { for (const k in keys) keys[k] = false; }); document.addEventListener('visibilitychange', () => document.hidden && pause());
const T = { stick: null, look: null, x: 0, y: 0, leap: false };
view.addEventListener('pointerdown', (e) => { if (e.pointerType === 'mouse') return; if (e.clientX < innerWidth * 0.45 && !T.stick) { T.stick = { id: e.pointerId, x: e.clientX, y: e.clientY }; Object.assign($('stick').style, { left: e.clientX + 'px', bottom: innerHeight - e.clientY + 'px', marginBottom: '-60px' }); } else if (!T.look) T.look = { id: e.pointerId, x: e.clientX, y: e.clientY }; try { view.setPointerCapture(e.pointerId); } catch { /* gone already */ } });
view.addEventListener('pointermove', (e) => { if (T.stick?.id === e.pointerId) { let x = (e.clientX - T.stick.x) / 54, y = (e.clientY - T.stick.y) / 54; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } T.x = x; T.y = -y; $('stick').firstElementChild.style.transform = `translate(${x * 42}px,${y * 42}px)`; } else if (T.look?.id === e.pointerId) { look(e.clientX - T.look.x, e.clientY - T.look.y, 0.0062); T.look.x = e.clientX; T.look.y = e.clientY; } });
for (const t of ['pointerup', 'pointercancel']) view.addEventListener(t, (e) => { if (T.stick?.id === e.pointerId) { T.stick = null; T.x = T.y = 0; $('stick').firstElementChild.style.transform = ''; } if (T.look?.id === e.pointerId) T.look = null; });
{ const b = $('tleap'); b.addEventListener('pointerdown', (e) => { T.leap = true; b.classList.add('on'); T.look2 = { id: e.pointerId, x: e.clientX, y: e.clientY }; b.setPointerCapture(e.pointerId); }); b.addEventListener('pointermove', (e) => { if (T.look2?.id === e.pointerId) { look(e.clientX - T.look2.x, e.clientY - T.look2.y, 0.0062); T.look2.x = e.clientX; T.look2.y = e.clientY; } }); for (const t of ['pointerup', 'pointercancel']) b.addEventListener(t, () => { T.leap = false; T.look2 = null; b.classList.remove('on'); }); }
$('tsniff').onclick = () => sniff(); $('tpause').onclick = () => pause(); $('go').onclick = () => { if (G.phase === 'title') wake(); }; addEventListener('contextmenu', (e) => e.preventDefault()); addEventListener('resize', resize);
$('fresh').onclick = () => { G.day = 1; G.winter = 0; store.set('day', 1); store.set('winter', 0); dawn(); labelTitle(); };
$('gfx').textContent = `Detail: ${quality}`; $('gfx').onclick = () => { store.set('detail', quality === 'low' ? 'high' : 'low'); location.reload(); };
function toggleSound() { const m = sound.toggle(); store.set('muted', m); $('snd').textContent = `Sound: ${m ? 'off' : 'on'}`; } $('snd').onclick = toggleSound; if (store.get('muted', false)) toggleSound();

// ------------------------------------------------------------- scent
function sniff() {
  if (G.sniffWait > 0 || G.phase !== 'play') return; G.sniff = 5.5; G.sniffWait = 6; sound.play('sniff', 0.9); const p = G.player.pos, d = (a) => Math.hypot(a.x - p.x, a.y - p.y, a.z - p.z), c = [];
  for (const a of G.acorns.filter((q) => !q.taken).sort((a, b) => d(a) - d(b)).slice(0, G.load >= CHEEKS ? 0 : 4)) c.push({ to: new V3(a.x, a.y + 0.05, a.z), hue: [1.0, 0.55, 0.14] }); if (G.load) c.push({ to: new V3(G.mouth.x, HOLLOW.y, G.mouth.z), hue: [0.45, 0.85, 0.25] }); G.scent = c;
  const h = G.scene.scent.geometry.attributes.hue; for (let i = 0; i < 360; i++) { const s = c[Math.floor(i / 72)]; h.setXYZ(i, ...(s ? s.hue : [0, 0, 0])); } h.needsUpdate = true;
}
function drawScent(t) {
  const on = smooth(0, 0.6, G.sniff) * smooth(5.5, 5.0, G.sniff); G.scene.scentU.uOn.value = on * 0.55; G.scene.scent.visible = on > 0; if (!on) return; const p = G.scene.scent.geometry.attributes.position, L = G.player.lookDir(new V3()), a = G.player.eye(new V3()).addScaledVector(L, 0.75).addScaledVector(G.player.up, -0.07), v = new V3();
  for (let i = 0; i < G.scent.length * 72; i++) { const s = G.scent[Math.floor(i / 72)], u = (((i % 72) / 72 - t * 0.07) % 1 + 1) % 1, k = Math.pow(u, 1.5), m = Math.sin(Math.PI * u); v.lerpVectors(a, s.to, k); const w = i * 0.7 + t * 1.3; v.x += Math.sin(w) * 0.07 * m + 0.2 * m * Math.sin(u * 5 + t * 0.4); v.y += Math.cos(w * 1.3) * 0.05 * m + 0.35 * m; v.z += Math.cos(w * 0.9) * 0.07 * m + 0.2 * m * Math.cos(u * 4 + t * 0.3); p.setXYZ(i, v.x, v.y, v.z); } p.needsUpdate = true;
}

// ------------------------------------------------------------- the loop
const eye = new V3(), L = new V3(), R = new V3(), W = new V3(), mat = new THREE.Matrix4(), sway = { x: 0, y: 0, r: 0 }, pts = [], nrm = new V3(), camUp = new V3(), Yup = new V3(0, 1, 0); let last = 0, strideMark = 0, flick = 0, slowFrames = 0, fastFrames = 0;
const aim = (pos, dir, up, q) => { R.crossVectors(dir, up).normalize(); W.crossVectors(R, dir); mat.makeBasis(R, W, L.copy(dir).negate()); q.setFromRotationMatrix(mat); };
function frameTitle() { camera.position.copy(outside()).add(new V3(0.35, 0.16, -0.02)); aim(camera.position, new V3(0.93, -0.06, 0.36).normalize(), new V3(0, 1, 0), camera.quaternion); }

function play(dt) {
  const P = G.player, I = G.input, night = G.time; I.x = clamp((keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + T.x + (G.bot?.x || 0), -1, 1); I.y = clamp((keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) + T.y + (G.bot?.y || 0), -1, 1); I.leap = !!(keys.Space || T.leap || G.bot?.leap); I.sprint = !!(keys.ShiftLeft || keys.ShiftRight || Math.hypot(T.x, T.y) > 0.92); if (G.move) I.x = I.y = 0, I.leap = false;
  const want = P.air && P.power > 0.35 && P.leapOn !== 'ground' && P.airTime < 1.5 ? 0.42 : P.charging ? 0.75 : 1; G.slow += (want - G.slow) * (1 - Math.exp(-dt * (want < G.slow ? 14 : 7))); const d = dt * G.slow;
  for (let t = d; t > 1e-6; t -= 1 / 90) P.step(Math.min(t, 1 / 90), I); G.time = Math.min(1, G.time + d / dayLength()); G.leapAge = (G.leapAge ?? 9) + d;
  for (const e of P.events.splice(0)) {
    if (e.type === 'leap') { G.leapAge = 0; sound.step(e.on, 1.1, 0); sound.play('whoosh', 0.10 + 0.28 * e.power); if (e.on === 'limb') sound.play('rustle', 0.22); }
    else if (e.type === 'land') { G.paws.landT = 0.22; const k = clamp(e.v / 5, 0.15, 1); sound.play('land', 0.75 * k); if (e.on === 'limb') sound.play('rustle', 0.5 * k); else sound.step(e.on, 1.4 * k, 0); G.shake = Math.max(G.shake || 0, 0.35 * k); if (e.on === 'limb' && e.from === 'limb' && e.dist > 1.1 && !G.told.leapt) { G.told.leapt = 1; say('Clean leap. Press ' + (touch ? 'Sniff' : 'E') + ' to smell where the acorns are.', 4); } }
    else if (e.type === 'edge' && hintT <= 0) say('Too far from home. Turn back.', 1.5);
  }
  if (P.stride - strideMark > 0.2) { strideMark = P.stride; flick = 1 - flick; sound.step(P.on, 0.35 + 0.16 * P.speed, flick ? 0.18 : -0.18); }
  if (P.charging) { const end = P.arc(pts); if (end) G.world.normal(end.p.x, end.p.y, end.p.z, nrm); G.scene.showArc(pts, end?.p, nrm, end?.on === 'limb'); } else G.scene.showArc(null);
  takeAcorns(); G.sniff = Math.max(0, G.sniff - dt); G.sniffWait = Math.max(0, G.sniffWait - dt); drawScent(G.clock);
  const hidden = P.on === 'ground' && !P.air && G.world.inFern(P.pos), was = G.hawk.state, ev = G.hawk.step(d, { eye, speed: P.speed, air: P.air, dodging: (P.air && P.airTime > 0.04) || G.leapAge < 0.8, hidden, day: G.day, busy: !!G.move || G.time > 0.985 });
  if (ev === 'cue') { sound.play('jay', 0.5, { pan: 0.6 }); setTimeout(() => sound.play('hawk', 0.85, { pan: -0.3 }), 700); say(G.told.hawk ? 'Hawk!' : 'Hawk! When its shadow comes, stay perfectly still. Ferns hide you even if you move.', G.told.hawk ? 1.8 : 5); G.told.hawk = 1; }
  if (ev === 'dive') { sound.play('hawk', 1); sound.play('whoosh', 0.9, { rate: 0.6 }); } if (ev === 'hit') hit(); if (ev === 'miss') { sound.play('whoosh', 1, { rate: 0.8 }); G.shake = 0.5; say('It missed!', 2); }
  if (ev === 'gone') say('It has gone. Move!', 1.8); G.hidden = hidden;
  const near = Math.hypot(P.pos.x - G.mouth.x, P.pos.y - HOLLOW.y, P.pos.z - G.mouth.z); if (near > 0.75) G.left = true; if (near < 0.34 && G.left && !G.move && G.phase === 'play') { G.left = false; enterDen(); }
  if (G.time >= 1 && G.phase === 'play') { if (!G.told.dark) G.told.dark = 0; lose('Night caught you out.', G.stored >= need() ? `The hollow held ${G.stored} acorns, but you were not in it.` : `You had ${G.stored} of ${need()} acorns in the hollow when the light went.`); } else if (G.time > 0.8 && !G.lateFor || (G.time > 0.8 && G.lateFor !== G.day)) { G.lateFor = G.day; say('The light is going. Be home before dark.', 4); }
  if (!G.told.leap && !P.charging && P.on === 'limb' && (P.limb.n - 1 - P.limbT) * P.limb.step < 0.35) { G.told.leap = 1; say(touch ? 'Look at the next branch. Hold Leap, then let go.' : 'Look at the next branch. Hold Space, then let go.', 6); }
}

function paint(dt) {
  const P = G.player, up = P.up; P.eye(eye);
  if (G.phase === 'title') frameTitle();
  else {
    const d = P.lookDir(new V3()), run = P.air ? 0 : clamp(P.speed / 3, 0, 1), ph = (P.stride / 0.4) * Math.PI * 2, k = calm ? 0.25 : 1; eye.addScaledVector(up, (Math.sin(ph) * 0.0062 * run + 0.0012 * Math.sin(G.clock * 2.1)) * k); G.shake = Math.max(0, (G.shake || 0) - dt * 2.4); const s = G.shake * G.shake * 0.05 * k;
    const c = G.world.dist(eye.x, eye.y, eye.z); if (c < 0.032) { G.world.normal(eye.x, eye.y, eye.z, nrm); eye.addScaledVector(nrm, 0.032 - c); }
    const level = smooth(0.05, 0.6, up.y) * 0.86; camUp.copy(up).lerp(Yup, level).normalize(); if (Math.abs(camUp.dot(d)) > 0.985) camUp.copy(up); camera.position.copy(eye); aim(eye, d, camUp, camera.quaternion);   // on branches the horizon stays put; on trunks it is the squirrel's own camera.rotateZ((-G.input.x * 0.03 * run + Math.sin(ph / 2) * 0.010 * run) * k + (Math.random() - 0.5) * s); camera.rotateX(Math.sin(ph + 0.8) * 0.006 * run * k + (Math.random() - 0.5) * s); sway.x = lerp(sway.x, -G.input.x * 0.004, 0.1); sway.y = Math.sin(ph) * 0.0016 * run + (P.air ? -0.004 : 0); sway.r = lerp(sway.r, clamp(P.pitch * 0.12, -0.14, 0.10), 0.15);
    const M = G.move; if (M) { M.t += dt; const u = clamp(M.t / M.T, 0, 1), e = u * u * (3 - 2 * u), q = new THREE.Quaternion(), den = new THREE.Quaternion(); aim(G.den, new V3(1, -0.02, 0.05).normalize(), new V3(0, 1, 0), den); if (M.out) { q.copy(camera.quaternion); camera.position.lerpVectors(M.from, eye, e); camera.quaternion.slerpQuaternions(den, q, e); if (u >= 1) G.move = null; } else { const mid = new V3(G.mouth.x + 0.1, HOLLOW.y + 0.02, G.mouth.z), a = M.from; camera.position.set(0, 0, 0).addScaledVector(a, (1 - e) * (1 - e)).addScaledVector(mid, 2 * e * (1 - e)).addScaledVector(G.den, e * e); camera.quaternion.slerpQuaternions(M.fq, den, smooth(0.35, 1, u)); } }
  }
  const hawk = G.hawk, hide = G.phase === 'play' && hawk.state !== 'away'; const t = G.phase === 'title' ? 0.12 : G.time; G.scene.setTime(t, hawk.dim); U_age(); G.scene.update(G.clock, camera.position, hawk.state === 'hunt' || hawk.state === 'dive' || (G.tick % 90 === 0));
  G.lid += (G.lidTo - G.lid) * (1 - Math.exp(-dt * (G.lidTo > 0.5 ? 6 : 2.6))); $('lids').style.setProperty('--lid', G.lid < 0.004 ? 0 : G.lid.toFixed(3)); $('danger').style.opacity = clamp(hawk.dim * 0.55 + hawk.seen * 0.5 + (G.scratched ? 0.3 : 0), 0, 1);
  $('hawk').classList.toggle('on', hide); $('seen').style.transform = `scaleX(${hawk.state === 'dive' ? 1 : hawk.seen})`; $('hawkword').textContent = hawk.state === 'dive' ? (G.hidden ? 'Stay hidden!' : hawk.t < 0.62 ? 'Leap!' : 'Here it comes') : G.hidden ? 'Hidden' : hawk.state === 'cue' ? 'Hawk coming' : hawk.seen > 0.02 && P.speed > 0.12 ? 'It sees you. Freeze!' : 'Hawk. Freeze!';
  const a = Math.PI * (1 - G.time); $('sun').setAttribute('cx', 60 + 52 * Math.cos(a)); $('sun').setAttribute('cy', 56 - 52 * Math.sin(a)); homeMark(); if (hintT > 0 && (hintT -= dt) <= 0) $('hint').classList.remove('on');
  renderer.clear(); renderer.render(G.scene.scene, camera);
  if (G.phase !== 'title' && !(G.phase === 'den' && G.move && G.move.t > 0.45)) { G.paws.fill.copy(G.scene.hemi.color).multiplyScalar(0.34 * G.scene.hemi.intensity); G.lit = lerp(G.lit ?? 1, sunlit(), 0.12); G.paws.update(dt * G.slow, P, camera, camera.aspect, G.lit, sway); if (!G.move || G.move.t > 0.5) G.paws.render(renderer); }
}
const sunlit = () => { const s = G.scene.sun.position.clone().sub(G.scene.sun.target.position).normalize(); let k = 1; for (const d of [0.15, 0.4, 0.9, 1.6]) k = Math.min(k, G.world.dist(eye.x + s.x * d, eye.y + s.y * d, eye.z + s.z * d) < 0 ? 0.15 : 1); return k * (0.55 + 0.45 * Math.sin(eye.x * 3.1 + eye.z * 2.3) ** 2) * (1 - smooth(0.85, 1, G.time)); };
import { U } from './materials.js'; const U_age = () => { U.uAge.value = clamp((G.day - 1) * 0.12, 0, 0.75); U.uWind.value = 1 + 0.5 * Math.sin(G.clock * 0.3); };
function homeMark() {
  const e = $('home'), show = G.phase === 'play' && !G.move && (G.load > 0 || G.time > 0.7), d = eye.distanceTo(G.den); e.style.display = show && d > 1.2 ? 'flex' : 'none'; if (!show) return; const v = new V3(G.mouth.x, HOLLOW.y, G.mouth.z).project(camera), behind = new V3(G.mouth.x, HOLLOW.y, G.mouth.z).applyMatrix4(camera.matrixWorldInverse).z > 0; let x = behind ? -v.x : v.x, y = behind ? -v.y : v.y; const m = Math.max(Math.abs(x) / 0.88, Math.abs(y) / 0.74); if (behind || m > 1) { x /= m || 1; y /= m || 1; }
  e.style.transform = `translate(${((x + 1) / 2) * innerWidth}px,${((1 - y) / 2) * innerHeight}px)`; e.firstElementChild.style.transform = `rotate(${behind || m > 1 ? Math.atan2(x, y) : Math.PI}rad)`; e.lastElementChild.textContent = `${Math.round(d)} m`;
}
G.tick = 0;
function advance(dt) {
  G.tick++; if (!G.paused) { G.clock += dt; if (G.phase === 'play') play(dt); if (G.phase === 'den' && G.move && G.move.t >= G.move.T) { G.denT += dt; G.lidTo = G.denT < 0.9 ? 0.9 : 0; if (G.denT > 1.3 && !G.carded) { G.move = null; denDone(); } } }
  if (G.phase === 'den' && !G.move) { camera.position.copy(G.den); }
  if (!(G.phase === 'den' && !G.move)) paint(G.paused ? 0 : dt); sound.update(dt, { speed: G.phase === 'play' ? G.player.speed + (G.player.air ? G.player.vel.length() * 0.7 : 0) : 0, hush: G.hawk.dim, inside: G.phase === 'den', alarm: G.phase === 'play' ? Math.max(G.hawk.seen, G.hawk.dim * 0.35) : 0, slow: G.slow < 0.7, night: G.time > 0.9 });
}
function loop(t) {
  requestAnimationFrame(loop); const raw = (t - last) / 1000; last = t; if (G.manual) return; advance(clamp(raw, 0.001, 0.05));
  if (G.phase === 'play' && !G.paused && raw < 0.5) { if (raw > 0.024) slowFrames++; else fastFrames++; if (slowFrames + fastFrames > 90) { const r = slowFrames / 90, top = Math.min(devicePixelRatio, quality === 'low' ? 1.25 : 1.75); if (r > 0.5 && px > 0.6) { px = Math.max(0.6, px * 0.86); resize(); } else if (r < 0.03 && px < top) { px = Math.min(top, px * 1.06); resize(); } else if (r > 0.6 && quality !== 'low' && !G.told.slow) { G.told.slow = 1; say('Running slowly? Set Detail to low on the title screen.', 5); } slowFrames = fastFrames = 0; } }
}
G.advance = advance; G.camera = camera; G.renderer = renderer; G.wake = wake; G.THREE = THREE;
boot().catch((e) => { console.error(e); $('go').textContent = 'The wood would not grow'; const p = document.createElement('p'); p.className = 'small'; p.textContent = String(e.message || e); $('go').parentElement.after(p); });
