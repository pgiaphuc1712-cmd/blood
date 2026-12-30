// Procedural WebAudio: engine, skid, nitro, synthwave loop, SFX. No audio files.
export class Audio {
  constructor() { this.ctx = null; this.started = false; this.muted = false; this.vol = { master: .8, music: .55, sfx: .9 }; }
  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const ctx = this.ctx = new C();
    this.master = ctx.createGain(); this.master.gain.value = this.vol.master; this.master.connect(ctx.destination);
    this.music = ctx.createGain(); this.music.gain.value = this.vol.music; this.music.connect(this.master);
    this.sfx = ctx.createGain(); this.sfx.gain.value = this.vol.sfx; this.sfx.connect(this.master);
    // noise buffer
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; this.noise = nb;
    // engine: two detuned saws + sub through a lowpass
    this.engGain = ctx.createGain(); this.engGain.gain.value = 0;
    this.engFilter = ctx.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 900;
    this.engGain.connect(this.engFilter); this.engFilter.connect(this.sfx);
    this.osc = []; for (const [type, det, mul] of [['sawtooth', -6, 1], ['sawtooth', 7, 1], ['square', 0, .5]]) {
      const o = ctx.createOscillator(); o.type = type; o.detune.value = det; o.frequency.value = 60;
      const g = ctx.createGain(); g.gain.value = mul * .3; o.connect(g); g.connect(this.engGain); o.start(); this.osc.push({ o, mul });
    }
    // skid noise
    this.skidGain = ctx.createGain(); this.skidGain.gain.value = 0;
    const sk = ctx.createBufferSource(); sk.buffer = nb; sk.loop = true;
    const skf = ctx.createBiquadFilter(); skf.type = 'bandpass'; skf.frequency.value = 1800; skf.Q.value = .8;
    sk.connect(skf); skf.connect(this.skidGain); this.skidGain.connect(this.sfx); sk.start();
    // nitro whoosh
    this.nitroGain = ctx.createGain(); this.nitroGain.gain.value = 0;
    const ni = ctx.createBufferSource(); ni.buffer = nb; ni.loop = true;
    const nif = ctx.createBiquadFilter(); nif.type = 'highpass'; nif.frequency.value = 1200;
    ni.connect(nif); nif.connect(this.nitroGain); this.nitroGain.connect(this.sfx); ni.start();
    this.started = true; this.startMusic();
  }
  setVol(k, v) { this.vol[k] = v; if (!this.ctx) return; this.master.gain.value = this.muted ? 0 : this.vol.master; this.music.gain.value = this.vol.music; this.sfx.gain.value = this.vol.sfx; }
  toggleMute() { this.muted = !this.muted; if (this.ctx) this.master.gain.value = this.muted ? 0 : this.vol.master; return this.muted; }
  updateEngine(speed01, throttle, slip, boost) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    const rpm = 55 + speed01 * 230 + throttle * 25;
    for (const { o, mul } of this.osc) o.frequency.setTargetAtTime(rpm * (mul === .5 ? .5 : 1), t, .05);
    this.engFilter.frequency.setTargetAtTime(500 + speed01 * 2600 + throttle * 600, t, .08);
    this.engGain.gain.setTargetAtTime(.16 + speed01 * .12 + throttle * .06, t, .1);
    this.skidGain.gain.setTargetAtTime(Math.min(.3, Math.max(0, slip - .12) * 1.4) * (speed01 > .1 ? 1 : 0), t, .05);
    this.nitroGain.gain.setTargetAtTime(boost * .18, t, .08);
  }
  blip(freq = 660, dur = .12, type = 'square', vol = .3) {
    if (!this.ctx) return; const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur);
    o.connect(g); g.connect(this.sfx); o.start(t); o.stop(t + dur);
  }
  countBeep(final) { this.blip(final ? 990 : 520, final ? .4 : .18, 'square', .4); }
  click() { this.blip(880, .06, 'triangle', .2); }
  thud() {
    if (!this.ctx) return; const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(45, t + .18);
    g.gain.setValueAtTime(.5, t); g.gain.exponentialRampToValueAtTime(.001, t + .22); o.connect(g); g.connect(this.sfx); o.start(t); o.stop(t + .24);
    const n = this.ctx.createBufferSource(); n.buffer = this.noise; const ng = this.ctx.createGain(), f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 600; ng.gain.setValueAtTime(.3, t); ng.gain.exponentialRampToValueAtTime(.001, t + .12);
    n.connect(f); f.connect(ng); ng.connect(this.sfx); n.start(t); n.stop(t + .13);
  }
  // ---- synthwave loop ----
  startMusic() {
    const ctx = this.ctx; this.step = 0; this.nextT = ctx.currentTime + .1; this.bpm = 104;
    // A minor-ish bright progression: Am F C G  (root midi)
    this.prog = [57, 53, 60, 55]; this.chords = [[57, 60, 64], [53, 57, 60], [60, 64, 67], [55, 59, 62]];
    this.timer = setInterval(() => this.schedule(), 25);
  }
  note(midi, t, dur, type, vol, dest) {
    const o = ctxOsc(this.ctx, type, 440 * Math.pow(2, (midi - 69) / 12)), g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + .02); g.gain.exponentialRampToValueAtTime(.001, t + dur);
    o.connect(g); g.connect(dest || this.music); o.start(t); o.stop(t + dur + .05);
  }
  schedule() {
    if (!this.ctx) return; const spb = 60 / this.bpm / 4; // 16th
    while (this.nextT < this.ctx.currentTime + .12) {
      const s = this.step, t = this.nextT, bar = Math.floor(s / 16) % 4, st = s % 16;
      const root = this.prog[bar], chord = this.chords[bar];
      // bass on 8ths
      if (st % 2 === 0) this.note(root - 12, t, spb * 1.8, 'square', .16);
      // pad chord each bar
      if (st === 0) for (const m of chord) this.note(m, t, spb * 16, 'sawtooth', .05);
      // lead arp
      const arp = chord[st % 3] + 12; if (st % 2 === 1) this.note(arp, t, spb * 1.2, 'triangle', .09);
      // kick
      if (st % 4 === 0) this.kick(t);
      // hat
      if (st % 2 === 1) this.hat(t, st % 4 === 3 ? .08 : .04);
      this.step++; this.nextT += spb;
    }
  }
  kick(t) { const o = ctxOsc(this.ctx, 'sine', 120), g = this.ctx.createGain(); o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(40, t + .12); g.gain.setValueAtTime(.5, t); g.gain.exponentialRampToValueAtTime(.001, t + .18); o.connect(g); g.connect(this.music); o.start(t); o.stop(t + .2); }
  hat(t, v) { const n = this.ctx.createBufferSource(); n.buffer = this.noise; const f = this.ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000; const g = this.ctx.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + .05); n.connect(f); f.connect(g); g.connect(this.music); n.start(t); n.stop(t + .06); }
}
function ctxOsc(ctx, type, freq) { const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq; return o; }
