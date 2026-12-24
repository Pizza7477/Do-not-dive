'use strict';

const MUSIC_VOLUME = 0.5;    // 0 = none, 1 = loud
const SEA_VOLUME = 0.8;

const Sound = (() => {
  let ac = null, on = false, master, music, tone, echo, sea, wobble, wobbleAmt, rumble, waves, noiseBuf, meter;
  let depth = 0, nextBeat = 0, step8 = 0, timer = 0, lastHit = {};
  const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const node = (type, set = {}) => {
    const n = ac['create' + type]();
    for (const k in set) { if (n[k] instanceof AudioParam) n[k].value = set[k]; else n[k] = set[k]; }
    return n;
  };
  const chain = (...n) => { n.reduce((a, b) => (a.connect(b), b)); return n[0]; };

  function build() {
    ac = new (window.AudioContext || window.webkitAudioContext)();
    master = node('Gain', { gain: 0 }); meter = node('Analyser', { fftSize: 2048 });
    chain(master, node('DynamicsCompressor', { threshold: -14, ratio: 5, attack: 0.004, release: 0.2 }), meter, ac.destination);

    noiseBuf = ac.createBuffer(1, ac.sampleRate * 3, ac.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // music goes through a filter that closes, and an echo that grows, as you sink
    music = node('Gain', { gain: MUSIC_VOLUME }); tone = node('BiquadFilter', { type: 'lowpass', frequency: 7000, Q: 0.4 });
    chain(music, tone, master);
    echo = node('Gain', { gain: 0.1 });
    const room = node('Convolver'), len = ac.sampleRate * 2.6, ir = ac.createBuffer(2, len, ac.sampleRate);
    for (let c = 0; c < 2; c++) { const r = ir.getChannelData(c); for (let i = 0; i < len; i++) r[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3; }
    room.buffer = ir; chain(tone, echo, room, master);

    // a slow wobble, like a tired tape machine
    wobble = node('Oscillator', { frequency: 0.55 }); wobbleAmt = node('Gain', { gain: 0 }); wobble.connect(wobbleAmt); wobble.start();

    sea = node('Gain', { gain: SEA_VOLUME }); sea.connect(master);
    const loop = () => { const s = node('BufferSource', { buffer: noiseBuf, loop: true }); s.start(0, rnd(0, 2)); return s; };
    rumble = node('Gain', { gain: 0 }); chain(loop(), node('BiquadFilter', { type: 'lowpass', frequency: 130, Q: 0.6 }), rumble, sea);
    waves = node('Gain', { gain: 0 });
    const swell = node('Gain', { gain: 0.55 }), lfo = node('Oscillator', { frequency: 0.17 }), la = node('Gain', { gain: 0.4 });
    chain(lfo, la); la.connect(swell.gain); lfo.start();
    chain(loop(), node('BiquadFilter', { type: 'bandpass', frequency: 620, Q: 0.5 }), swell, waves, sea);
  }

  // ---- one note, one puff of noise ----
  function note(freq, t, dur, o = {}) {
    const g = node('Gain', { gain: 0 }), v = o.vol ?? 0.2, a = o.attack ?? 0.005;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(0.0004, t + Math.max(dur, a + 0.02));
    for (const [mult, vol, type] of o.parts || [[1, 1, 'sine']]) {
      const w = node('Oscillator', { type, frequency: freq * mult }), p = node('Gain', { gain: vol });
      if (o.slide) w.frequency.exponentialRampToValueAtTime(freq * mult * o.slide, t + dur);
      if (o.out === undefined) wobbleAmt.connect(w.detune);
      chain(w, p, g); w.start(t); w.stop(t + dur + 0.05);
    }
    g.connect(o.out || music);
  }
  function hiss(t, dur, o) {
    const s = node('BufferSource', { buffer: noiseBuf }), g = node('Gain', { gain: 0 });
    const f = node('BiquadFilter', { type: o.type || 'bandpass', frequency: o.from, Q: o.q ?? 0.8 });
    f.frequency.setValueAtTime(o.from, t); f.frequency.exponentialRampToValueAtTime(o.to || o.from, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(o.vol, t + (o.attack ?? 0.01)); g.gain.exponentialRampToValueAtTime(0.0003, t + dur);
    chain(s, f, g, o.out || sea); s.start(t, rnd(0, 2.4 - Math.min(2, dur))); s.stop(t + dur + 0.02);
  }

  // ---- the elevator tune: sixteen bars, forever ----
  const CH = { F: [[57, 60, 64, 67], 41, 48], Gm: [[58, 62, 65, 69], 43, 38], C: [[58, 62, 64, 69], 36, 43], Am: [[55, 60, 64, 67], 45, 40], D: [[54, 60, 63, 69], 38, 45], Bb: [[57, 60, 62, 65], 46, 41], Bbm: [[55, 58, 61, 65], 46, 41] };
  const BARS = ['F', 'F', 'Gm', 'C', 'Am', 'D', 'Gm', 'C', 'Bb', 'Bbm', 'Am', 'D', 'Gm', 'C', 'F', 'C'];
  const TUNE = [   // for each bar: [eighth-note position, pitch]
    [[0, 72], [3, 76], [5, 74], [6, 72]], [[1, 69], [3, 72], [6, 67]], [[0, 70], [3, 74], [5, 77], [7, 74]], [[2, 76], [4, 74], [5, 70], [7, 69]],
    [[0, 76], [3, 72], [5, 74], [6, 69]], [[1, 75], [3, 72], [5, 69], [7, 66]], [[0, 67], [2, 70], [3, 74], [6, 77]], [[0, 76], [5, 72]],
    [[0, 74], [3, 77], [5, 81]], [[0, 79], [3, 77], [5, 73], [7, 70]], [[0, 72], [3, 76], [5, 79]], [[0, 78], [3, 75], [5, 72]],
    [[0, 74], [2, 70], [3, 72], [6, 74]], [[0, 76], [3, 74], [4, 70], [6, 67]], [[0, 69]], [[5, 67], [6, 70], [7, 71]]
  ];
  const COMP = [[0, 3, 6], [1, 4, 7]];                       // the off-beat piano, in two alternating bars
  function schedule() {
    if (!on) return;
    if (nextBeat < ac.currentTime) nextBeat = ac.currentTime + 0.05;
    while (nextBeat < ac.currentTime + 0.35) {
      const sink = Math.min(1, depth / 500), e = 60 / (116 - 26 * sink) / 2, t = nextBeat;
      const i = step8 % 8, bar = floorDiv(step8, 8) % 16, round = floorDiv(step8, 128), [notes, root, fifth] = CH[BARS[bar]];
      const flat = 2 ** (-sink * sink * 45 / 1200);          // goes slightly out of tune
      if (COMP[bar % 2].includes(i)) for (const n of notes) note(hz(n) * flat, t + rnd(0, 0.012), e * 1.9, { vol: 0.045, parts: [[1, 1, 'triangle'], [2, 0.25, 'sine']] });
      const b = { 0: root, 3: fifth, 4: fifth, 7: root }[i];
      if (b) note(hz(b) * flat, t, e * (i === 0 || i === 4 ? 2.6 : 1), { vol: i === 0 || i === 4 ? 0.2 : 0.11, attack: 0.012, parts: [[1, 1, 'sine'], [2, 0.3, 'triangle']] });
      if (round % 3 !== 2) for (const [at, n] of TUNE[bar]) if (at === i && Math.random() > sink * 0.3) note(hz(n) * flat, t + rnd(0, 0.015), 1.5 + sink, { vol: 0.14, parts: [[1, 1, 'sine'], [4, 0.16, 'sine'], [10, 0.03, 'sine']] });
      const drums = 1 - sink * 0.85;
      hiss(t, 0.05, { type: 'highpass', from: 6500, vol: (i % 2 ? 0.05 : 0.028) * drums, out: music });
      if ([0, 3, 6].includes(i) && bar % 2 === 0 || [2, 5].includes(i) && bar % 2) note(1750, t, 0.045, { vol: 0.045 * drums, out: music, parts: [[1, 1, 'triangle']] });
      nextBeat += e; step8++;
    }
  }
  const floorDiv = (a, b) => Math.floor(a / b);

  // ---- things you hear in the sea ----
  const often = (name, gap) => { const t = ac.currentTime; if (t - (lastHit[name] ?? -9) < gap) return false; lastHit[name] = t; return true; };
  const pops = (t, n, vol, spread) => { for (let i = 0; i < n; i++) note(rnd(240, 620), t + Math.random() * spread, rnd(0.05, 0.12), { vol: vol * rnd(0.4, 1), slide: rnd(1.6, 2.6), out: sea }); };
  const wah = (midi, t, dur, bend, vol = 0.12) => {           // a small sad trombone
    const f = node('BiquadFilter', { type: 'lowpass', frequency: 380, Q: 3 });
    f.frequency.setValueAtTime(320, t); f.frequency.linearRampToValueAtTime(1100, t + dur * 0.35); f.frequency.linearRampToValueAtTime(300, t + dur); f.connect(sea);
    note(hz(midi), t, dur, { vol, attack: 0.05, slide: bend, out: f, parts: [[1, 0.7, 'sawtooth'], [1.004, 0.4, 'sawtooth']] });
  };
  const sfx = {
    click: (t) => { note(420, t, 0.07, { vol: 0.2, slide: 0.6, out: sea, parts: [[1, 1, 'triangle']] }); },
    splash: (t) => { hiss(t, 1.3, { from: 1900, to: 260, vol: 0.55, q: 0.4 }); hiss(t, 0.5, { type: 'lowpass', from: 500, to: 90, vol: 0.7 }); pops(t + 0.25, 26, 0.09, 1.5); },
    inhale: (t) => hiss(t, 0.75, { from: 900, to: 1700, vol: 0.05, attack: 0.3, q: 2 }),
    exhale: (t) => { hiss(t, 0.9, { from: 420, to: 260, vol: 0.09, attack: 0.08, q: 1 }); pops(t, 11, 0.05, 0.85); },
    sigh: (t) => { hiss(t, 1.7, { from: 780, to: 230, vol: 0.2, attack: 0.12, q: 1.3 }); note(196, t, 1.5, { vol: 0.05, attack: 0.15, slide: 0.62, out: sea, parts: [[1, 1, 'triangle']] }); pops(t + 0.1, 20, 0.06, 1.5); },
    facepalm: (t) => { hiss(t, 0.06, { from: 1300, to: 500, vol: 0.4 }); wah(58, t + 0.35, 0.42, 0.97); wah(57, t + 0.8, 0.42, 0.97); wah(55, t + 1.25, 1.3, 0.86); },
    panic: (t) => { for (let i = 0; i < 5; i++) note(rnd(1050, 1500), t + i * 0.085, 0.075, { vol: 0.07, slide: i % 2 ? 0.7 : 1.45, out: sea, parts: [[1, 1, 'triangle']] }); },
    puff: (t) => { note(210, t, 0.32, { vol: 0.11, slide: 2.3, attack: 0.03, out: sea, parts: [[1, 1, 'triangle'], [2.02, 0.3, 'square']] }); },
    ding: (t) => { note(1318, t, 0.5, { vol: 0.09, out: sea }); note(1760, t + 0.12, 0.8, { vol: 0.09, out: sea }); },
    fanfare: (t) => { [[65, 0, 0.16], [65, 0.17, 0.1], [69, 0.28, 0.18], [72, 0.47, 0.9]].forEach(([n, at, d], i) => wah(n, t + at, d, i === 3 ? 0.955 : 1, 0.1)); },
    arrive: (t) => { [41, 48, 53, 56].forEach((n, i) => note(hz(n), t + i * 0.05, 3.4, { vol: 0.09, attack: 0.03, out: sea, parts: [[1, 1, 'triangle'], [2.76, 0.12, 'sine']] })); },
    glug: (t) => { note(130, t, 0.2, { vol: 0.2, slide: 1.9, attack: 0.03, out: sea }); note(105, t + 0.22, 0.24, { vol: 0.16, slide: 2.1, attack: 0.03, out: sea }); },
    stretch: (t) => note(88, t, 0.5, { vol: 0.13, slide: 1.7, attack: 0.05, out: sea, parts: [[1, 1, 'triangle'], [1.5, 0.3, 'sawtooth']] })
  };
  const GAPS = { exhale: 0.8, inhale: 0.8, puff: 0.6, panic: 0.7, stretch: 1.2, glug: 2 };

  return {
    get on() { return on; },
    get meter() { return meter; },
    play(name) { if (on && ac.state === 'running' && often(name, GAPS[name] || 0.1)) sfx[name](ac.currentTime + 0.01); },
    // phones stop the sound for calls and alarms: the next touch or key brings it back
    wake() { if (on && ac.state !== 'running') ac.resume().catch(() => {}); },
    async toggle(want = !on) {
      if (want && !ac) build();
      on = want;
      if (on) { await ac.resume(); clearInterval(timer); timer = setInterval(schedule, 90); schedule(); }
      if (!ac) return;
      const t = ac.currentTime; master.gain.cancelScheduledValues(t); master.gain.setTargetAtTime(on ? 1.9 : 0, t, on ? 0.25 : 0.06);
      if (!on) { clearInterval(timer); setTimeout(() => { if (!on) ac.suspend(); }, 400); }
    },
    // called every frame: metres below the surface (negative = on the boat)
    update(m) {
      depth = Math.max(0, m);
      if (!on || !often('update', 0.1)) return;
      const t = ac.currentTime, sink = Math.min(1, depth / 500), under = m > 0.5;
      tone.frequency.setTargetAtTime(under ? 4200 - 3250 * sink ** 0.6 : 7500, t, 0.35);
      echo.gain.setTargetAtTime(0.06 + sink * 0.42, t, 0.5);
      wobbleAmt.gain.setTargetAtTime(sink * 26, t, 0.5);
      music.gain.setTargetAtTime(MUSIC_VOLUME * (1 - sink * 0.15), t, 0.5);
      rumble.gain.setTargetAtTime(under ? 0.35 + sink * 0.75 : 0, t, 0.5);
      waves.gain.setTargetAtTime(under ? 0.12 * Math.max(0, 1 - depth / 14) : 0.2, t, 0.4);
    }
  };
})();

document.addEventListener('visibilitychange', () => { if (Sound.on && document.hidden) { Sound.toggle(false); Sound.resumeLater = true; } else if (Sound.resumeLater && !document.hidden) { Sound.resumeLater = false; Sound.toggle(true); } });
