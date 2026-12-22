// Plays the clips baked from Squirrel View's synthesiser.
export class Sound {
  constructor() { this.ctx = null; this.muted = false; this.birdAt = 3; this.beatAt = 0; }
  async load(base) { const [a, b, i] = await Promise.all(['sfx.mp3', 'forest.mp3'].map((f) => fetch(base + f).then((r) => r.arrayBuffer())).concat(fetch(base + 'sfx.json').then((r) => r.json()))); this.raw = [a, b]; this.idx = i; }
  async start() {
    if (this.ctx) { this.ctx.resume?.(); return; } const C = window.AudioContext || window.webkitAudioContext; if (!C || !this.raw) return; const x = (this.ctx = new C()); this.out = x.createGain(); this.out.gain.value = this.muted ? 0 : 0.9; const lim = x.createDynamicsCompressor(); lim.threshold.value = -9; lim.ratio.value = 8; this.out.connect(lim).connect(x.destination);
    this.wood = x.createBiquadFilter(); this.wood.type = 'lowpass'; this.wood.frequency.value = 20000; this.wood.connect(this.out); this.amb = x.createGain(); this.amb.gain.value = 0; this.amb.connect(this.wood);
    try { [this.sfx, this.bed] = await Promise.all(this.raw.map((r) => x.decodeAudioData(r.slice(0)))); } catch { return; } const s = x.createBufferSource(); s.buffer = this.bed; s.loop = true; s.loopEnd = Math.min(20, this.bed.duration); s.connect(this.amb); s.start();
    const n = x.createBufferSource(), nb = x.createBuffer(1, x.sampleRate * 2, x.sampleRate), d = nb.getChannelData(0); let l = 0; for (let i = 0; i < d.length; i++) { l += 0.06 * (Math.random() * 2 - 1 - l); d[i] = l * 3; } n.buffer = nb; n.loop = true; this.wind = x.createGain(); this.wind.gain.value = 0; this.windF = x.createBiquadFilter(); this.windF.type = 'bandpass'; this.windF.frequency.value = 500; this.windF.Q.value = 0.5; n.connect(this.windF).connect(this.wind).connect(this.out); n.start();
  }
  play(name, vol = 1, { rate = 1, pan = 0, far = false } = {}) { if (!this.sfx || !this.idx[name]) return; const x = this.ctx, [a, d] = this.idx[name], s = x.createBufferSource(), g = x.createGain(), p = x.createStereoPanner?.(); s.buffer = this.sfx; s.playbackRate.value = rate; g.gain.value = vol; const to = far ? this.wood : this.out; if (p) { p.pan.value = pan; s.connect(g).connect(p).connect(to); } else s.connect(g).connect(to); s.start(0, a, d + 0.03); }
  any(name, n, vol, o = {}) { this.play(name + ((Math.random() * n) | 0), vol, { rate: 0.9 + Math.random() * 0.22, ...o }); }
  step(kind, vol, pan) { if (kind === 'trunk') this.any('bark', 5, vol * 0.55, { pan }); else if (kind === 'limb' || kind === 'log') this.any('moss', 4, vol * 0.6, { pan }); else this.any('leaf', 5, vol * 0.42, { pan }); }
  toggle() { this.muted = !this.muted; if (this.out) this.out.gain.setTargetAtTime(this.muted ? 0 : 0.9, this.ctx.currentTime, 0.05); return this.muted; }
  update(dt, { speed, hush, inside, alarm, slow, night }) {
    if (!this.bed) return; const t = this.ctx.currentTime, set = (p, v, k = 0.2) => p.setTargetAtTime(v, t, k); set(this.amb.gain, (0.9 - 0.45 * hush) * (inside ? 0.6 : 1)); set(this.wood.frequency, inside ? 900 : slow ? 1400 : 20000, 0.12); set(this.wind.gain, Math.min(0.5, Math.pow(speed / 5, 1.5) * 0.4), 0.08); set(this.windF.frequency, 300 + speed * 190, 0.1);
    this.birdAt -= dt; if (this.birdAt <= 0) { this.birdAt = 1.2 + Math.random() * 4.2; if (hush < 0.25 && !night) this.play('bird' + ((Math.random() * 7) | 0), 0.05 + Math.random() * 0.13, { pan: Math.random() * 1.6 - 0.8, far: true, rate: 0.96 + Math.random() * 0.08 }); }
    this.beatAt -= dt; if (alarm > 0.02 && this.beatAt <= 0) { this.play('heart', 0.25 + 0.75 * alarm); this.beatAt = 0.62 - 0.36 * alarm; }
  }
}
