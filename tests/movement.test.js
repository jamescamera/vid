// Lets a clumsy squirrel loose in the wood and checks it never falls through, floats, or meets a gap it cannot leap.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { Vector3 } from '../vendor/three.module.min.js';
import { World, rng, groundH, hollowMouth, scatterAcorns, HOLLOW } from '../src/world.js';
import { Player } from '../src/player.js';
import { unpack, stems } from '../src/assets.js';

const A = new URL('../assets/', import.meta.url);
let S;
if (existsSync(new URL('assets.bin', A))) { const b = readFileSync(new URL('assets.bin', A)); S = stems(unpack(JSON.parse(readFileSync(new URL('assets.json', A))), b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))); }
else { const s = []; for (let y = -0.3; y < 18; y += 0.5) s.push(0.05 * Math.sin(y), y, 0, 0.28 * (1 - y / 22)); S = { oakA: s, oakB: s, oakC: s }; }
const world = new World(S), DT = 1 / 60, idle = { x: 0, y: 0, leap: false, sprint: false };
const ok = (p) => [p.pos.x, p.pos.y, p.pos.z, p.up.x, p.head.x, p.pitch].every(Number.isFinite);

test('the wood is connected', () => {
  assert.equal(world.trees.length, 14); const seen = new Set([0]), q = [0];
  while (q.length) { const t = world.trees[q.pop()]; for (const [a, b] of world.bridges) for (const [m, n] of [[a, b], [b, a]]) if (m.tree === t && !seen.has(n.tree.id)) { seen.add(n.tree.id); q.push(n.tree.id); } }
  assert.equal(seen.size, 14);
});

test('random scampering stays on surfaces', () => {
  for (let run = 0; run < 24; run++) {
    const g = rng(100 + run), p = new Player(world), t = g.pick(world.trees), a = g.range(0, 6.28); p.place(new Vector3(t.x + Math.cos(a) * 1.2, groundH(t.x, t.z), t.z + Math.sin(a) * 1.2), new Vector3(-Math.cos(a), 0, -Math.sin(a)));
    let inp = { ...idle, y: 1 }, high = 0;
    for (let i = 0; i < 60 * 25; i++) {
      if (i % 40 === 0) inp = { x: g.range(-1, 1) * (g() < 0.3 ? 1 : 0), y: g() < 0.85 ? 1 : -1, leap: g() < 0.15, sprint: g() < 0.5 };
      p.turn(g.range(-0.05, 0.05), g.range(-0.02, 0.02)); p.step(DT, inp); high = Math.max(high, p.pos.y);
      const d = world.dist(p.pos.x, p.pos.y, p.pos.z); assert.ok(ok(p), `NaN run ${run} step ${i}`); if (!p.air) assert.ok(Math.abs(d) < 0.02, `off the surface by ${d} on ${p.on}, run ${run} step ${i}`); else assert.ok(d > -0.12, `inside wood by ${d}`);
    }
  }
});

test('you can run out of the hollow, along the limb, and leap to the next oak', () => {
  const m = hollowMouth(world), p = new Player(world), [A1, B1] = world.bridges[0]; p.place(new Vector3(m.x + 0.22, HOLLOW.y - 0.1, m.z), new Vector3(1, 0, 0)); assert.equal(p.on, 'limb', 'starts on the home limb');
  for (let i = 0; i < 300 && (A1.n - 1 - p.limbT) * A1.step > 0.16; i++) { const t = A1.dir(p.limbT), want = new Vector3(...t); want.addScaledVector(p.up, -want.dot(p.up)).normalize(); p.head.lerp(want, 0.3); p.level(); p.step(DT, { ...idle, y: 1 }); }
  assert.ok((A1.n - 1 - p.limbT) * A1.step < 0.2, 'reached the tip'); assert.ok(p.n.y > 0.6, `on top of the limb, n.y=${p.n.y}`);
  const aim = B1.at(B1.n - 1 - 0.4 / B1.step); p.setLook(new Vector3(aim[0], aim[1] + aim[3], aim[2]).sub(p.eye(new Vector3())).normalize());   // look at the branch, as a player would
  for (let i = 0; i < 14; i++) p.step(DT, { ...idle, leap: true }); p.step(DT, idle); assert.ok(p.air); for (let i = 0; i < 200 && p.air; i++) p.step(DT, idle);
  assert.equal(p.on, 'limb'); assert.equal(p.limb, B1);
});

test('every gap can be leapt, both ways, by some reasonable aim, with three acorns; five are too many for some', () => {
  const gaps = (load) => { const bad = [];
  for (const pair of world.bridges) for (const [a, b] of [pair, [pair[1], pair[0]]]) {
    let hit = false;
    const p = new Player(world); p.load = load; const tip = a.at(a.n - 1 - 0.12 / a.step), to = b.at(b.n - 1 - 0.25 / b.step), L = new Vector3(to[0] - tip[0], 0, to[2] - tip[2]).normalize();
    for (const c of [1, 0.6, 0.3]) for (const e of [-0.1, 0.05, 0.2, 0.35, 0.5]) { if (hit) break; p.place(new Vector3(tip[0], tip[1] + tip[3], tip[2]), L); p.pitch = 0; p.setLook(new Vector3(L.x * Math.cos(e), Math.sin(e), L.z * Math.cos(e))); p.charge = c; const r = p.arc([]); if (r && r.on === 'limb' && world.hit.limb === b) hit = true; }
    if (!hit) bad.push(`${a.tree.id}->${b.tree.id}`);
  }
  return bad; };
  assert.deepEqual(gaps(3), []); const n = gaps(5).length; assert.ok(n > 0 && n < world.bridges.length * 1.2, `${n} of ${world.bridges.length * 2} hard`);
});

test('there are enough acorns every day and none is buried', () => {
  for (let day = 1; day < 9; day++) { const a = scatterAcorns(world, day, 9 + 2 * day); assert.equal(a.length, 9 + 2 * day); for (const q of a) assert.ok(Math.abs(world.dist(q.x, q.y, q.z)) < 0.02); }
});
