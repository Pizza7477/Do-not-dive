'use strict';
// ---------------------------------------------------------------
// DO NOT DIVE: you were told. Swim down, find nothing.
// Positions are in "units". 40 units = 1 metre. y grows downwards.
// ---------------------------------------------------------------

// ---- settings you can change ----
const METRE = 40;         
const SPEED = 330;        
const HURRY = 620;         
const END = 512;           
const FREE = 400;          
const CREATOR = '';        
const FISH_COUNT = 14;     

const INK = '#33272a';
const SIGN_FONT = '"Avenir Next Condensed", "Arial Narrow", "Roboto Condensed", system-ui, sans-serif';

const canvas = document.getElementById('sea');
const ctx = canvas.getContext('2d', { alpha: false });
const depthEl = document.getElementById('depth');
const hintEl = document.getElementById('hint');

// older phones cannot draw rounded boxes by themselves
if (!ctx.roundRect) CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r = 0) {
  this.moveTo(x + r, y); this.arcTo(x + w, y, x + w, y + h, r); this.arcTo(x + w, y + h, x, y + h, r);
  this.arcTo(x, y + h, x, y, r); this.arcTo(x, y, x + w, y, r); this.closePath();
};

// ---- small helpers ----
const { sin, cos, abs, min, max, PI, hypot, floor, atan2 } = Math;
const clamp = (v, a, b) => max(a, min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (rate, dt) => 1 - Math.exp(-rate * dt);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[floor(Math.random() * list.length)];
const mod = (a, n) => ((a % n) + n) % n;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash = (a, b = 0) => { const s = sin(a * 127.1 + b * 311.7) * 43758.5453; return s - floor(s); };
function noise(x, seed) {
  const i = floor(x), f = x - i, t = f * f * (3 - 2 * f);
  return lerp(hash(i, seed), hash(i + 1, seed), t);
}
const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// ---- the colour of the water at any depth (in metres) ----
const WATER = [[0, [124, 200, 222]], [40, [70, 156, 194]], [120, [40, 112, 158]], [260, [22, 70, 108]], [400, [12, 42, 70]], [520, [5, 20, 36]]];
function water(m) {
  for (let i = 1; i < WATER.length; i++) {
    if (m < WATER[i][0]) {
      const [d0, c0] = WATER[i - 1], [d1, c1] = WATER[i];
      return mix(c0, c1, clamp((m - d0) / (d1 - d0), 0, 1));
    }
  }
  return WATER[WATER.length - 1][1];
}

// ---- pictures: drawn once at the right size, then reused ----
const WIDTHS = {
  clownfish: 96, angelfish: 100, pufferfish: 96, turtle: 240, turtleFar: 240, turtleRear: 240, turtleNear: 240,
  shark: 540, seaweed: 62, coral: 120, boat: 620, cooler: 112, stick: 123, board: 123
};
const pics = {};
function loadPics() {
  const dpr = min(2, devicePixelRatio || 1);
  return Promise.all(Object.entries(ART).map(([name, { box, svg }]) => new Promise((done) => {
    const w = WIDTHS[name] || 78;              // diver parts are 78 units wide
    const k = w / box[2];
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      const q = k * dpr * 1.15;
      c.width = Math.ceil(box[2] * q); c.height = Math.ceil(box[3] * q);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      pics[name] = { c, box, w, h: box[3] * k };
      done();
    };
    img.onerror = done;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  })));
}

// ---- screen ----
let W = 0, H = 0, zoom = 1, dpr = 1, sharpness = 2;   // sharpness drops by itself on slow computers
function resize() {
  dpr = min(sharpness, devicePixelRatio || 1);
  canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  zoom = clamp(min(innerWidth / 900, innerHeight / 760), 0.55, 1.15);
  W = innerWidth / zoom; H = innerHeight / zoom;   // size of the view, in units
}
addEventListener('resize', resize);

// ---- controls ----
const keys = new Set();
const KEYMAP = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ShiftLeft: 'fast', ShiftRight: 'fast', Space: 'down' };
addEventListener('keydown', (e) => { if (state === 'menu') return; const k = KEYMAP[e.code]; if (k && !e.metaKey && !e.ctrlKey && !e.altKey) { keys.add(k); e.preventDefault(); } });
addEventListener('keyup', (e) => {
  if (e.key === 'Meta') keys.clear();        // a Mac does not report keys let go while Cmd is down
  const k = KEYMAP[e.code]; if (k) keys.delete(k);
});
addEventListener('blur', () => { keys.clear(); pointer = null; });
let pointer = null, wheel = 0;
canvas.addEventListener('pointerdown', (e) => {
  if (pointer) return;                       // the first finger steers, extra fingers are ignored
  pointer = { id: e.pointerId, x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); canvas.focus();
});
canvas.addEventListener('pointermove', (e) => { if (pointer?.id === e.pointerId) pointer = e.buttons ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null; });
for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, (e) => { if (pointer?.id === e.pointerId) pointer = null; });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (state !== 'menu') wheel = clamp(wheel + e.deltaY * 0.012, -1.6, 1.6); }, { passive: false });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
hintEl.textContent = matchMedia('(pointer: coarse)').matches
  ? 'Touch and hold below him to swim down.'
  : 'Hold the down arrow to dive, or hold the mouse below him. Shift to hurry.';

// ---- the diver ----
const startMetres = Number(new URLSearchParams(location.search).get('m')) || 0;  // index.html?m=300 starts at 300 m
const me = { x: 0, y: clamp(startMetres, 0, END - 6) * METRE + 14, vx: 0, vy: 0, face: 1, flip: 1, rot: 0.06, kick: 0, idle: 0, watch: 0, current: 0, currentDir: 1, blink: 3 };
const HOME = 40;           // the middle of the world, just beside the rope
const DECK = { x: 92, y: -176 };             // where he stands on the boat
let state = startMetres ? 'play' : 'menu';   // menu -> jump -> play
let jump = 0, splashed = false, obeyUntil = 0;
if (state === 'menu') Object.assign(me, DECK, { rot: 0 });
const cam = { x: 0, y: state === 'menu' ? -130 : me.y - 40 };
let time = 0;
const depthOf = (y) => y / METRE;

function moveDiver(dt) {
  let ax = (keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0);
  let ay = (keys.has('down') ? 1 : 0) - (keys.has('up') ? 1 : 0);
  if (pointer) {
    const dx = pointer.x / zoom - W / 2 + cam.x - me.x, dy = pointer.y / zoom - H / 2 + cam.y - me.y;
    const d = hypot(dx, dy);
    if (d > 24) { const s = min(1, d / 150); ax += dx / d * s; ay += dy / d * s; }
  }
  if (abs(wheel) > 0.03) ay += wheel;
  wheel *= Math.exp(-4 * dt);
  const len = hypot(ax, ay);
  if (len > 1) { ax /= len; ay /= len; }
  const top = keys.has('fast') || abs(wheel) > 1.2 ? HURRY : SPEED;
  const k = ease(2.6, dt);
  // the only way is down: left to himself he drifts back beside the rope...
  const off = me.x - HOME, steering = abs(ax) > 0.2;
  const drift = !steering && abs(off) > 90 ? clamp(-off * 0.5, -100, 100) : 0;
  me.vx += (ax * top + drift - me.vx) * k;
  // ...and if he strays too far, a current carries him back
  const past = max(0, abs(off) - FREE);
  me.vx -= Math.sign(off) * past * 7 * dt;
  me.current += (min(1, past / 130) - me.current) * ease(4, dt); me.currentDir = -Math.sign(off);
  me.vy += (ay * top - me.vy) * k;

  // the tape at the bottom stretches, then wins
  const over = me.y - (END - 1.5) * METRE;
  if (over > 0 && ay > 0.3) Sound.play('stretch');
  if (over > 0) me.vy -= over * 9 * dt * (1 + over / 60);
  me.x += me.vx * dt; me.y += me.vy * dt;
  if (me.y < 14) { me.y = 14; me.vy = max(0, me.vy); }

  const speed = hypot(me.vx, me.vy);
  if (abs(me.vx) > 30) me.face = Math.sign(me.vx);
  me.flip += (me.face - me.flip) * ease(9, dt);
  // point the body where he is going; hang upright when still
  const a = atan2(me.vy + ay * 70, abs(me.vx + ax * 70)) + PI / 2;
  const target = lerp(0.06 + sin(time * 0.9) * 0.05, min(a, 2.55), smooth(30, 190, max(speed, len * 170)));
  me.rot += (target - me.rot) * ease(4.5, dt);
  me.kick += dt * (1.6 + speed / 48);
  me.idle = len > 0.05 ? 0 : me.idle + dt;
  // left alone for long enough, he checks his watch
  const looking = me.idle > 5 && mod(me.idle - 5, 11) < 3.2 ? 1 : 0;
  me.watch += (looking - me.watch) * ease(4, dt);
}

// The near arm has an elbow. `reach` goes from 0 (hanging) to 1 (hand at `hand`).
const SHOULDER = [212, 245], ELBOW = [222, 352], PALM = [232, 482];
function bentArm(g, kind, swing, reach, hand) {
  const p = pics[kind + 'armN']; if (!p) return;
  let up = swing, fore = swing;
  if (reach > 0.01) {
    const a = hypot(ELBOW[0] - SHOULDER[0], ELBOW[1] - SHOULDER[1]), b = hypot(PALM[0] - ELBOW[0], PALM[1] - ELBOW[1]);
    const dx = hand[0] - SHOULDER[0], dy = hand[1] - SHOULDER[1], d = clamp(hypot(dx, dy), abs(a - b) + 2, a + b - 2);
    const u = atan2(dy, dx) + Math.acos(clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1));   // elbow stays low and in front
    const f = atan2(SHOULDER[1] + sin(atan2(dy, dx)) * d - (SHOULDER[1] + sin(u) * a), SHOULDER[0] + cos(atan2(dy, dx)) * d - (SHOULDER[0] + cos(u) * a));
    let fa = f - atan2(PALM[1] - ELBOW[1], PALM[0] - ELBOW[0]); while (fa > 0.3) fa -= PI * 2;
    up += (u - atan2(ELBOW[1] - SHOULDER[1], ELBOW[0] - SHOULDER[0])) * reach; fore += fa * reach;
  }
  const img = () => g.drawImage(p.c, p.box[0], p.box[1], p.box[2], p.box[3]);
  g.save(); g.translate(...SHOULDER); g.rotate(up); g.translate(-SHOULDER[0], -SHOULDER[1]);
  if (reach <= 0.01) { img(); g.restore(); return; }
  g.save(); g.beginPath(); g.rect(60, 0, 380, ELBOW[1]); g.clip(); img(); g.restore();
  g.fillStyle = kind === 'd1' ? '#3d5468' : '#575d49'; g.beginPath(); g.arc(ELBOW[0] - 4, ELBOW[1], 21, 0, 7); g.fill();
  g.translate(...ELBOW); g.rotate(fore - up); g.translate(-ELBOW[0], -ELBOW[1]);
  g.beginPath(); g.rect(60, ELBOW[1], 380, 300); g.clip(); img(); g.restore();
}

function drawDiver(g, kind, d) {
  const s = 210 / 1000, speed = d.speed;
  const part = (n, px, py, ang, sx = 1) => {
    const p = pics[kind + n]; if (!p) return;
    g.save(); g.translate(px, py); g.rotate(ang); g.scale(sx, 1); g.translate(-px, -py);
    g.drawImage(p.c, p.box[0], p.box[1], p.box[2], p.box[3]); g.restore();
  };
  const amp = 0.09 + 0.24 * min(1, speed / 300), k = sin(d.kick);
  g.save();
  g.translate(d.x, d.y);
  g.scale(abs(d.flip) < 0.12 ? 0.12 * (Math.sign(d.flip) || 1) : d.flip, 1);
  g.rotate(d.rot);
  g.scale(s, s); g.translate(-262, -430);
  part('armF', 312, 245, -k * amp * 0.5);
  part('legF', 285, 490, -k * amp - 0.05);
  part('legN', 248, 490, k * amp);
  part('body', 0, 0, 0);
  part(d.shut ? 'headShut' : 'head', 268, 200, clamp(-d.rot * 0.22, -0.36, 0.1) + d.nod, d.headX);
  bentArm(g, kind, k * amp * 0.4 * (1 - d.arm), d.arm, d.hand);
  g.restore();
}

// ---- bubbles stay in the water where they were breathed out ----
const bubbles = [];
let breath = 0;
function updateBubbles(dt) {
  const before = breath;
  breath += dt * (1 + hypot(me.vx, me.vy) / 400);
  if (before < 1.2 && breath >= 1.2 && me.y > 60) Sound.play('inhale');
  if (breath > 2.3 && me.y > 60) {
    breath = 0; Sound.play('exhale');
    const n = 4 + floor(Math.random() * 4);
    for (let i = 0; i < n; i++) addBubble(...mouth(me), i * 0.09);
  }
  for (let i = bubbles.length - 1; i >= 0; i--) {
    const b = bubbles[i];
    if ((b.wait -= dt) > 0) continue;
    b.y -= (55 + b.r * 9) * dt; b.x += sin(time * 4 + b.p) * 14 * dt; b.r += dt * 0.35; b.life -= dt;
    if (b.life < 0 || b.y < 6) bubbles.splice(i, 1);
  }
}
function mouth(d) {
  const ox = 13 * d.flip, oy = -53;
  const a = d.rot * Math.sign(d.flip || 1);
  return [d.x + ox * cos(a) - oy * sin(a), d.y + ox * sin(a) + oy * cos(a)];
}
function addBubble(x, y, wait = 0) {
  if (bubbles.length < 140) bubbles.push({ x: x + rand(-4, 4), y, r: rand(1.8, 5.5), p: rand(0, 7), life: rand(6, 11), wait });
}
function drawBubbles() {
  ctx.lineWidth = 1.4;
  for (const b of bubbles) {
    if (b.wait > 0) continue;
    const a = min(1, b.life / 2) * 0.7;
    ctx.strokeStyle = `rgba(225,243,246,${a})`; ctx.fillStyle = `rgba(225,243,246,${a * 0.16})`;
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, 7); ctx.fill(); ctx.stroke();
  }
}

// ---- animals. They live in the sea, not on your screen. ----
// A picture is cut into thin strips so the body can ripple as it swims.
function drawFish(name, x, y, dir, o = {}) {
  const p = pics[name]; if (!p) return;
  const size = o.size || 1, w = p.w * size, h = p.h * size, n = 26;
  const amp = (o.amp ?? 0.035) * w, t = o.t || 0;
  ctx.save(); ctx.translate(x, y); ctx.scale(dir, 1); ctx.rotate(o.tilt || 0);
  for (let i = 0; i < n; i++) {
    const u = i / n, tail = o.tailRight ? u : 1 - u;
    const dy = sin(t - tail * 3.4) * amp * tail * tail;
    ctx.drawImage(p.c, u * p.c.width, 0, p.c.width / n, p.c.height, -w / 2 + u * w, -h / 2 + dy, w / n + 0.8, h);
  }
  ctx.restore();
}
function drawTurtle(a) {
  const p = pics.turtle; if (!p) return;
  const s = p.w / p.box[2] * a.size, f = sin(a.t * 0.45);
  ctx.save(); ctx.translate(a.x, a.y + f * 4); ctx.scale(a.look, 1); ctx.rotate(a.tilt); ctx.scale(s, s); ctx.translate(-285, -195);
  const part = (n, px, py, r) => { const q = pics[n]; ctx.save(); ctx.translate(px, py); ctx.rotate(r); ctx.translate(-px, -py); ctx.drawImage(q.c, q.box[0], q.box[1], q.box[2], q.box[3]); ctx.restore(); };
  part('turtleFar', 398, 212, f * 0.45); part('turtleRear', 156, 212, -f * 0.18);
  part('turtle', 0, 0, 0); part('turtleNear', 352, 218, f * 0.5 + 0.1);
  ctx.restore();
}
function drawJelly(a) {
  const pulse = sin(a.t * 0.5), r = 34 * a.size, w = r * (1 + pulse * 0.13), h = r * (0.95 - pulse * 0.12);
  ctx.save(); ctx.translate(a.x, a.y);
  const glow = ctx.createRadialGradient(0, 0, 4, 0, 0, r * 2.6);
  glow.addColorStop(0, 'rgba(186,206,214,.26)'); glow.addColorStop(1, 'rgba(186,206,214,0)');
  ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, r * 2.6, 0, 7); ctx.fill();
  ctx.lineCap = 'round';
  for (let i = 0; i < 7; i++) {
    const x0 = (i / 6 - 0.5) * w * 1.6, L = r * (i % 2 ? 2.6 : 3.5);
    ctx.beginPath(); ctx.moveTo(x0, h * 0.2);
    for (let q = 1; q <= 7; q++) ctx.lineTo(x0 * (1 - q * 0.03) + sin(a.t * 0.5 - q * 0.7 + i) * q * 1.9, h * 0.2 + L * q / 7);
    ctx.strokeStyle = i % 2 ? 'rgba(201,186,192,.55)' : 'rgba(170,192,202,.6)'; ctx.lineWidth = i % 2 ? 4 : 2; ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(-w, h * 0.25); ctx.bezierCurveTo(-w * 1.05, -h * 1.25, w * 1.05, -h * 1.25, w, h * 0.25);
  for (let i = 5; i > 0; i--) ctx.quadraticCurveTo(w * ((i - 0.5) / 5 * 2 - 1), h * 0.5, w * ((i - 1) / 5 * 2 - 1), h * 0.25);
  ctx.closePath(); ctx.fillStyle = 'rgba(150,172,186,.72)'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.stroke();
  for (const e of [-1, 1]) {   // even the jellyfish is tired
    ctx.fillStyle = '#ddd3b8'; ctx.beginPath(); ctx.arc(e * r * 0.27, -h * 0.12, r * 0.13, 0, PI); ctx.fill();
    ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(e * r * 0.27, -h * 0.1, r * 0.07, 0, PI); ctx.fill();
    ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(e * r * 0.27 - r * 0.16, -h * 0.12); ctx.lineTo(e * r * 0.27 + r * 0.16, -h * 0.12); ctx.stroke();
  }
  ctx.restore();
}
function drawSchool(a) {
  ctx.fillStyle = 'rgba(196,214,216,.8)';
  for (const f of a.fish) {
    const x = a.x + f.x * a.spread, y = a.y + f.y * a.spread + sin(a.t * 0.5 + f.p) * 5, s = 9 * f.s;
    ctx.beginPath(); ctx.ellipse(x, y, s, s * 0.34, 0, 0, 7);
    ctx.moveTo(x - a.dir * s * 0.8, y); ctx.lineTo(x - a.dir * s * 1.6, y - s * 0.45); ctx.lineTo(x - a.dir * s * 1.6, y + s * 0.45); ctx.fill();
  }
}

const KINDS = {
  clownfish: { from: 0, to: 420, odds: 4, speed: [45, 85], shy: 1 },
  angelfish: { from: 0, to: 512, odds: 4, speed: [35, 65], shy: 1 },
  pufferfish: { from: 15, to: 512, odds: 3, speed: [28, 48], shy: 0 },   // swims backwards. Leave it alone.
  turtle: { from: 5, to: 340, odds: 2, speed: [45, 65], shy: 0, max: 2 },
  school: { from: 5, to: 330, odds: 2, speed: [60, 95], shy: 0, max: 2 },
  shark: { from: 70, to: 512, odds: 1.4, speed: [70, 95], shy: 0, max: 1 },
  jelly: { from: 190, to: 512, odds: 5, speed: [6, 14], shy: 0, max: 5 }
};
const animals = [];
function addAnimal(anywhere) {
  const names = Object.keys(KINDS), size = rand(0.75, 1.2);
  let x, y;
  if (anywhere) { x = cam.x + rand(-1, 1) * W * 0.6; y = cam.y + rand(-0.6, 1) * H * 0.8; }
  else if (abs(me.vy) > 120 && Math.random() < 0.8) {       // arrive from where you are heading
    x = me.x + rand(-1, 1) * W * 0.65; y = cam.y + Math.sign(me.vy) * (H / 2 + rand(130, 520));
  } else { x = cam.x + pick([-1, 1]) * (W / 2 + rand(300, 600)); y = cam.y + rand(-0.55, 0.65) * H; }
  if (y < 130 || y > (END - 8) * METRE) return;
  const m = depthOf(y);
  const list = names.filter((n) => m >= KINDS[n].from && m <= KINDS[n].to && animals.filter((a) => a.kind === n).length < (KINDS[n].max || 5));
  if (!list.length) return;
  let roll = Math.random() * list.reduce((s, n) => s + KINDS[n].odds, 0), kind = list[0];
  for (const n of list) { if ((roll -= KINDS[n].odds) <= 0) { kind = n; break; } }
  if (anywhere && kind === 'shark') return;
  if (animals.some((a) => hypot(a.x - x, a.y - y) < 190)) return;
  const dir = pick([-1, 1]);
  const a = { kind, x, y, home: y, dir, look: dir, vx: 0, vy: 0, size, speed: rand(...KINDS[kind].speed), t: rand(0, 9), p: rand(0, 9), tilt: 0, puff: 0, turn: rand(6, 20) };
  if (kind === 'shark') a.size = rand(0.9, 1.1);
  if (kind === 'school') { a.spread = 1; a.fish = Array.from({ length: 22 }, () => ({ x: rand(-110, 110), y: rand(-42, 42), s: rand(0.7, 1.2), p: rand(0, 7) })); }
  animals.push(a);
}
function updateAnimals(dt) {
  if (animals.length < FISH_COUNT && Math.random() < dt * 5) addAnimal(false);
  for (let i = animals.length - 1; i >= 0; i--) {
    const a = animals[i], k = KINDS[a.kind];
    if (abs(a.x - cam.x) > W / 2 + 1000 || abs(a.y - cam.y) > H / 2 + 800) { animals.splice(i, 1); continue; }
    const dx = a.x - me.x, dy = a.y - me.y, d = hypot(dx, dy) || 1;
    let vx = a.dir * a.speed, vy = sin(time * 0.6 + a.p) * 12 + (a.home - a.y) * 0.15;
    if (k.shy && d < 150) { const f = (1 - d / 150) * 330; vx += dx / d * f; vy += dy / d * f; if (abs(dx) > 20) a.dir = Math.sign(dx); }
    if (a.kind === 'jelly') { vx = sin(time * 0.2 + a.p) * 10; vy = -8 - max(0, sin(a.t * 0.5)) * 22; }
    if (a.kind === 'school') a.spread += ((d < 190 ? 2 : 1) - a.spread) * ease(d < 190 ? 5 : 1, dt);
    if (a.kind === 'pufferfish' && d < 130 && !a.scared) Sound.play('puff');
    a.scared = d < 130 || (a.scared && d < 170);
    if (a.kind === 'pufferfish') a.puff += ((d < 130 ? 1 : 0) - a.puff) * ease(d < 130 ? 7 : 1.2, dt);
    if ((a.turn -= dt) < 0) { a.turn = rand(9, 24); if (a.kind !== 'shark') a.dir *= -1; }
    a.vx += (vx - a.vx) * ease(2.5, dt); a.vy += (vy - a.vy) * ease(2.5, dt);
    a.x += a.vx * dt; a.y = max(90, a.y + a.vy * dt);
    a.look += (a.dir - a.look) * ease(6, dt);
    a.tilt += (clamp(a.vy / 260, -0.4, 0.4) - a.tilt) * ease(4, dt);
    a.t += dt * (3.5 + hypot(a.vx, a.vy) / 16);
  }
}
const thick = (v) => abs(v) < 0.15 ? 0.15 * (Math.sign(v) || 1) : v;
function drawAnimal(a) {
  if (a.kind === 'turtle') return drawTurtle({ ...a, look: thick(a.look) });
  if (a.kind === 'jelly') return drawJelly(a);
  if (a.kind === 'school') return drawSchool(a);
  if (a.kind === 'pufferfish') return drawFish('pufferfish', a.x, a.y, thick(a.look), { size: a.size * (0.85 + a.puff * 0.6), t: a.t, amp: 0.02, tilt: a.tilt, tailRight: true });
  drawFish(a.kind, a.x, a.y, thick(a.look), { size: a.size, t: a.t * (a.kind === 'shark' ? 0.5 : 1), tilt: a.tilt, amp: a.kind === 'shark' ? 0.028 : 0.04 });
}

// ---- painted signs ----
function board(x, y, w, h, lines, o = {}) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(o.tilt || 0);
  ctx.fillStyle = o.fill || '#cdbb95'; ctx.strokeStyle = INK; ctx.lineWidth = 5; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.roundRect(-w / 2, -h / 2, w, h, o.round ?? 3); ctx.fill(); ctx.stroke();
  if (!o.plain) {
    ctx.strokeStyle = 'rgba(80,55,38,.16)'; ctx.lineWidth = 2;
    for (let q = 1; q < h / 32; q++) { ctx.beginPath(); ctx.moveTo(-w / 2 + 5, -h / 2 + q * 32); ctx.lineTo(w / 2 - 5, -h / 2 + q * 32 + 2); ctx.stroke(); }
  }
  ctx.fillStyle = o.ink || '#3a2a28'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const total = lines.reduce((s, l) => s + l[1] * 1.16, 0);
  let ty = -total / 2;
  for (const [text, size] of lines) {
    ctx.font = `700 ${size}px ${SIGN_FONT}`;
    ctx.fillText(text, 0, ty + size * 0.6, w - 18); ty += size * 1.16;
  }
  ctx.restore();
}

// ---- things that happen on the way down. Each waits at its own depth. ----
const events = [
  { at: 75, sound: 'ding', make: () => ({ x: me.x + side() * min(210, W * 0.27), y: 75 * METRE, r: 0.3,
    update(dt) { this.y += 26 * dt; this.r = sin(time * 0.5) * 0.45; this.x += sin(time * 0.7) * 9 * dt; }, draw: drawPhone }) },
  { at: 100, sound: 'fanfare', make: () => ({ x: me.x + 150, y: 100 * METRE + 40, going: true, t: 0, passed: false,
    update(dt) {      // timed so the banner is in front of you when you get there, however fast you swim
      const left = this.y - me.y;
      if (left < 60) this.passed = true;
      const goal = me.x - 480 + max(0, left) * 0.7;
      const v = this.passed ? 75 : clamp((this.x - goal) * 3, 12, 420);
      this.x -= v * dt; this.t += dt * (6 + v / 30);
    }, draw: drawBanner }) },
  { at: 150, make: () => helpFish() },
  { at: 250, make: () => ({ x: me.x + side() * min(330, W * 0.3), y: 250 * METRE, draw: drawBillboard }) },
  { at: 300, make: () => otherDiver() },
  { at: 400, sound: 'glug', make: () => ({ x: me.x + side() * min(260, W * 0.24), y: 400 * METRE, draw: drawCooler }) },
  { at: 500, sound: 'arrive', make: () => ({ x: me.x, y: 500 * METRE, draw: drawGantry }) }
];
const things = [];
const side = () => pick([-1, 1]);
function updateThings(dt) {
  for (const e of events) {
    if (!e.done && cam.y + H / 2 + 420 > e.at * METRE) {
      e.done = true;
      if (depthOf(me.y) < e.at + 12) things.push(e.make());
    }
  }
  for (const e of events) if (e.sound && !e.heard && depthOf(me.y) > e.at - 5) { e.heard = true; if (depthOf(me.y) < e.at + 12) Sound.play(e.sound); }
  for (let i = things.length - 1; i >= 0; i--) { things[i].update?.(dt); if (things[i].gone) things.splice(i, 1); }
}

function drawPhone() {
  ctx.save(); ctx.translate(this.x, this.y); ctx.rotate(this.r);
  const g = ctx.createRadialGradient(0, 0, 10, 0, 0, 150);
  g.addColorStop(0, 'rgba(205,228,232,.35)'); g.addColorStop(1, 'rgba(205,228,232,0)');
  ctx.fillStyle = g; ctx.fillRect(-150, -150, 300, 300);
  ctx.fillStyle = '#22262c'; ctx.strokeStyle = INK; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.roundRect(-46, -86, 92, 172, 13); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#e6e8df'; ctx.beginPath(); ctx.roundRect(-39, -74, 78, 148, 6); ctx.fill();
  ctx.fillStyle = '#2b3138'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `600 12px ${SIGN_FONT}`; ctx.fillText('Screen time', 0, -54);
  ctx.font = `800 20px ${SIGN_FONT}`; ctx.fillText('9h 41m', 0, -32);
  ctx.fillStyle = '#9c564a'; [14, 22, 19, 31, 27, 38, 46].forEach((h, i) => ctx.fillRect(-31 + i * 9, 34 - h, 6, h));
  ctx.fillStyle = '#2b3138'; ctx.font = `700 11px ${SIGN_FONT}`; ctx.fillText('Embarrassing.', 0, 54);
  ctx.restore();
}

function drawBanner() {
  if (!this.going) return;
  const { x, y, t } = this, L = 760, x0 = x + 170, wave = (u) => sin(t * 0.35 - u * 7) * 11 * (0.3 + u);
  ctx.strokeStyle = '#6b5a48'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x + 70, y); ctx.lineTo(x0, y - 28 + wave(0)); ctx.moveTo(x + 70, y); ctx.lineTo(x0, y + 28 + wave(0)); ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i <= 30; i++) ctx.lineTo(x0 + i / 30 * L, y - 31 + wave(i / 30));
  ctx.lineTo(x0 + L - 28, y + wave(1));
  for (let i = 30; i >= 0; i--) ctx.lineTo(x0 + i / 30 * L, y + 31 + wave(i / 30));
  ctx.closePath(); ctx.fillStyle = '#ded3b6'; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 5; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.fillStyle = '#8a463b'; ctx.font = `800 31px ${SIGN_FONT}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const text = 'CONGRATULATIONS! 100 METRES FOR NO REASON', full = ctx.measureText(text).width, k = min(1, (L - 74) / full);
  let tx = 0;
  for (const ch of text) { const u = (22 + tx * k) / L; ctx.save(); ctx.translate(x0 + 22 + tx * k, y + 2 + wave(u)); ctx.scale(k, 1); ctx.fillText(ch, 0, 0); ctx.restore(); tx += ctx.measureText(ch).width; }
  drawTurtle({ x, y, t, look: -1, tilt: 0, size: 0.8 });
}

// a fish in some kind of trouble. It comes past, comes back, and is gone.
const faster = (v) => max(v, hypot(me.vx, me.vy) * 1.25 + 40);   // always a bit quicker than you
function helpFish() {
  const s = side();
  return {
    x: me.x + s * (W / 2 + 160), y: 150 * METRE, vx: 0, vy: 0, dir: -s, look: -s, t: 0, step: 0, clock: 0, front: true,
    update(dt) {
      if (this.step === 0 && depthOf(me.y) < 143) return;
      this.clock += dt;
      const goals = [[-s * 200, 150], [s * 220, -170], [-s * 170, 190], [-s * (W / 2 + 900), 420]];
      const g = goals[this.step], tx = me.x + g[0], ty = me.y + g[1];
      const dx = tx - this.x, dy = ty - this.y, d = hypot(dx, dy) || 1;
      const v = this.step === 3 ? faster(560) : faster(330);
      this.vx += (dx / d * v - this.vx) * ease(2.4, dt); this.vy += (dy / d * v - this.vy) * ease(2.4, dt);
      this.x += this.vx * dt; this.y += this.vy * dt + sin(time * 13) * 0.9;
      if (abs(this.vx) > 40) this.dir = Math.sign(this.vx);
      this.look += (this.dir - this.look) * ease(10, dt); this.t += dt * 24;
      if (this.step < 3 && (d < 60 || this.clock > 5)) { this.step++; this.clock = 0; }
      if (this.step === 3 && this.clock > 0.5 && abs(this.x - cam.x) > W / 2 + 260) this.gone = true;
      if (Math.random() < dt * 7) addBubble(this.x + this.dir * 40, this.y);
      if (abs(this.x - cam.x) < W / 2 && abs(this.y - cam.y) < H / 2 && Math.random() < dt * 1.6) Sound.play('panic');
    },
    draw() {
      const z = 1.25, k = 96 / 550 * z, l = thick(this.look), wob = sin(this.t * 0.7) * 0.08;
      drawFish('clownfish', this.x, this.y, l, { size: z, t: this.t, amp: 0.06, tilt: wob });
      const p = pics.stick, b = pics.board;
      ctx.save(); ctx.translate(this.x, this.y); ctx.scale(l, 1); ctx.rotate(wob); ctx.scale(k, k); ctx.translate(-293, -211);
      ctx.drawImage(p.c, p.box[0], p.box[1], p.box[2], p.box[3]); ctx.restore();
      // the sign itself never turns into a mirror image
      ctx.save(); ctx.translate(this.x + (616 - 293) * k * l, this.y + (84 - 211) * k); ctx.rotate(wob); ctx.scale(k * 1.35, k * 1.35); ctx.translate(-616, -84);
      ctx.drawImage(b.c, b.box[0], b.box[1], b.box[2], b.box[3]); ctx.restore();
    }
  };
}

function drawRock(x, y, w, h, seed) {
  ctx.beginPath(); ctx.moveTo(x - w / 2, y);
  for (let i = 1; i < 8; i++) ctx.lineTo(x - w / 2 + w * i / 8, y - 5 + hash(i, seed) * 9);
  ctx.lineTo(x + w / 2, y);
  for (let i = 1; i <= 7; i++) ctx.lineTo(x + w / 2 * (1 - i / 7.4) + (hash(i, seed + 3) - 0.5) * 34, y + h * i / 7);
  for (let i = 6; i > 0; i--) ctx.lineTo(x - w / 2 * (1 - i / 7.4) + (hash(i, seed + 5) - 0.5) * 34, y + h * i / 7);
  ctx.closePath(); const g = ctx.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, '#6f6a62'); g.addColorStop(1, '#383a42');
  ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 6; ctx.lineJoin = 'round'; ctx.stroke();
}
function plant(name, x, y, size, phase) {
  const p = pics[name]; if (!p) return;
  const w = p.w * size, h = p.h * size;
  ctx.save(); ctx.translate(x, y); ctx.rotate(name === 'seaweed' ? sin(time * 0.8 + phase) * 0.09 : 0); ctx.drawImage(p.c, -w / 2, -h, w, h); ctx.restore();
}

function drawBillboard() {
  const { x, y } = this;
  plant('seaweed', x - 150, y + 190, 1, 1);
  ctx.fillStyle = '#4b4a4c'; ctx.strokeStyle = INK; ctx.lineWidth = 5;
  for (const p of [-90, 90]) { ctx.beginPath(); ctx.rect(x + p - 8, y + 60, 16, 140); ctx.fill(); ctx.stroke(); }
  drawRock(x, y + 186, 400, 230, 21);
  board(x, y, 400, 160, [['SOMEWHERE, SOMEONE', 30], ['IS MAKING BETTER', 30], ['LIFE DECISIONS THAN YOU', 30]], { fill: '#d9cfb3', plain: true });
  for (let i = 0; i < 4; i++) {
    const lx = x - 150 + i * 100, on = i === 2 ? (sin(time * 17) + sin(time * 5.3) > 0.5 ? 1 : 0.12) : 1;
    ctx.fillStyle = '#4b4a4c'; ctx.fillRect(lx - 3, y - 104, 6, 26); ctx.beginPath(); ctx.arc(lx, y - 104, 10, 0, PI, true); ctx.fill();
    const g = ctx.createRadialGradient(lx, y - 96, 4, lx, y - 60, 110); g.addColorStop(0, `rgba(255,226,160,${0.5 * on})`); g.addColorStop(1, 'rgba(255,226,160,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(lx - 8, y - 100); ctx.lineTo(lx + 8, y - 100); ctx.lineTo(lx + 66, y + 60); ctx.lineTo(lx - 66, y + 60); ctx.fill();
  }
}

function drawCooler() {
  const { x, y } = this, p = pics.cooler;
  drawRock(x, y + 112, 440, 210, 8);
  plant('coral', x - 165, y + 118, 0.8, 0);
  ctx.drawImage(p.c, x - p.w / 2, y - p.h / 2, p.w, p.h);
  const b = mod(time * 0.5, 1); ctx.strokeStyle = 'rgba(240,250,250,.7)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(x + 12, y - 62 - b * 38, 2 + b * 4, 0, 7); ctx.stroke();
  ctx.fillStyle = '#6b5a48'; ctx.strokeStyle = INK; ctx.lineWidth = 4; ctx.beginPath(); ctx.rect(x + 134, y + 20, 11, 98); ctx.fill(); ctx.stroke();
  board(x + 140, y - 8, 158, 84, [['PLEASE REMEMBER', 19], ['TO HYDRATE', 19], ['(not you, fish)', 15]], { tilt: 0.03 });
  // colleagues
  drawFish('clownfish', x - 100, y - 30 + sin(time * 1.1) * 6, 1, { t: time * 5, amp: 0.03 });
  drawFish('angelfish', x - 158, y + 34 + sin(time * 0.9 + 2) * 6, 1, { t: time * 5, amp: 0.03, size: 0.9 });
}

function drawGantry() {
  const { x, y } = this, w = min(600, W * 0.88);
  ctx.strokeStyle = '#3b4046'; ctx.lineWidth = 6; ctx.setLineDash([13, 7]);
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(x + s * w * 0.4, y - 90); ctx.lineTo(x + s * w * 0.4, y - 1900); ctx.stroke(); }
  ctx.setLineDash([]);
  board(x, y, w, 190, [['YOU HAVE OFFICIALLY ENTERED', w * 0.06], ['THE POINTLESS ZONE', w * 0.1]], { fill: '#2c4f6b', ink: '#e9e6da', plain: true, round: 14 });
  ctx.strokeStyle = '#e9e6da'; ctx.lineWidth = 4; ctx.beginPath(); ctx.roundRect(x - w / 2 + 11, y - 84, w - 22, 168, 9); ctx.stroke();
}

// the other diver: swims up, looks you over, sighs, shakes his head in shame, covers his face, leaves
function otherDiver() {
  const s = side();
  const ACTS = { stare: [1.1, 'inspect'], inspect: [1.5, 'shake'], shake: [3.2, 'facepalm'], facepalm: [2.1, 'last'], last: [0.7, 'leave'] };
  return {
    x: me.x + s * (W / 2 + 320), y: 300 * METRE + 160, vx: 0, vy: 0, flip: -s, face: -s, rot: 1.4, kick: 0, arm: 0, hand: [318, 128], nod: 0, headX: 1, shut: false, speed: 0, step: 'wait', clock: 0,
    update(dt) {
      const next = (n) => { this.step = n; this.clock = 0; };
      this.clock += dt;
      if (this.step === 'wait') { if (depthOf(me.y) > 291) next('come'); return; }
      const c = this.clock, act = ACTS[this.step];
      let tx = me.x + s * min(150, W * 0.24), ty = me.y - 6, top = faster(520) + 60;
      if (this.step === 'come') { if (hypot(tx - this.x, ty - this.y) < 60) next('stare'); }
      else if (act) { if (c > act[0]) { next(act[1]); if (act[1] === 'facepalm') Sound.play('facepalm'); if (act[1] === 'shake') Sound.play('sigh'); if (act[1] === 'shake') for (let i = 0; i < 16; i++) addBubble(...mouth(this), i * 0.05); } }   // a long sigh
      else {
        tx = this.x + s * 900; ty = this.y - 420; top = faster(560);
        if (abs(this.x - cam.x) > W / 2 + 300 || abs(this.y - cam.y) > H / 2 + 400) { this.gone = true; return; }
      }
      const dx = tx - this.x, dy = ty - this.y, d = hypot(dx, dy) || 1, v = min(top, d * 2.6 + (this.step === 'leave' ? 0 : hypot(me.vx, me.vy)) * min(1, d / 60));
      this.vx += (dx / d * v - this.vx) * ease(3.4, dt); this.vy += (dy / d * v - this.vy) * ease(3.4, dt);
      this.x += this.vx * dt; this.y += this.vy * dt;
      this.speed = hypot(this.vx, this.vy); this.kick += dt * (1.6 + this.speed / 48);
      this.face = this.step === 'leave' ? s : -s;
      this.flip += (this.face - this.flip) * ease(6, dt);

      let nod = 0, turn = 0, slump = 0.03, arm = 0;
      if (this.step === 'inspect') nod = 0.3 * sin(c / 1.5 * PI);                        // looks you up and down
      if (this.step === 'shake') { turn = sin(c * 4.6) * smooth(0, 0.4, c) * smooth(3.2, 2.7, c); nod = 0.3; slump = 0.2; }
      if (this.step === 'facepalm') { arm = 1; nod = 0.3; slump = 0.24; turn = c > 0.7 ? sin((c - 0.7) * 5) * 0.4 : 0; }
      if (this.step === 'last') nod = 0.05;
      this.shut = this.step === 'shake' || this.step === 'facepalm';
      this.nod += (nod + turn * 0.13 - this.nod) * ease(9, dt);
      this.headX += (1 - abs(turn) * 0.5 - this.headX) * ease(16, dt);
      this.arm += (arm - this.arm) * ease(6, dt);
      const swim = lerp(slump, atan2(this.vy, abs(this.vx)) + PI / 2, smooth(30, 200, this.speed));
      const want = act ? lerp(slump, min(swim, 2.2), smooth(200, 340, this.speed)) : swim;
      this.rot += (want - this.rot) * ease(4.5, dt);
      if (Math.random() < dt * 1.6) addBubble(...mouth(this));
    },
    draw() { drawDiver(ctx, 'd2', this); }
  };
}

// ---- scenery ----
// rock walls rising out of the dark. Far ones move slower, so the sea has depth.
function drawPillars(p, gap, seed, half, tint, detail) {
  const cx = cam.x * p, cy = cam.y * p, top = cy - H / 2 - 60, bot = cy + H / 2 + 60;
  for (let i = floor((cx - W / 2 - 500) / gap); i <= (cx + W / 2 + 500) / gap; i++) {
    const r = hash(i, seed), base = (i + 0.5) * gap + (r - 0.5) * gap * 0.35, start = 420 + r * 1500 * p;
    if (bot < start) continue;
    const edge = (y, s) => {
      const grow = Math.sqrt(clamp((y - start) / 900, 0, 1));
      return base + (noise(y / 640, seed + i) - 0.5) * 150 + s * grow * half * (0.62 + noise(y / 230, seed + i * 3 + s) * 0.62 + noise(y / 58, seed + i * 7 + s) * 0.24);
    };
    const from = max(start, floor(top / 40) * 40), pts = [];
    for (let y = from; y <= bot + 40; y += 40) pts.push(y);
    const x = (v) => v - cx + cam.x, yy = (v) => v - cy + cam.y;
    ctx.beginPath();
    for (const y of pts) ctx.lineTo(x(edge(y, -1)), yy(y));
    for (const y of pts.slice().reverse()) ctx.lineTo(x(edge(y, 1)), yy(y));
    ctx.closePath();
    const m = depthOf(cam.y), g = ctx.createLinearGradient(0, yy(top), 0, yy(bot));
    g.addColorStop(0, rgb(mix([92, 90, 84], water(m), tint))); g.addColorStop(1, rgb(mix([62, 63, 68], water(m + 20), tint)));
    ctx.fillStyle = g; ctx.fill();
    if (!detail) continue;
    ctx.strokeStyle = 'rgba(51,39,42,.75)'; ctx.lineWidth = 6; ctx.lineJoin = 'round'; ctx.stroke();
    for (let b = floor(top / 170); b <= bot / 170; b++) {          // cracks and ledges with plants
      const y = b * 170 + hash(b, i + 50) * 90; if (y < start + 260) continue;
      const l = edge(y, -1), rr = edge(y, 1), u = lerp(l + 40, rr - 90, hash(b, i + 9));
      ctx.strokeStyle = 'rgba(38,32,38,.4)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(u, y); ctx.lineTo(u + 26, y + 15); ctx.lineTo(u + 58, y + 9); ctx.stroke();
      if (hash(b, i + 77) < 0.42) {
        const s = hash(b, i + 5) < 0.5 ? -1 : 1, e = edge(y, s), kind = hash(b, i + 31) < 0.6 ? 'seaweed' : 'coral';
        plant(kind, e + s * 26, y + 4, 0.8 + hash(b, i + 2) * 0.6, b);
        ctx.fillStyle = g; ctx.strokeStyle = 'rgba(51,39,42,.75)'; ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(e - s * 30, y - 8); ctx.lineTo(e + s * 66, y); ctx.lineTo(e + s * 52, y + 20); ctx.lineTo(e - s * 30, y + 54); ctx.fill(); 
        ctx.beginPath(); ctx.moveTo(e, y - 6); ctx.lineTo(e + s * 66, y); ctx.lineTo(e + s * 52, y + 20); ctx.lineTo(e, y + 42); ctx.stroke();
      }
    }
  }
}

const specks = Array.from({ length: 130 }, () => ({ x: rand(0, 4000), y: rand(0, 4000), r: rand(0.8, 2.6), p: pick([0.45, 0.8, 1.35]) }));
function drawSpecks(front) {
  const w = W + 60, h = H + 60;
  ctx.fillStyle = 'rgba(226,238,238,.42)';
  for (const s of specks) {
    if ((s.p > 1) !== front) continue;
    const x = mod(s.x + sin(time * 0.3 + s.y) * 14 - cam.x * s.p, w) + cam.x - w / 2, y = mod(s.y + time * 7 - cam.y * s.p, h) + cam.y - h / 2;
    if (y < 12) continue;
    ctx.beginPath(); ctx.arc(x, y, s.r * s.p, 0, 7); ctx.fill();
  }
}

const waveY = (x) => sin(x / 90 + time * 1.1) * 5 + sin(x / 37 - time * 1.7) * 2.5;
function surfacePath(l, r) { ctx.moveTo(l, waveY(l)); for (let x = l; x <= r + 16; x += 16) ctx.lineTo(x, waveY(x)); }
function drawSky() {
  const top = cam.y - H / 2; if (top > 20) return;
  const l = cam.x - W / 2, r = cam.x + W / 2;
  const g = ctx.createLinearGradient(0, -760, 0, 0); g.addColorStop(0, '#9fc3cf'); g.addColorStop(1, '#e6e2cf');
  ctx.save(); ctx.beginPath(); surfacePath(l, r); ctx.lineTo(r + 20, top - 10); ctx.lineTo(l - 20, top - 10); ctx.closePath(); ctx.fillStyle = g; ctx.fill(); ctx.restore();
  ctx.fillStyle = 'rgba(250,247,235,.75)';
  for (let i = floor((cam.x * 0.5 - W) / 520); i < (cam.x * 0.5 + W) / 520; i++) {
    const x = i * 520 + hash(i, 4) * 200 + cam.x * 0.5 + time * 3, y = -150 - hash(i, 8) * 300;
    ctx.beginPath(); ctx.ellipse(x, y, 90, 17, 0, 0, 7); ctx.ellipse(x - 26, y - 15, 42, 19, 0, 0, 7); ctx.ellipse(x + 26, y - 10, 34, 15, 0, 0, 7); ctx.fill();
  }
  drawTitleSign();
}
// the title is a real warning sign, hanging from nothing in particular
function drawTitleSign() {
  const short = H < 740, w = min(H < 640 ? 440 : short ? 530 : 690, W * 0.94), k = w / 690, y = H < 640 ? -346 : short ? -384 : -398, sway = sin(time * 0.7) * 0.012;
  ctx.save(); ctx.translate(0, y - 500); ctx.rotate(sway); ctx.translate(0, 500); ctx.scale(k, k);
  ctx.strokeStyle = '#4b4a4c'; ctx.lineWidth = 6; ctx.setLineDash([13, 7]);
  for (const x of [-270, 270]) { ctx.beginPath(); ctx.moveTo(x, -90); ctx.lineTo(x, -1200); ctx.stroke(); }
  ctx.setLineDash([]); ctx.lineJoin = 'round';
  ctx.fillStyle = '#e9e2cb'; ctx.strokeStyle = INK; ctx.lineWidth = 7; ctx.beginPath(); ctx.roundRect(-345, -92, 690, 184, 12); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = '#a2453a'; ctx.lineWidth = 6; ctx.beginPath(); ctx.roundRect(-331, -78, 662, 156, 6); ctx.stroke();
  for (const [x, yy] of [[-317, -64], [317, -64], [-317, 64], [317, 64]]) { ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(x, yy, 4.5, 0, 7); ctx.fill(); }
  // no divers
  ctx.save(); ctx.translate(-238, 0); ctx.beginPath(); ctx.arc(0, 0, 58, 0, 7); ctx.fillStyle = '#f6f1e2'; ctx.fill(); ctx.save(); ctx.clip();
  ctx.scale(0.5, 0.5); drawDiver(ctx, 'd1', { x: 0, y: 0, flip: 1, rot: 2.3, kick: 0.6, speed: 250, arm: 0, hand: [0, 0], nod: 0, headX: 1, shut: false }); ctx.restore();
  ctx.strokeStyle = '#a2453a'; ctx.lineWidth = 12; ctx.beginPath(); ctx.arc(0, 0, 58, 0, 7); ctx.moveTo(-41, -41); ctx.lineTo(41, 41); ctx.stroke(); ctx.restore();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#a2453a'; ctx.font = `800 98px ${SIGN_FONT}`; ctx.fillText('DO NOT DIVE', 72, -18, 470);
  ctx.fillStyle = '#3a2a28'; ctx.font = `600 27px ${SIGN_FONT}`; ctx.fillText('There is nothing down there. We checked.', 72, 38, 470);
  ctx.fillStyle = 'rgba(58,42,40,.72)'; ctx.font = '500 13px system-ui, sans-serif'; ctx.fillText('Notice No. 0000001 · Issued by the Department of Not Going Down There', 72, 62, 450);
  // rubber stamp, slightly crooked, hanging off the corner
  ctx.save(); ctx.translate(274, 107); ctx.rotate(-0.1); ctx.scale(0.82, 0.82); ctx.globalAlpha *= 0.9;
  ctx.fillStyle = 'rgba(233,226,203,.94)'; ctx.strokeStyle = '#35597a'; ctx.lineWidth = 4; ctx.beginPath(); ctx.roundRect(-98, -29, 196, 58, 7); ctx.fill(); ctx.stroke();
  ctx.lineWidth = 1.5; ctx.beginPath(); ctx.roundRect(-91, -22, 182, 44, 4); ctx.stroke();
  ctx.fillStyle = '#35597a'; ctx.font = `700 14px ${SIGN_FONT}`; ctx.fillText('INSPECTED BY', 0, -10); ctx.font = `800 26px ${SIGN_FONT}`; ctx.fillText('NOBODY', 0, 9);
  ctx.restore();
  ctx.restore();
}
const BOAT = 330, ROPE = BOAT - 160;
function drawSurface() {
  if (cam.y - H / 2 > 160) return;
  const p = pics.boat, bob = waveY(BOAT) * 0.8;
  if (p) { ctx.save(); ctx.translate(BOAT, bob); ctx.rotate(sin(time * 0.8) * 0.018); ctx.drawImage(p.c, -p.w / 2, -p.h * 0.78, p.w, p.h);
    ctx.fillStyle = INK; ctx.font = `800 25px ${SIGN_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('NO IDEA II', 24, -22); ctx.restore(); }
  // a buoy that tried to warn you
  const bx = -min(310, W * 0.33), by = waveY(bx);
  ctx.save(); ctx.translate(bx, by); ctx.rotate(sin(time * 0.9 + 1) * 0.05);
  ctx.strokeStyle = INK; ctx.lineWidth = 5; ctx.fillStyle = '#6b5a48'; ctx.beginPath(); ctx.rect(-5, -78, 10, 80); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#9c564a'; ctx.beginPath(); ctx.moveTo(-50, -6); ctx.quadraticCurveTo(0, -30, 50, -6); ctx.lineTo(34, 34); ctx.lineTo(-34, 34); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
  board(bx, by - 84, 160, 50, [['WE MEAN IT', 28]], { tilt: sin(time * 0.9 + 1) * 0.05 });
  ctx.strokeStyle = 'rgba(244,250,246,.85)'; ctx.lineWidth = 4; ctx.beginPath(); surfacePath(cam.x - W / 2 - 16, cam.x + W / 2); ctx.stroke();
}
function drawRays() {
  const a = 0.075 * (1 - smooth(25, 150, depthOf(cam.y))); if (a < 0.004) return;
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  const top = max(0, cam.y - H / 2), g = ctx.createLinearGradient(0, top, 0, cam.y + H / 2);
  g.addColorStop(0, `rgba(210,240,235,${a})`); g.addColorStop(1, 'rgba(210,240,235,0)'); ctx.fillStyle = g;
  for (let i = floor((cam.x * 0.8 - W) / 260); i < (cam.x * 0.8 + W) / 260; i++) {
    const x = i * 260 + cam.x * 0.2 + sin(time * 0.25 + i * 2) * 40, w = 30 + hash(i, 6) * 80;
    for (const q of [0, 0.16, 0.32]) {      // three beams inside each other, for a soft edge
      ctx.beginPath(); ctx.moveTo(x + w * q, top); ctx.lineTo(x + w * (1 - q), top);
      ctx.lineTo(x + w * 2 * (1 - q) - 200, cam.y + H / 2); ctx.lineTo(x + w * 2 * q - 220, cam.y + H / 2); ctx.fill();
    }
  }
  ctx.restore();
}

// the rope from the boat, with a tag every 25 metres and some advice
const ADVICE = [
  [5, 250, 56, [['WHAT DID THE SIGN SAY?', 26]]],
  [10, 210, 62, [['WHY ARE YOU HERE?', 26]]],
  [25, 240, 92, [['SERIOUSLY. WHAT ARE', 25], ['YOU EXPECTING TO FIND?', 25]]],
  [50, 230, 88, [['THERE IS NOTHING', 27], ['DOWN HERE', 27]]],
  [200, 280, 120, [['YOU ARE NOW DEEPER THAN', 25], ['YOUR LAST MEANINGFUL', 25], ['CONVERSATION', 25]]]
];
const ropeX = (y) => ROPE + sin(y / 420 + time * 0.35) * 9 * min(1, y / 600);
function drawRope() {
  const top = max(0, cam.y - H / 2 - 20), bot = min(END * METRE, cam.y + H / 2 + 20);
  if (bot < top) return;
  for (const [w, c] of [[8, INK], [4, '#a48d66']]) {
    ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath();
    for (let y = top; y <= min(bot + 30, END * METRE); y += 30) ctx.lineTo(ropeX(y), y); ctx.stroke();
  }
  for (let m = 25 * Math.ceil(depthOf(top - 40) / 25); m * METRE < bot + 40; m += 25) {
    if (m <= 0 || ADVICE.some((a) => a[0] === m)) continue;
    board(ropeX(m * METRE), m * METRE, 74, 34, [[m + ' m', 22]], { plain: true, fill: '#c9ae6d' });
  }
  for (const [m, w, h, lines] of ADVICE) {
    const y = m * METRE; if (y < top - 120 || y > bot + 120) continue;
    ctx.globalAlpha = state === 'menu' ? 0 : state === 'jump' ? min(1, jump) : 1;   // keeps the front page tidy
    board(ropeX(y), y, w, h, lines, { tilt: sin(m) * 0.05 + sin(time * 0.6 + m) * 0.02 });
    ctx.globalAlpha = 1;
  }
}

function drawCurrent() {
  if (me.current < 0.02) return;
  ctx.lineCap = 'round';
  for (let i = 0; i < 34; i++) {
    const v = 520 + hash(i, 3) * 420, L = 70 + hash(i, 5) * 150, span = W + 400;
    const x = cam.x - span / 2 + mod(hash(i, 1) * span + me.currentDir * time * v - cam.x, span);
    const y = cam.y - H / 2 + mod(hash(i, 2) * H - cam.y, H); if (y < 20) continue;
    ctx.strokeStyle = `rgba(222,240,242,${me.current * (0.14 + hash(i, 7) * 0.3)})`; ctx.lineWidth = 1.5 + hash(i, 8) * 2.5;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x - me.currentDir * L / 2, y + sin(time * 3 + i) * 9, x - me.currentDir * L, y); ctx.stroke();
  }
}

function drawTape() {
  const y0 = END * METRE; if (cam.y + H / 2 < y0 - 60) return;
  const l = cam.x - W / 2 - 40, r = cam.x + W / 2 + 40, push = max(0, me.y + 72 - y0);
  const yAt = (x, k) => y0 + k * 74 + sin(x / 170 + k + time * 0.7) * 9 + max(0, push - k * 40) * Math.exp(-(((x - me.x) / 190) ** 2));
  const dark = ctx.createLinearGradient(0, y0, 0, y0 + 340); dark.addColorStop(0, 'rgba(2,8,16,0)'); dark.addColorStop(1, 'rgba(2,8,16,.95)');
  ctx.fillStyle = dark; ctx.fillRect(l, y0, r - l, 1200);
  for (const k of [1, 0]) {
    for (const [w, c] of [[38, INK], [31, '#c9a14a']]) { ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath(); for (let x = l; x <= r; x += 20) ctx.lineTo(x, yAt(x, k)); ctx.stroke(); }
    ctx.fillStyle = INK; ctx.font = `800 21px ${SIGN_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let i = floor(l / 330); i <= r / 330; i++) {
      const x = i * 330 + k * 150;
      ctx.save(); ctx.translate(x, yAt(x, k) + 1); ctx.rotate(atan2(yAt(x + 20, k) - yAt(x - 20, k), 40)); ctx.fillText(mod(i, 2) ? 'NOT DUG YET, In Progress' : 'WE ARE STILL DIGGING', 0, 0); ctx.restore();
    }
  }
}

function drawDarkness() {
  const m = depthOf(cam.y), a = smooth(90, 500, m) * 0.6; if (a < 0.01) return;
  const c = mix(water(m), [2, 9, 18], 0.55), R = hypot(W, H) * 0.62;
  const g = ctx.createRadialGradient(me.x, me.y, 90, me.x, me.y, R);
  g.addColorStop(0, rgb(c, a * 0.12)); g.addColorStop(0.45, rgb(c, a * 0.5)); g.addColorStop(1, rgb(c, a));
  ctx.fillStyle = g; ctx.fillRect(cam.x - W / 2 - 2, cam.y - H / 2 - 2, W + 4, H + 4);
}
function drawTorch() {
  const a = smooth(170, 330, depthOf(me.y)) * 0.24; if (a < 0.01) return;
  const [x, y] = mouth(me), ang = me.idle > 0.6 ? 0.12 : clamp(atan2(me.vy, abs(me.vx) + 1), -1.2, 1.2);
  me.beam = (me.beam ?? ang) + (ang - (me.beam ?? ang)) * 0.06;
  ctx.save(); ctx.translate(x, y - 8); ctx.scale(me.face, 1); ctx.rotate(me.beam); ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(0, 0, 8, 0, 0, 520); g.addColorStop(0, `rgba(226,232,196,${a})`); g.addColorStop(1, 'rgba(226,232,196,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 520, -0.3, 0.3); ctx.fill(); ctx.restore();
}

// ---- one frame ----
let last = 0, slow = 0;
const drops = [];
function splash() {
  Sound.play('splash');
  for (let i = 0; i < 46; i++) drops.push({ x: me.x + rand(-34, 34), y: -4, vx: rand(-210, 210), vy: rand(-520, -120), r: rand(2, 6) });
  for (let i = 0; i < 46; i++) addBubble(me.x + rand(-40, 40), rand(20, 150), i * 0.014);
}
function updateDrops(dt) {
  for (let i = drops.length - 1; i >= 0; i--) { const d = drops[i]; d.vy += 1000 * dt; d.x += d.vx * dt; d.y += d.vy * dt; if (d.y > 4) drops.splice(i, 1); }
}
function drawDrops() {
  ctx.fillStyle = 'rgba(232,246,246,.9)';
  for (const d of drops) { ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, 7); ctx.fill(); }
}
function updateIntro(dt) {
  if (state === 'menu') { me.y = DECK.y + waveY(BOAT) * 0.8; me.kick = 0; me.watch += ((time < obeyUntil ? 1 : 0) - me.watch) * ease(4, dt); return; }
  jump += dt / 1.05;                         // one large, regrettable step
  const t = min(1, jump);
  me.x = lerp(DECK.x, -36, t); me.y = lerp(DECK.y, 70, t * t) - sin(t * PI) * 70;
  me.rot = sin(t * PI) * -0.22; me.kick += dt * 7;
  if (!splashed && me.y > -60) { splashed = true; splash(); }
  if (jump >= 1) { state = 'play'; me.vy = 300; me.vx = -20; document.body.className = 'playing'; }
}

function step(dt) {
  time += dt;
  me.blink = me.blink < 0 ? rand(2, 6) : me.blink - dt;
  if (state === 'play') { moveDiver(dt); updateThings(dt); } else updateIntro(dt);
  updateBubbles(dt); updateAnimals(dt); updateDrops(dt);
  // the camera follows, looking a little ahead
  const menu = state === 'menu';
  cam.x += ((menu ? 0 : me.x + me.vx * 0.22) - cam.x) * ease(3.2, dt);
  cam.y += ((menu ? -130 : me.y + me.vy * 0.34 - (me.y < 200 ? 40 : 0)) - cam.y) * ease(state === 'play' ? 3.2 : 2, dt);
}
function draw() {
  const m = depthOf(cam.y), span = H / METRE / 2;
  ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, dpr * innerWidth / 2 - cam.x * zoom * dpr, dpr * innerHeight / 2 - cam.y * zoom * dpr);
  const bg = ctx.createLinearGradient(0, cam.y - H / 2, 0, cam.y + H / 2);
  bg.addColorStop(0, rgb(water(max(0, m - span - 8)))); bg.addColorStop(1, rgb(water(m + span + 34)));
  ctx.fillStyle = bg; ctx.fillRect(cam.x - W / 2 - 2, cam.y - H / 2 - 2, W + 4, H + 4);
  drawPillars(0.32, 620, 11, 120, 0.82, false);
  drawPillars(0.58, 900, 23, 150, 0.62, false);
  drawRays(); drawSpecks(false);
  drawPillars(1, 2100, 37, 210, 0.28, true);
  drawSky(); drawSurface(); drawRope();
  const big = (a) => a.kind === 'shark' || a.kind === 'school';
  for (const a of animals) if (big(a)) drawAnimal(a);
  for (const t of things) if (!t.front) t.draw();
  for (const a of animals) if (!big(a)) drawAnimal(a);
  drawTape(); drawCurrent(); drawBubbles(); drawDarkness(); drawTorch();
  drawDiver(ctx, 'd1', { ...me, speed: hypot(me.vx, me.vy), arm: me.watch, hand: [338, 268], nod: me.watch * 0.2, headX: 1, shut: me.blink < 0.13 });
  drawDrops();
  for (const t of things) if (t.front) t.draw();
  drawSpecks(true);
}
function frame(now) {
  const gap = (now - last) / 1000 || 0, dt = min(0.05, gap); last = now;
  if (gap < 0.2) slow = clamp(slow + (gap > (sharpness > 1.5 ? 0.021 : 0.04) ? 1 : -1), 0, 60);
  if (slow === 60 && sharpness > 1) { sharpness -= 0.5; slow = 0; resize(); }
  step(dt); draw(); Sound.update(depthOf(me.y));
  const m = clamp(floor((me.y - 14) / METRE), 0, END);
  if (depthEl.textContent !== String(m)) depthEl.textContent = m;
  hintEl.classList.toggle('gone', m > 8);
  requestAnimationFrame(frame);
}

// ---- front page ----
const startBtn = document.getElementById('start'), about = document.getElementById('about');
document.body.className = state === 'play' ? 'playing' : 'menu';
if (CREATOR) document.getElementById('creator').textContent = CREATOR;
startBtn.addEventListener('click', () => {
  if (state !== 'menu') return;
  Sound.play('click'); state = 'jump'; keys.clear(); document.body.className = 'jumping'; canvas.focus();
});
document.getElementById('open-about').addEventListener('click', () => { Sound.play('click'); about.showModal(); });
about.addEventListener('click', (e) => {     // click outside to close
  const b = about.getBoundingClientRect();
  if (e.target === about && (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)) about.close();
});

// the sensible choice. It is not much of a game.
const obeyBtn = document.getElementById('obey');
const OBEYED = ['Good. Now we wait.', 'Still waiting.', 'This is the whole game.', 'You are very good at it.', 'He is getting cold.', 'Nobody is watching.', 'Fine. Obey the sign.'];
let obeyed = 0;
obeyBtn.addEventListener('click', () => { Sound.play('click'); obeyBtn.textContent = OBEYED[obeyed++ % OBEYED.length]; obeyUntil = time + 3.2; });

// the tab has opinions when you leave it
const TITLE = document.title;
document.addEventListener('visibilitychange', () => { document.title = !document.hidden ? TITLE : state === 'menu' ? 'Good. Stay up there.' : 'He is still down here'; });

// ---- sound button (or the M key) ----
const soundBtn = document.getElementById('sound');
async function toggleSound() {
  const ready = Sound.toggle();              // the button changes at once, even if the phone is slow to start the sound
  soundBtn.setAttribute('aria-pressed', Sound.on); soundBtn.querySelector('span').textContent = Sound.on ? 'Sound on' : 'Sound off';
  await ready;
  Sound.play('click');
  if (state !== 'menu') canvas.focus();
}
soundBtn.addEventListener('click', toggleSound);
addEventListener('keydown', (e) => { if (e.code === 'KeyM' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) toggleSound(); });
for (const n of ['pointerup', 'keydown']) addEventListener(n, () => Sound.wake());

resize();
loadPics().then(() => { for (let i = 0; i < 40 && animals.length < FISH_COUNT; i++) addAnimal(true); document.body.classList.add('ready'); requestAnimationFrame(frame); });
