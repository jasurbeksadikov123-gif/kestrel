'use strict';
{
/* ---------- Tuning. Every number here is also a slider in the Tune panel. ---------- */
const TUNE = [
  ['flySpeed',   'Flying speed',             10, 60, 1, 28],
  ['boostSpeed', 'Boost speed',              40, 160, 5, 80],
  ['look',       'Look sensitivity',         .3, 2.5, .1, 1],
  ['aimHelp',    'Aim help',                 0, 3, .25, 1],
  ['beamDmg',    'Hand beam power',          20, 250, 5, 70],
  ['cells',      'Core blasts you can hold', 1, 5, 1, 3],
  ['refill',     'Kills to refill one',      2, 25, 1, 10],
  ['coreDmg',    'Core blast damage',        200, 3000, 50, 1800],
  ['drain',      'Weak time after a blast',  0, 6, .5, 2.5],
  ['enemyDmg',   'Enemy damage',             2, 30, 1, 9],
  ['enemyRate',  'Enemy attack speed',       .4, 2, .1, 1],
  ['shake',      'Camera shake',             0, 1.5, .1, 1],
];
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const DEF = Object.fromEntries(TUNE.map(t => [t[0], t[5]])); DEF.noDamage = false; DEF.lessFlash = calm; if (calm) DEF.shake = .2;
/* Saved settings keep their first "kestrel." keys, so nobody loses them after the rename. */
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch {} };
/* Only changed values are saved, so new defaults reach everyone. Older saves held every value: keep what the player really changed. */
const FIRST = { flySpeed: 28, boostSpeed: 80, look: 1, aimHelp: 1, fireRate: 7, blastDmg: 10, cells: 3, refill: 8, coreDmg: 1200, drain: 2.5, enemyDmg: 8, shake: DEF.shake, noDamage: false, lessFlash: calm };
const changed = (c, base) => Object.fromEntries(Object.entries(c).filter(([k, v]) => v !== base[k]));
const beamFrom = c => { if (c.fireRate || c.blastDmg) c.beamDmg = 5 * Math.round((c.fireRate ?? 7) * (c.blastDmg ?? 10) / 5); delete c.fireRate; delete c.blastDmg; return c };   // the hand beam replaced single shots
const CFG = { ...DEF, ...beamFrom(load('temir.tune', null) ?? changed(load('kestrel.tune', {}), FIRST)) };
const keep = () => save('temir.tune', changed(CFG, DEF));
const FEEL = {                                          // one-tap styles to compare
  Calm: { flySpeed: 22, boostSpeed: 60, look: .8, aimHelp: 1.75, enemyDmg: 6, enemyRate: .7 },
  Normal: {},
  Fast: { flySpeed: 38, boostSpeed: 115, aimHelp: 1.25, beamDmg: 90, enemyDmg: 10, enemyRate: 1.3 },
};
const feelKeys = [...new Set(Object.values(FEEL).flatMap(Object.keys))];

const RUN = 15, GRAV = 42, EBOLT = 62, EDGE = 270, CEIL = 150;
const HAND_RANGE = 240;
const CHARGE = .8, BEAM = 1.2, BEAM_R = 3.2;

const $ = id => document.getElementById(id);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = (k, dt) => 1 - Math.exp(-k * dt);
const rand = (a, b) => a + Math.random() * (b - a);
const isTouch = matchMedia('(pointer:coarse)').matches;
if (isTouch) document.body.classList.add('touch');

/* ---------- Renderer ---------- */
const SKY = 0xf2dfc3;
let gl;
try { gl = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: !isTouch, powerPreference: 'high-performance' }) }
catch { $('intro').textContent = 'This browser could not start 3D graphics. Try another browser, or turn on hardware acceleration.'; $('start').hidden = true; throw new Error('No WebGL') }
let quality = Math.min(devicePixelRatio || 1, isTouch ? 1.5 : 2);
gl.shadowMap.enabled = !isTouch;
const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 170, 520);
const cam = new THREE.PerspectiveCamera(70, 1, .3, 900);
scene.add(new THREE.HemisphereLight(0xffffff, 0xd8c6a8, .84));
const sun = new THREE.DirectionalLight(0xfff4dd, .3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -110, right: 110, top: 110, bottom: -110, near: 10, far: 420 });
sun.shadow.bias = -.0008; sun.shadow.normalBias = .3;
scene.add(sun, sun.target);

const hud = $('hud2d'), g = hud.getContext('2d');
let W = 1, H = 1;
function resize() {
  W = innerWidth; H = innerHeight;
  gl.setPixelRatio(quality); gl.setSize(W, H, false);
  const d = Math.min(devicePixelRatio || 1, 2);
  hud.width = W * d; hud.height = H * d; g.setTransform(d, 0, 0, d, 0, 0);
  cam.aspect = W / H; cam.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

/* ---------- Materials and helpers ---------- */
const lam = (color, extra) => new THREE.MeshLambertMaterial({ color, ...extra });
const flat = (color, extra) => new THREE.MeshBasicMaterial({ color, ...extra });
const CUBE = new THREE.BoxGeometry(1, 1, 1);
const MAT = {
  tower: lam(0xf4ecdb), plat: lam(0xd3cfc4), wall: lam(0xb88f80), crate: lam(0x8d976c),
  teal: lam(0x0d5c63), bone: lam(0xfbf6ea), dark: lam(0x2b3236),
  blue: flat(0x1f5bff), pale: flat(0xcfe0ff), orange: flat(0xff5a1a), white: flat(0xffffff),
};
function box(w, h, d, mat, x = 0, y = 0, z = 0, parent) {
  const m = new THREE.Mesh(CUBE, mat);
  m.scale.set(w, h, d); m.position.set(x, y, z);
  m.castShadow = !mat.isMeshBasicMaterial; m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
}

/* ---------- Flat test world ---------- */
{
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#dcc6a0'; x.fillRect(0, 0, 256, 256);
  x.fillStyle = '#d2ba91'; x.fillRect(0, 0, 128, 128); x.fillRect(128, 128, 128, 128);
  x.strokeStyle = '#c2a87c'; x.lineWidth = 3; x.strokeRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(70, 70); t.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), new THREE.MeshLambertMaterial({ map: t }));
  m.rotation.x = -Math.PI / 2; m.receiveShadow = true; scene.add(m);
}
let blocks = [];
function addBlock(kind, x, y, z, w, h, d) {           // y is the underside
  const mesh = box(w, h, d, MAT[kind], x, y + h / 2, z, scene);
  blocks.push({ kind, mesh, hp: kind === 'crate' ? 20 : Infinity,
    min: V(x - w / 2, y, z - d / 2), max: V(x + w / 2, y + h, z + d / 2) });
}
function buildWorld() {
  blocks.forEach(b => scene.remove(b.mesh)); blocks = [];
  let s = 20417; const r = (a, b) => { s = (s * 16807) % 2147483647; return a + (s / 2147483647) * (b - a) };
  const ring = (a, b) => { const t = r(0, 6.283), d = r(a, b); return [Math.cos(t) * d, Math.sin(t) * d] };
  const clear = (x, z, m) => blocks.every(b => x < b.min.x - m || x > b.max.x + m || z < b.min.z - m || z > b.max.z + m);
  const place = (n, a, b, gap, fn) => { for (let i = 0, k = 0; i < n && k < 900; k++) { const [x, z] = ring(a, b); if (clear(x, z, gap)) { fn(x, z, i); i++ } } };
  place(24, 62, 235, 17, (x, z) => addBlock('tower', x, 0, z, r(12, 24), r(18, 85), r(12, 24)));
  place(5, 45, 170, 20, (x, z, i) => {                 // gates to fly through
    const h = 16 + i * 5, w = 22;
    if (i % 2) { addBlock('tower', x - w / 2, 0, z, 4, h, 4); addBlock('tower', x + w / 2, 0, z, 4, h, 4); addBlock('tower', x, h, z, w + 4, 4, 4) }
    else { addBlock('tower', x, 0, z - w / 2, 4, h, 4); addBlock('tower', x, 0, z + w / 2, 4, h, 4); addBlock('tower', x, h, z, 4, 4, w + 4) }
  });
  place(9, 40, 190, 10, (x, z, i) => addBlock('plat', x, 14 + i * 6, z, 18, 2, 18));
  place(15, 28, 170, 9, (x, z, i) => i % 2 ? addBlock('wall', x, 0, z, 16, 10, 2.5) : addBlock('wall', x, 0, z, 2.5, 10, 16));
  place(18, 16, 150, 7, (x, z) => {
    addBlock('crate', x, 0, z, 3, 3, 3); addBlock('crate', x + 3.3, 0, z + .4, 3, 3, 3);
    addBlock('crate', x + 1.5, 3, z, 3, 3, 3); if (r(0, 1) > .5) addBlock('crate', x - .3, 0, z + 3.4, 3, 3, 3);
  });
}
function breakBlock(b) {
  const i = blocks.indexOf(b); if (i < 0) return;
  blocks.splice(i, 1); scene.remove(b.mesh);
  const c = b.mesh.position, s = b.mesh.scale;
  for (let k = 0; k < (b.kind === 'wall' ? 26 : 9); k++)
    chip(V(c.x + rand(-.5, .5) * s.x, c.y + rand(-.5, .5) * s.y, c.z + rand(-.5, .5) * s.z), b.mesh.material.color, 13, rand(.6, 1.5));
  noise(.18, 500, .14);
}

/* ---------- Ray tests ---------- */
function rayBox(o, d, min, max, len, pad = 0) {        // distance along d, or Infinity
  let t0 = 0, t1 = len;
  for (const a of ['x', 'y', 'z']) {
    const lo = min[a] - pad, hi = max[a] + pad;
    if (Math.abs(d[a]) < 1e-9) { if (o[a] < lo || o[a] > hi) return Infinity; continue }
    let a0 = (lo - o[a]) / d[a], a1 = (hi - o[a]) / d[a];
    if (a0 > a1) [a0, a1] = [a1, a0];
    t0 = Math.max(t0, a0); t1 = Math.min(t1, a1);
    if (t0 > t1) return Infinity;
  }
  return t0;
}
function raySphere(o, d, c, r, len) {
  const x = c.x - o.x, y = c.y - o.y, z = c.z - o.z, b = x * d.x + y * d.y + z * d.z, q = x * x + y * y + z * z - r * r;
  if (q < 0) return 0;
  const disc = b * b - q; if (disc < 0) return Infinity;
  const t = b - Math.sqrt(disc); return t >= 0 && t <= len ? t : Infinity;
}
function rayWorld(o, d, len, only) {
  let t = d.y < -1e-6 && !only ? Math.min(len, o.y / -d.y) : len, hit = null, ground = t < len;
  for (const b of blocks) { if (only && !only(b)) continue; const k = rayBox(o, d, b.min, b.max, t); if (k < t) { t = k; hit = b; ground = false } }
  return { t, hit, ground };
}
const sees = (a, b) => { const d = b.clone().sub(a), l = d.length(); return rayWorld(a, d.divideScalar(l || 1), l).t >= l - .01 };

/* ---------- Sound, all generated ---------- */
let ac = null, out = null, muted = load('kestrel.muted', false);
function audioOn() {
  if (!ac) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return; ac = new A(); out = ac.createGain(); out.gain.value = muted ? 0 : .5; out.connect(ac.destination) }
  if (ac.state === 'suspended') ac.resume().catch(() => {});
}
function tone(f, f2, t, vol = .1, type = 'square') {
  if (!ac || muted) return;
  const o = ac.createOscillator(), v = ac.createGain(), n = ac.currentTime;
  o.type = type; o.frequency.setValueAtTime(f, n); o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), n + t);
  v.gain.setValueAtTime(vol, n); v.gain.exponentialRampToValueAtTime(.001, n + t);
  o.connect(v).connect(out); o.start(n); o.stop(n + t);
}
let hiss = null;
function noise(t, cut, vol = .2) {
  if (!ac || muted) return;
  if (!hiss) { hiss = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = hiss.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1 }
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), v = ac.createGain(), n = ac.currentTime;
  s.buffer = hiss; f.type = 'lowpass'; f.frequency.setValueAtTime(cut, n); f.frequency.exponentialRampToValueAtTime(60, n + t);
  v.gain.setValueAtTime(vol, n); v.gain.exponentialRampToValueAtTime(.001, n + t);
  s.connect(f).connect(v).connect(out); s.start(n, Math.random()); s.stop(n + t);
}

/* ---------- Effects ---------- */
const CHIPS = 320, chips = [], M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();
const chipMesh = new THREE.InstancedMesh(CUBE, lam(0xffffff), CHIPS);
chipMesh.frustumCulled = false; scene.add(chipMesh);
for (let i = 0; i < CHIPS; i++) { chips.push({ life: 0, p: V(), v: V(), s: 1, r: 0 }); chipMesh.setMatrixAt(i, M.makeScale(0, 0, 0)); chipMesh.setColorAt(i, MAT.bone.color) }
let chipAt = 0;
function chip(p, color, speed, size) {
  const c = chips[chipAt]; chipMesh.setColorAt(chipAt, color); chipMesh.instanceColor.needsUpdate = true;
  chipAt = (chipAt + 1) % CHIPS;
  c.p.copy(p); c.v.set(rand(-1, 1), rand(-.3, 1.3), rand(-1, 1)).multiplyScalar(speed); c.s = size; c.life = c.max = rand(.5, 1.2); c.r = rand(0, 6);
}
const pops = Array.from({ length: 16 }, () => { const m = new THREE.Mesh(CUBE, flat(0xffffff, { transparent: true, depthWrite: false })); m.visible = false; scene.add(m); return { m, t: 1, d: 1, s: 1 } });
let popAt = 0;
function pop(p, size, color, d = .3) {
  const e = pops[popAt]; popAt = (popAt + 1) % pops.length;
  e.m.position.copy(p); e.m.material.color.set(color); e.m.rotation.set(rand(0, 3), rand(0, 3), 0); e.t = 0; e.d = d; e.s = size; e.m.visible = true;
}
function burst(p, size, color) { pop(p, size, color); for (let i = 0; i < 6 + size * 2; i++) chip(p, i % 3 ? MAT.dark.color : MAT.orange.color, 9 + size, rand(.3, .9)) }
let shake = 0, freeze = 0, clock = 0;
const hitStop = t => freeze = Math.max(freeze, t);     // a very short pause that gives big impacts weight
function stepFx(dt) {
  chips.forEach((c, i) => {
    if (c.life <= 0) return;
    c.life -= dt; c.v.y -= 30 * dt; c.p.addScaledVector(c.v, dt);
    if (c.p.y < .2) { c.p.y = .2; c.v.multiplyScalar(.5); c.v.y = Math.abs(c.v.y) }
    const s = c.life > 0 ? c.s * Math.min(1, c.life / c.max * 2) : 0; c.r += dt * 6;
    chipMesh.setMatrixAt(i, M.compose(c.p, Q.setFromEuler(E.set(c.r, c.r * .7, 0)), V(s, s, s)));
  });
  chipMesh.instanceMatrix.needsUpdate = true;
  for (const e of pops) if (e.m.visible) { e.t += dt / e.d; if (e.t >= 1) { e.m.visible = false; continue } e.m.scale.setScalar(e.s * (.4 + e.t * 1.1)); e.m.material.opacity = (1 - e.t) * (CFG.lessFlash ? .3 : .8) }
}

/* ---------- The suit: an original boxy flyer ---------- */
const suit = new THREE.Group(), body = new THREE.Group(); suit.add(body); scene.add(suit);
const limb = (x, y) => { const p = new THREE.Group(); p.position.set(x, y, 0); body.add(p); return p };
box(1.15, .8, .66, MAT.teal, 0, .5, 0, body); box(.8, .5, .56, MAT.dark, 0, -.1, 0, body); box(.95, .3, .62, MAT.teal, 0, -.42, 0, body);
box(.42, .62, .1, MAT.bone, -.32, .5, -.36, body); box(.42, .62, .1, MAT.bone, .32, .5, -.36, body);
const coreMat = flat(0x1f5bff);
box(.16, .7, .12, coreMat, 0, .48, -.38, body); box(.16, .7, .1, coreMat, 0, .5, .37, body);   // the core slot shows on the back too
box(.5, .46, .54, MAT.bone, 0, 1.2, 0, body); box(.52, .13, .1, MAT.blue, 0, 1.22, -.26, body); box(.14, .26, .6, MAT.teal, 0, 1.52, .06, body);
const arms = [-1, 1].map(s => { const a = limb(s * .82, .78); box(.4, .36, .46, MAT.bone, 0, 0, 0, a); box(.28, .6, .3, MAT.dark, 0, -.42, 0, a); box(.36, .56, .4, MAT.teal, 0, -.92, 0, a); box(.24, .12, .26, MAT.blue, 0, -1.24, 0, a); return a });
const legs = [-1, 1].map(s => { const l = limb(s * .28, -.52); box(.36, .6, .42, MAT.teal, 0, -.25, 0, l); box(.3, .4, .34, MAT.dark, 0, -.7, 0, l); box(.4, .42, .56, MAT.bone, 0, -1.02, -.04, l); return l });
const footJets = legs.map(l => box(.26, 1, .3, MAT.blue, 0, -1.6, 0, l)), handJets = arms.map(a => box(.17, 1, .18, MAT.blue, 0, -1.6, 0, a));   // he flies on hands and feet only
const HAND = V(0, -1.3, 0), DOWN = V(0, -1, 0);
const spot = new THREE.Mesh(CUBE, flat(0x1d2326, { transparent: true, opacity: .28, depthWrite: false })); spot.scale.set(1.8, .05, 1.8); scene.add(spot);

const beam = new THREE.Group(); beam.visible = false; scene.add(beam);
const beamOut = new THREE.Mesh(CUBE, flat(0x1f5bff, { transparent: true, opacity: .55, depthWrite: false })), beamIn = new THREE.Mesh(CUBE, flat(0xffffff)); beam.add(beamOut, beamIn);
const rays = [0, 1].map(() => {
  const m = new THREE.Group(), glow = new THREE.Mesh(CUBE, flat(0x1f5bff, { transparent: true, opacity: .5, depthWrite: false })), core = new THREE.Mesh(CUBE, flat(0xcfe0ff)), tip = new THREE.Mesh(CUBE, flat(0xcfe0ff));
  m.add(glow, core); m.visible = tip.visible = false; scene.add(m, tip); return { m, glow, core, tip, end: V() };
});
const chargeCube = new THREE.Mesh(CUBE, flat(0x1f5bff, { transparent: true, opacity: .75 })); chargeCube.visible = false; scene.add(chargeCube);

/* ---------- State ---------- */
let mode = 'menu', time = 0;                          // menu, play, pause, dead
const P = { pos: V(0, 1.7, 0), vel: V(), yaw: 0, pitch: 0, hp: 100, hurtAt: -9, flying: false, ground: true, boosting: false, wantBoost: false,
  firing: false, hand: 0, armT: 0, punchCd: 0, punchT: 0, punchAt: null, cells: 3, refill: 0, drained: 0, core: 'idle', coreT: 0, latch: false, beamHurt: 0, score: 0, kills: 0, lunge: 0, shots: 0, hits: 0, blasts: 0, t: 0 };
const HALF = { x: .8, y: 1.65, z: .8 };
let foes = [], bolts = [], wave = 0, waveGap = 0, locked = null, aimPt = V(), hitMark = 0, hitKill = false, msgT = 0;
const fwd = V(), right = V(), flatF = V(), camPos = V(0, 6, 12);
let camDist = 8.5;

function say(big, small = '', t = 2.6) { $('msg').firstChild.textContent = big; $('msg').lastChild.textContent = small; $('msg').classList.add('on'); msgT = t }

/* ---------- Input ---------- */
const key = {}, btn = { fire: false, core: false }, tch = { x: 0, y: 0, up: false, down: false, boost: false, fire: false, core: false };
let captured = false, freedAt = -999, mx = 0, my = 0, mouseIn = false;
const canvas = $('gl');
function grab() {
  if (isTouch || !canvas.requestPointerLock) return;
  try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}) } catch {}
}
document.addEventListener('pointerlockchange', () => {
  captured = document.pointerLockElement === canvas;
  if (!captured && mode === 'play' && performance.now() - freedAt > 400) pause();   // Esc released the mouse. Ignore a release the game asked for itself
});
const turn = (dx, dy, k) => {
  const heavy = P.core === 'firing' ? .35 : 1;
  P.yaw -= dx * k * CFG.look * heavy; P.pitch = clamp(P.pitch - dy * k * CFG.look * heavy, -1.45, 1.45);
};
addEventListener('mousemove', e => {
  if (isTouch) return;
  mx = e.clientX / W * 2 - 1; my = e.clientY / H * 2 - 1; mouseIn = true;
  if (mode === 'play') turn(clamp(e.movementX, -250, 250), clamp(e.movementY, -250, 250), .0022);
});
document.addEventListener('mouseleave', () => mouseIn = false);
addEventListener('mousedown', e => {
  if (mode !== 'play' || isTouch || e.target.closest('button')) return;
  if (!captured) grab();
  if (e.button === 0) btn.fire = true; if (e.button === 2) btn.core = true;
});
addEventListener('mouseup', e => { if (e.button === 0) btn.fire = false; if (e.button === 2) btn.core = false });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (mode === 'play' && /^(Space|Arrow|Key[A-Z]|Tab)/.test(e.code)) e.preventDefault();
  if (e.repeat) return;
  key[e.code] = true;
  if (e.code === 'KeyM') toggleSound();
  if (e.code === 'KeyF' && mode === 'play') punch();
  if (e.code === 'KeyT') { if (!$('tune').hidden) closeTune(); else openTune() }
  if (e.code === 'Escape' || e.code === 'KeyP') { if (!$('tune').hidden) closeTune(); else if (mode === 'play') pause(); else if (mode === 'pause' && e.code === 'KeyP') resume() }
});
addEventListener('keyup', e => key[e.code] = false);
function letGo() { for (const k in key) key[k] = false; btn.fire = btn.core = false; Object.assign(tch, { x: 0, y: 0, up: false, down: false, fire: false, core: false }); $('nub').style.transform = '' }
addEventListener('blur', () => { letGo(); if (mode === 'play') pause() });
document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play') pause() });

/* Touch: every finger on the right side also turns the view, even one that is holding a button. */
const fingers = new Map();
function drag(el, on, off) {
  el.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && !isTouch) return; e.preventDefault(); try { el.setPointerCapture(e.pointerId) } catch {} fingers.set(e.pointerId, [e.clientX, e.clientY]); on && on(e); el.classList.add('on') });
  el.addEventListener('pointermove', e => { const f = fingers.get(e.pointerId); if (!f) return; if (mode === 'play') turn(e.clientX - f[0], e.clientY - f[1], .0052); f[0] = e.clientX; f[1] = e.clientY });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(t, e => { if (!fingers.delete(e.pointerId)) return; off && off(e); el.classList.remove('on') });
}
drag(canvas);
drag($('bFire'), () => tch.fire = true, () => tch.fire = false);
drag($('bCore'), () => tch.core = true, () => tch.core = false);
drag($('bUp'), () => tch.up = true, () => tch.up = false);
drag($('bDown'), () => tch.down = true, () => tch.down = false);
drag($('bPunch'), () => punch());
$('bBoost').addEventListener('pointerdown', e => { e.preventDefault(); tch.boost = !tch.boost; $('bBoost').classList.toggle('on', tch.boost) });
{
  const s = $('stick'); let id = null;
  const mv = e => { const r = s.getBoundingClientRect(); let x = (e.clientX - r.left) / r.width * 2 - 1, y = (e.clientY - r.top) / r.height * 2 - 1; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l } tch.x = x; tch.y = y; $('nub').style.transform = `translate(${x * 44}px,${y * 44}px)` };
  s.style.pointerEvents = 'auto'; s.style.touchAction = 'none';
  s.addEventListener('pointerdown', e => { e.preventDefault(); id = e.pointerId; try { s.setPointerCapture(id) } catch {} mv(e) });
  s.addEventListener('pointermove', e => { if (e.pointerId === id) mv(e) });
  for (const t of ['pointerup', 'pointercancel']) s.addEventListener(t, e => { if (e.pointerId !== id) return; id = null; tch.x = tch.y = 0; $('nub').style.transform = '' });
}

/* ---------- Player movement ---------- */
function hits(b) { return P.pos.x + HALF.x > b.min.x && P.pos.x - HALF.x < b.max.x && P.pos.y + HALF.y > b.min.y && P.pos.y - HALF.y < b.max.y && P.pos.z + HALF.z > b.min.z && P.pos.z - HALF.z < b.max.z }
function slam(v) {
  shake = Math.max(shake, .7); noise(.4, 300, .4); pop(P.pos.clone().setY(P.pos.y - 1.4), 9, 0xfbf6ea, .35);
  for (let i = 0; i < 14; i++) chip(P.pos.clone().setY(P.pos.y - 1.4), MAT.plat.color, 14, rand(.3, .8));
  for (const f of [...foes]) if (f.pos.distanceTo(P.pos) < 13 + f.r) hurtFoe(f, 45, 'slam');
}
function movePlayer(dt) {
  const n = Math.max(1, Math.ceil(P.vel.length() * dt / .6)), h = dt / n; P.ground = false;
  for (let i = 0; i < n; i++) for (const a of ['x', 'z', 'y']) {
    P.pos[a] += P.vel[a] * h;
    for (const b of [...blocks]) {
      if (!hits(b)) continue;
      if (b.kind === 'crate' && P.vel.length() > 45) { breakBlock(b); shake = Math.max(shake, .25); continue }
      const down = P.vel[a] < 0;
      if (Math.abs(P.vel[a]) > 45 && a !== 'y') { shake = Math.max(shake, .4); noise(.2, 400, .25) }
      if (a === 'y' && down) { if (P.vel.y < -48) slam(P.vel.y); P.ground = true }
      P.pos[a] = down ? b.max[a] + HALF[a] + .001 : b.min[a] - HALF[a] - .001; P.vel[a] = 0;
    }
    if (a === 'y' && P.pos.y < HALF.y) { if (P.vel.y < -48) slam(P.vel.y); P.pos.y = HALF.y; P.vel.y = Math.max(0, P.vel.y); P.ground = true }
  }
  if (Math.abs(P.pos.x) > EDGE || Math.abs(P.pos.z) > EDGE) { P.pos.x = clamp(P.pos.x, -EDGE, EDGE); P.pos.z = clamp(P.pos.z, -EDGE, EDGE); if (msgT <= 0) say('Edge of the test area', '', 1) }
  if (P.pos.y > CEIL) { P.pos.y = CEIL; P.vel.y = Math.min(0, P.vel.y) }
}
const want = V();
function stepPlayer(dt) {
  let x = (key.KeyD || key.ArrowRight ? 1 : 0) - (key.KeyA || key.ArrowLeft ? 1 : 0) + tch.x;
  let z = (key.KeyW || key.ArrowUp ? 1 : 0) - (key.KeyS || key.ArrowDown ? 1 : 0) - tch.y;
  const l = Math.hypot(x, z); if (l > 1) { x /= l; z /= l }
  const up = key.Space || tch.up, down = key.KeyC || key.KeyQ || tch.down;
  P.wantBoost = !!(key.ShiftLeft || key.ShiftRight || tch.boost);
  P.boosting = P.wantBoost && P.drained <= 0 && P.core === 'idle';
  if (up || P.boosting) P.flying = true;
  if (!captured && !isTouch && mouseIn) {               // no mouse capture: the screen edges turn the view
    const e = v => Math.sign(v) * Math.max(0, Math.abs(v) - .7) / .3; turn(e(mx) * dt, e(my) * dt, 2.2);
  }
  fwd.set(-Math.sin(P.yaw) * Math.cos(P.pitch), Math.sin(P.pitch), -Math.cos(P.yaw) * Math.cos(P.pitch));
  flatF.set(-Math.sin(P.yaw), 0, -Math.cos(P.yaw)); right.set(Math.cos(P.yaw), 0, -Math.sin(P.yaw));

  if (P.lunge > 0 && P.punchAt) {
    P.lunge -= dt; const f = P.punchAt, d = f.pos.clone().sub(P.pos), reach = f.r + 2.4;
    if (f.dead) P.lunge = 0;
    else if (d.length() < reach + .8) {
      P.lunge = 0; P.vel.multiplyScalar(-.15); f.vel.addScaledVector(d.normalize(), 30); shake = Math.max(shake, .35);
      pop(f.pos.clone().addScaledVector(d, -f.r), 3, 0xffffff, .18); noise(.16, 900, .35); tone(160, 60, .14, .2); hitStop(.06); hurtFoe(f, 60, 'punch');
    } else P.vel.copy(d.normalize().multiplyScalar(85));
  } else if (P.boosting) {
    want.copy(fwd).multiplyScalar(CFG.boostSpeed).addScaledVector(right, x * CFG.boostSpeed * .35);
    if (up) want.y += 20; if (down) want.y -= 20;
    P.vel.lerp(want, ease(3.2, dt));
  } else if (P.flying) {
    const s = CFG.flySpeed * (P.core === 'firing' ? .35 : 1);
    want.set(0, 0, 0).addScaledVector(flatF, z * s).addScaledVector(right, x * s); want.y = ((up ? 1 : 0) - (down ? 1 : 0)) * s * .8;
    P.vel.lerp(want, ease(P.vel.length() > s * 1.3 ? 2.4 : 5, dt));
  } else {
    want.set(0, 0, 0).addScaledVector(flatF, z * RUN).addScaledVector(right, x * RUN);
    const k = ease(P.ground ? 12 : 3, dt); P.vel.x += (want.x - P.vel.x) * k; P.vel.z += (want.z - P.vel.z) * k; P.vel.y -= GRAV * dt;
  }
  movePlayer(dt);
  if (P.ground && !P.boosting && !up) P.flying = false;

  if (P.boosting && P.vel.length() > 50) for (const f of [...foes]) if (time > f.ramAt && f.pos.distanceTo(P.pos) < f.r + 1.8) {
    f.ramAt = time + .6; shake = Math.max(shake, .4); noise(.2, 700, .35); f.vel.addScaledVector(P.vel, .4); hitStop(.045); hurtFoe(f, 40, 'ram');
  }
  if (time - P.hurtAt > 5 && P.hp < 100) P.hp = Math.min(100, P.hp + 5 * dt);
  P.punchCd -= dt; P.armT -= dt; P.punchT -= dt; P.drained = Math.max(0, P.drained - dt);
}
function punch() {
  if (P.punchCd > 0 || P.core === 'firing') return;
  P.punchCd = .7; P.punchT = .3; P.hand ^= 1; noise(.12, 1500, .12);
  let best = null, bd = 24;
  for (const f of foes) { const d = f.pos.clone().sub(P.pos), l = d.length() - f.r; if (l < bd && (l < 4 || d.normalize().dot(fwd) > .6)) { bd = l; best = f } }
  P.punchAt = best; P.lunge = best ? .4 : 0; if (best) P.flying = true;
}

/* ---------- Camera and aiming ---------- */
function stepCam(dt) {
  const pivot = P.pos.clone().addScaledVector(right, 1.9); pivot.y += 1.75;
  const wantD = (P.boosting ? 10.5 : 8.5) + (W < H ? 2.5 : 0), back = fwd.clone().negate();
  camDist += (wantD - camDist) * ease(5, dt);
  let d = rayWorld(pivot, back, camDist + .5).t - .5; d = clamp(d, .4, camDist);
  camPos.copy(pivot).addScaledVector(back, d); camPos.y = Math.max(.5, camPos.y);
  cam.position.copy(camPos); cam.rotation.set(P.pitch, P.yaw, 0, 'YXZ');
  if (shake > 0) { const s = shake * shake * CFG.shake, t = clock * 34; cam.position.addScaledVector(right, Math.sin(t * 1.7) * s * .32); cam.position.y += Math.sin(t * 2.3) * s * .26; cam.rotation.z += Math.sin(t * 1.1) * s * .022 }
  const portrait = W < H ? 14 : 0, f = 68 + portrait + clamp((P.vel.length() - 30) / 50, 0, 1) * 16 - (P.core === 'charging' ? 8 * P.coreT / CHARGE : 0);
  if (Math.abs(f - cam.fov) > .05) { cam.fov += (f - cam.fov) * ease(6, dt); cam.updateProjectionMatrix() }
  suit.visible = d > 1.6; cam.updateMatrixWorld();
  sun.target.position.set(P.pos.x, 0, P.pos.z); sun.position.set(P.pos.x + 90, 190, P.pos.z + 60);
}
function stepAim() {
  const o = camPos.clone().addScaledVector(fwd, camDist * .8);
  let hit = rayWorld(o, fwd, 420).t;
  locked = null; let best = Infinity;
  for (const f of foes) {
    const t = raySphere(o, fwd, f.pos, f.r, hit); if (t < hit) { hit = t; locked = f; best = -1 }
    if (best < 0) continue;
    const d = f.pos.clone().sub(camPos), l = d.length(); if (l > 230 || l < 3) continue;
    const a = Math.acos(clamp(d.dot(fwd) / l, -1, 1)), lim = CFG.aimHelp * (isTouch ? .085 : .045) + f.r / l;
    if (a < lim && a < best && sees(P.pos, f.pos)) { best = a; locked = f }
  }
  aimPt.copy(o).addScaledVector(fwd, hit);
  if (locked && CFG.aimHelp > 0) aimPt.copy(locked.pos);
}

/* ---------- Weapons ---------- */
const boltPool = [];
function shoot(from, dir, dmg) {                        // enemy shots only
  let m = boltPool.pop(); if (!m) { m = new THREE.Mesh(CUBE, MAT.orange); m.scale.setScalar(.75); scene.add(m) }
  m.visible = true; m.position.copy(from); m.lookAt(from.clone().add(dir));
  bolts.push({ m, p: from.clone(), d: dir.clone(), v: EBOLT, dmg, life: 4.5 });
}
const handPos = i => arms[i].localToWorld(HAND.clone());
/* The hand beam: one steady ray from each hand for as long as fire is held. Each hand carries half the power. */
const rayDir = V(); let rayLen = 60, sparkT = 0;
function handBeam(on, dt) {
  if (!on) { P.firing = false; return }
  const mid = P.pos.clone(); mid.y += .7;
  const to = aimPt.clone().sub(mid), len = to.length(); to.divideScalar(len || 1);
  if (!P.firing) { rayDir.copy(to); rayLen = len; tone(260, 520, .12, .07, 'sawtooth') }
  P.firing = true; P.armT = .25; P.shots += dt;
  rayDir.lerp(to, ease(24, dt)).normalize(); rayLen += (len - rayLen) * ease(24, dt);   // it sweeps to a new target instead of jumping
  const spot = mid.addScaledVector(rayDir, rayLen), power = CFG.beamDmg * (P.drained > 0 ? .5 : 1) * dt / 2; let onFoe = false;
  sparkT -= dt; const spark = sparkT <= 0; if (spark) sparkT = .06;
  rays.forEach((ray, i) => {
    const from = P.pos.clone().addScaledVector(right, i ? .85 : -.85).addScaledVector(fwd, 1.1); from.y += .7;
    const dir = spot.clone().sub(from).normalize(); if (dir.dot(fwd) < .2) dir.copy(fwd);
    const w = rayWorld(from, dir, HAND_RANGE); let t = w.t, foe = null;
    for (const f of foes) { const k = raySphere(from, dir, f.pos, f.r, t); if (k < t) { t = k; foe = f } }
    ray.end.copy(from).addScaledVector(dir, t); ray.hit = !!(foe || w.hit || w.ground);
    if (foe) { onFoe = true; hurtFoe(foe, power, 'beam') }
    else if (w.hit && w.hit.kind === 'crate' && (w.hit.hp -= power) <= 0) breakBlock(w.hit);
    if (spark && ray.hit) chip(ray.end, foe ? MAT.orange.color : MAT.pale.color, 9, rand(.2, .5));
  });
  if (onFoe) P.hits += dt;
}
function drawRays() {                                   // after the pose, so each beam starts exactly at the hand
  rays.forEach((ray, i) => {
    const on = P.firing && suit.visible; ray.m.visible = on; ray.tip.visible = P.firing && ray.hit; if (!P.firing) return;
    const from = handPos(i), len = from.distanceTo(ray.end), k = (P.drained > 0 ? .55 : 1) * (1 + Math.sin(clock * 41 + i * 2) * .1);
    ray.m.position.copy(from).lerp(ray.end, .5); ray.m.lookAt(ray.end);
    ray.glow.scale.set(.42 * k, .42 * k, len); ray.core.scale.set(.17 * k, .17 * k, len);
    ray.tip.position.copy(ray.end); ray.tip.scale.setScalar(.75 * k); ray.tip.rotation.set(clock * 7, clock * 9 + i, 0);
  });
}
let hum = null;
function beamSound(on) {                                // one held note, faded in and out so it never clicks
  if (!ac) return;
  if (!hum && on) {
    const v = ac.createGain(), f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900; v.gain.value = 0;
    for (const [hz, type] of [[176, 'sawtooth'], [264, 'triangle'], [179, 'sawtooth']]) { const o = ac.createOscillator(); o.type = type; o.frequency.value = hz; o.connect(f); o.start() }
    f.connect(v).connect(out); hum = { v, on: false };
  }
  if (hum && hum.on !== on) { hum.on = on; hum.v.gain.setTargetAtTime(on ? .075 : 0, ac.currentTime, on ? .02 : .04) }
}
function stepWeapons(dt) {
  const fire = btn.fire || tch.fire, core = btn.core || key.KeyE || tch.core;
  handBeam(fire && P.core === 'idle' && P.lunge <= 0, dt);
  if (!core) P.latch = false;
  if (P.core === 'idle') {
    if (core && !P.latch) {
      if (P.drained > 0) P.latch = true;
      else if (P.cells > 0) { P.core = 'charging'; P.coreT = 0; tone(90, 620, CHARGE, .16, 'sawtooth') }
      else { P.latch = true; tone(150, 90, .18, .12); say('Core empty', `Destroy ${CFG.refill - P.refill} more to refill one blast`, 1.8) }
    }
  } else if (P.core === 'charging') {
    P.coreT += dt; P.armT = 0;
    if (!core) { P.core = 'idle'; tone(300, 80, .15, .08) }            // letting go early costs nothing
    else if (P.coreT >= CHARGE) { P.core = 'firing'; P.coreT = 0; P.latch = true; P.cells--; P.blasts++; drawCells(); shake = 1; noise(1.4, 2600, .5); tone(75, 45, BEAM, .35, 'sawtooth') }
  } else {
    P.coreT += dt; shake = Math.max(shake, .55);
    const from = P.pos.clone().addScaledVector(fwd, .6); from.y += .5;
    const aim = camPos.clone().addScaledVector(fwd, 320), solid = b => b.kind === 'tower' || b.kind === 'plat';
    const ct = rayWorld(camPos, fwd, 320, solid).t; aim.copy(camPos).addScaledVector(fwd, Math.max(ct, camDist + 6));
    const dir = aim.sub(from).normalize(), w = rayWorld(from, dir, 320, solid), len = Math.min(w.t, dir.y < -1e-6 ? from.y / -dir.y : 320);
    P.vel.addScaledVector(dir, -14 * dt);
    for (const b of [...blocks]) if (!solid(b) && rayBox(from, dir, b.min, b.max, len, 1.6) < Infinity) breakBlock(b);
    for (const f of [...foes]) if (raySphere(from, dir, f.pos, f.r + BEAM_R, len + 2) < Infinity) hurtFoe(f, CFG.coreDmg / BEAM * dt, 'core');
    for (let i = bolts.length; i--;) if (raySphere(from, dir, bolts[i].p, BEAM_R + 1, len) < Infinity) dropBolt(i);
    const k = Math.min(1, P.coreT / .08, (BEAM - P.coreT) / .18), wob = 1 + Math.sin(time * 70) * .12, end = from.clone().addScaledVector(dir, len);
    beam.visible = true; beam.position.copy(from).addScaledVector(dir, len / 2); beam.lookAt(end);
    beamOut.scale.set(3.6 * k * wob, 3.6 * k * wob, len); beamIn.scale.set(1.5 * k, 1.5 * k, len + .2);
    beamOut.rotation.z += dt * 9; beamIn.rotation.z -= dt * 6;
    if (len < 318) { chip(end, MAT.plat.color, 18, rand(.4, 1.1)); if (Math.random() < .3) pop(end, 7, 0xffffff, .15) }
    if (P.coreT >= BEAM) { P.core = 'idle'; P.drained = CFG.drain; beam.visible = false; tone(400, 50, .6, .1, 'sawtooth') }
  }
  chargeCube.visible = P.core === 'charging';
  if (chargeCube.visible) { const k = P.coreT / CHARGE; chargeCube.position.copy(P.pos).addScaledVector(fwd, 1.5); chargeCube.position.y += .5; chargeCube.scale.setScalar(.2 + k * 1.5); chargeCube.rotation.set(time * 9, time * 7, 0) }
}
function dropBolt(i) { const b = bolts[i]; b.m.visible = false; boltPool.push(b.m); bolts.splice(i, 1) }
function stepBolts(dt) {
  for (let i = bolts.length; i--;) {
    const b = bolts[i], w = rayWorld(b.p, b.d, b.v * dt), k = raySphere(b.p, b.d, P.pos, 1.45, w.t), me = k < Infinity, at = b.p.clone().addScaledVector(b.d, me ? k : w.t);
    b.life -= dt;
    if (me) { hurtMe(b.dmg); dropBolt(i) }
    else if (w.hit || w.ground) { pop(at, 1.1, 0xff9a6a, .14); dropBolt(i) }
    else if (b.life <= 0) dropBolt(i);
    else { b.p.copy(at); b.m.position.copy(at) }
  }
}
function hurtMe(d) {
  if (mode !== 'play') return;
  P.hurtAt = time; $('hurt').style.opacity = CFG.lessFlash ? .35 : .85; shake = Math.max(shake, .4); noise(.2, 800, .3); tone(200, 70, .2, .14);
  if (CFG.noDamage) return;
  P.hp -= d; if (P.hp <= 0) die();
}

/* ---------- Targets and enemies ---------- */
const KIND = {
  /* rest: seconds between attacks. warn: how long the eye glows white first. shots x fan: bolts per attack. hit: damage multiplier. */
  target: { hp: 20, r: 2.2, pts: 50, worth: 1 },
  drone:  { hp: 40, r: 2, pts: 100, worth: 1, rest: [1.1, 2.1], warn: .4, burst: 1, fan: 1, hit: 1 },
  sentry: { hp: 90, r: 2.6, pts: 150, worth: 1, rest: [1.6, 2.6], warn: .45, burst: 3, fan: 1, hit: 1 },
  heavy:  { hp: 1400, r: 5.2, pts: 600, worth: 3, rest: [1.5, 2.4], warn: .7, burst: 3, fan: 5, hit: 1.6 },
};
function spawn(kind, pos) {
  const k = KIND[kind], m = new THREE.Group(), skin = lam(0x2b3236), eye = flat(0xff5a1a), top = new THREE.Group(); m.add(top);
  if (kind === 'target') { box(3.4, 3.4, .7, eye, 0, 0, 0, top); box(2.1, 2.1, .8, MAT.white, 0, 0, 0, top); box(.9, .9, .9, eye, 0, 0, 0, top) }
  if (kind === 'drone') { box(2, 1.7, 2, skin, 0, 0, 0, top); box(1.3, .5, .2, eye, 0, .1, 1.05, top); box(.5, 1, 2.8, skin, -1.6, 0, 0, top); box(.5, 1, 2.8, skin, 1.6, 0, 0, top); box(.3, .5, .9, eye, -1.6, 0, -1.2, top); box(.3, .5, .9, eye, 1.6, 0, -1.2, top) }
  if (kind === 'sentry') { box(3.6, 1.4, 3.6, skin, 0, -1.6, 0, m); box(2.6, 2, 2.6, skin, 0, .3, 0, top); box(.7, .7, 2.6, skin, -.7, .4, 1.8, top); box(.7, .7, 2.6, skin, .7, .4, 1.8, top); box(1.8, .4, .2, eye, 0, 1, 1.35, top) }
  if (kind === 'heavy') { box(7, 7, 6, skin, 0, 0, 0, top); box(5, 1.1, .4, eye, 0, 1.6, 3.1, top); box(3, 4, 5, skin, -5, .4, .6, top); box(3, 4, 5, skin, 5, .4, .6, top); box(1.6, 1.6, .4, eye, -5, .4, 3.2, top); box(1.6, 1.6, .4, eye, 5, .4, 3.2, top); box(4, 1.6, 4, skin, 0, -4.2, 0, top) }
  m.position.copy(pos); scene.add(m);
  foes.push({ kind, ...k, max: k.hp, pos: pos.clone(), vel: V(), m, top, skin, eye, cd: rand(1.5, 3.2), wind: 0, shots: 0, fresh: true, flash: 0, heat: 0, tick: 0, ramAt: 0, orbit: Math.random() < .5 ? -1 : 1, alt: rand(4, 20), dist: rand(28, 48), seed: rand(0, 99), dead: false });
  pop(pos, k.r * 3, 0xff9a6a, .4);
}
function hurtFoe(f, d, how) {
  if (f.dead) return;
  f.hp -= d; if (how === 'beam') f.heat = .08; else f.flash = .09; hitMark = .14; hitKill = f.hp <= 0;
  if (how === 'beam') { if (time > f.tick) { f.tick = time + .11; tone(1200 - 500 * f.hp / f.max, 900, .03, .03) } }   // the tick climbs as the target gets weaker
  else if (how !== 'core') tone(1300, 900, .03, .04);
  if (f.hp > 0) return;
  f.dead = true; foes.splice(foes.indexOf(f), 1); scene.remove(f.m); f.skin.dispose(); f.eye.dispose();
  burst(f.pos, f.r * 2.4, 0xffb48c); if (f.kind === 'heavy') { burst(f.pos, 18, 0xffffff); shake = 1; hitStop(.12) }
  noise(f.kind === 'heavy' ? 1 : .35, 1400, .4); P.score += f.pts; P.kills++;
  if (how !== 'core' && P.cells < CFG.cells) {          // core kills never refill the core
    P.refill += f.worth;
    if (P.refill >= CFG.refill) { P.refill = 0; P.cells++; say('Core blast ready', 'You earned one back', 1.6); tone(440, 880, .25, .14, 'triangle') }
    drawCells();
  }
}
const tmp = V();
function stepFoes(dt) {
  for (const f of foes) {
    f.flash -= dt; f.heat -= dt; f.skin.emissive.setHex(f.flash > 0 ? (CFG.lessFlash ? 0x3a3a3a : 0xbbbbbb) : f.heat > 0 ? 0x34508c : 0);
    tmp.copy(P.pos).sub(f.pos); const dist = tmp.length(), see = f.kind !== 'target' && dist < 130 && sees(f.pos, P.pos);
    if (f.kind === 'target') { f.top.rotation.y = Math.atan2(tmp.x, tmp.z); f.m.position.y = f.pos.y + Math.sin(time * 1.6 + f.seed) * .3; f.vel.multiplyScalar(1 - ease(5, dt)); continue }
    if (f.kind === 'drone' || f.kind === 'heavy') {
      const big = f.kind === 'heavy', keep = big ? 48 : f.dist, sp = big ? 9 : 21; tmp.y = 0; const l = tmp.length() || 1; tmp.divideScalar(l);
      want.set(-tmp.z, 0, tmp.x).multiplyScalar(f.orbit * (big ? .5 : .75)).addScaledVector(tmp, clamp((l - keep) / 14, -1, 1)).multiplyScalar(sp);
      want.y = clamp((big ? Math.max(8, P.pos.y * .6) : clamp(P.pos.y + f.alt - 8 + Math.sin(time + f.seed) * 4, 4, 120)) - f.pos.y, -1, 1) * sp * .7;
      for (const o of foes) if (o !== f && o.kind !== 'target') { const s = o.pos.distanceTo(f.pos); if (s < f.r + o.r + 4) want.addScaledVector(f.pos.clone().sub(o.pos), 6 / (s + .1)) }
      f.vel.lerp(want, ease(1.8, dt)); f.pos.addScaledVector(f.vel, dt); f.pos.y = Math.max(f.r, f.pos.y);
      for (const b of [...blocks]) {
        const nx = clamp(f.pos.x, b.min.x, b.max.x), ny = clamp(f.pos.y, b.min.y, b.max.y), nz = clamp(f.pos.z, b.min.z, b.max.z), dx = f.pos.x - nx, dy = f.pos.y - ny, dz = f.pos.z - nz, q = Math.hypot(dx, dy, dz);
        if (q >= f.r) continue;
        if (big && b.kind !== 'tower' && b.kind !== 'plat') { breakBlock(b); continue }
        if (q < .001) { f.pos.y = b.max.y + f.r; continue }
        f.pos.x += dx / q * (f.r - q); f.pos.y += dy / q * (f.r - q); f.pos.z += dz / q * (f.r - q); if (Math.random() < .03) f.orbit *= -1; f.vel.y += 14 * dt;
      }
    }
    f.m.position.copy(f.pos); f.top.lookAt(tmp.copy(P.pos).setY(f.kind === 'heavy' ? f.pos.y + (P.pos.y - f.pos.y) * .4 : P.pos.y));
    /* Every attack is announced: the eye turns white just before the shot. */
    if (f.wind > 0) {
      f.wind -= dt * CFG.enemyRate; f.eye.color.setHex(0xffffff);
      if (f.wind <= 0) {
        const lead = P.pos.clone().addScaledVector(P.vel, dist / EBOLT * rand(.4, 1)), n = f.fan;
        if (f.fresh) { f.fresh = false; lead.x += f.orbit * 7; lead.y += 4 }          // the first shot is a near miss, so you learn where it came from
        for (let i = 0; i < n; i++) {
          const o = f.pos.clone(), d = lead.clone().sub(o).normalize(); if (n > 1) { const a = (i - 2) * .11, c = Math.cos(a), s = Math.sin(a); d.set(d.x * c - d.z * s, d.y + rand(-.05, .05), d.x * s + d.z * c).normalize() }
          o.addScaledVector(d, f.r + .4); shoot(o, d, CFG.enemyDmg * f.hit);
        }
        tone(300, 120, .14, clamp(9 / dist, .02, .12)); f.shots--;
        f.eye.color.setHex(0xff5a1a); if (f.shots > 0) f.wind = f.kind === 'heavy' ? .32 : .16; else f.cd = rand(...f.rest);
      }
    } else if ((f.cd -= dt * CFG.enemyRate) <= 0 && see) { f.wind = f.warn; f.shots = f.burst }
  }
}
const tops = () => blocks.filter(b => b.kind === 'plat' || (b.kind === 'tower' && b.max.y < 60 && b.max.x - b.min.x > 10 && b.max.z - b.min.z > 10)).sort(() => Math.random() - .5);
function freeSpot(a, b, y0, y1, r) {
  for (let k = 0; k < 60; k++) { const t = rand(0, 6.283), d = rand(a, b), p = V(clamp(P.pos.x + Math.cos(t) * d, -240, 240), rand(y0, y1), clamp(P.pos.z + Math.sin(t) * d, -240, 240)); if (blocks.every(q => p.x < q.min.x - r || p.x > q.max.x + r || p.y < q.min.y - r || p.y > q.max.y + r || p.z < q.min.z - r || p.z > q.max.z + r)) return p }
  return V(P.pos.x, 100, P.pos.z);
}
const frontSpot = i => {                                // the first targets are straight ahead, so there is something to shoot at once
  for (let k = 0; k < 40; k++) { const p = V((i - 1.5) * 11 + rand(-3, 3), 4 + i % 2 * 5 + k * .5, -rand(26, 46)); if (sees(V(0, 3, 0), p) && blocks.every(b => rayBox(p, DOWN, b.min, b.max, .01, 3) === Infinity)) return p }
  return freeSpot(25, 60, 3, 8, 3);
};
const PLAN = n => n === 1 ? { target: 10 } : n === 2 ? { drone: 4 } : n === 3 ? { drone: 5, sentry: 2 } : n === 4 ? { heavy: 1, drone: 4 }
  : { drone: Math.min(12, n), sentry: Math.min(6, n - 3), heavy: Math.min(4, Math.floor((n - 2) / 2)) };
const TIP = { 1: 'Shoot the orange targets', 2: 'Drones shoot back. Their eye turns white first', 3: 'Sentries are waiting on the rooftops', 4: 'A heavy is here. This is what the core blast is for' };
function startWave(n) {
  wave = n; waveGap = 0; const p = PLAN(n), t = tops();
  for (let i = 0; i < (p.target || 0); i++) {
    if (i < 4) spawn('target', frontSpot(i));
    else if (i < 7 && t.length) { const b = t.pop(); spawn('target', V((b.min.x + b.max.x) / 2, b.max.y + 2.8, (b.min.z + b.max.z) / 2)) }
    else spawn('target', freeSpot(40, 110, 20, 60, 3));
  }
  for (let i = 0; i < (p.drone || 0); i++) spawn('drone', freeSpot(80, 125, 12, 45, 3));
  for (let i = 0; i < (p.sentry || 0) && t.length; i++) { const b = t.pop(); spawn('sentry', V((b.min.x + b.max.x) / 2, b.max.y + 2.4, (b.min.z + b.max.z) / 2)) }
  for (let i = 0; i < (p.heavy || 0); i++) spawn('heavy', freeSpot(85, 130, 10, 24, 7));
  say('Wave ' + n, TIP[n] || 'More of everything', 3.2); tone(220, 440, .3, .12, 'triangle');
}
function stepWaves(dt) {
  if (foes.length) return;
  if (!waveGap) { waveGap = 3.5; P.hp = Math.min(100, P.hp + 35); P.score += wave * 100; say('Wave clear', 'Suit repaired', 2.2); tone(520, 1040, .35, .12, 'triangle') }
  else if ((waveGap -= dt) <= 0) startWave(wave + 1);
}

/* ---------- Suit animation ---------- */
function poseSuit(dt) {
  suit.position.copy(P.pos); suit.position.y -= .1; suit.rotation.y = P.yaw;
  const f = P.vel.dot(flatF), s = P.vel.dot(right), air = P.flying, sp = clamp(P.vel.length() / CFG.boostSpeed, 0, 1);
  const tx = P.boosting || P.lunge > 0 ? -(1.35 * sp) + P.pitch * sp : air ? -clamp(f / 40, -.45, .5) : -clamp(f / 60, -.2, .2);
  const k = ease(8, dt);
  body.rotation.x += (tx - body.rotation.x) * k; body.rotation.z += (-clamp(s / 45, -.6, .6) - body.rotation.z) * k;
  body.position.y = air ? Math.sin(time * 2.4) * .08 : 0;
  suit.updateMatrixWorld(true);
  const inv = body.getWorldQuaternion(new THREE.Quaternion()).invert(), step = Math.sin(time * 11) * clamp(Math.hypot(f, s) / RUN, 0, 1);
  arms.forEach((a, i) => {
    const swing = P.punchT > 0 && i === P.hand, aim = swing || P.armT > 0;
    if (aim) { const o = a.getWorldPosition(V()), d = (swing ? fwd.clone() : aimPt.clone().sub(o).normalize()).applyQuaternion(inv); Q.setFromUnitVectors(DOWN, d) }
    else if (P.core !== 'idle') Q.setFromEuler(E.set(-.5, 0, i ? 1.1 : -1.1));
    else Q.setFromEuler(E.set(air ? .25 : (i ? step : -step) * .7, 0, (i ? 1 : -1) * (air ? .35 : .1)));
    a.quaternion.slerp(Q, ease(aim ? 26 : 9, dt));
  });
  legs.forEach((l, i) => { l.rotation.x += ((air ? .12 + (i ? .14 : 0) * (1 - sp) : (i ? -step : step) * .8) - l.rotation.x) * ease(12, dt) });
  const thrust = air ? .35 + sp * 2 + (key.Space || tch.up ? .6 : 0) : 0;
  const jet = (m, on, top, size) => { m.visible = on; const h = Math.max(.001, thrust * rand(.85, 1.15) * size); m.scale.y = h; m.position.y = top - h / 2 };
  footJets.forEach(m => jet(m, air, -1.23, 1));
  handJets.forEach((m, i) => jet(m, air && P.armT <= 0 && P.core === 'idle' && !(P.punchT > 0 && i === P.hand), -1.3, .62));   // a hand that fires is not pushing
  coreMat.color.setHex(P.core !== 'idle' ? 0xffffff : P.cells && P.drained <= 0 ? 0x1f5bff : 0x5d676c);
  const g0 = rayWorld(P.pos, DOWN, 400).t; spot.position.set(P.pos.x, P.pos.y - g0 + .06, P.pos.z); spot.rotation.y = P.yaw; const q = 1.6 + g0 * .02; spot.scale.set(q, .05, q);
}

/* ---------- On-screen info ---------- */
function drawCells() {
  P.cells = Math.min(P.cells, CFG.cells);
  $('cells').innerHTML = Array.from({ length: CFG.cells }, (_, i) => `<i class="${i < P.cells ? 'full' : ''}"><b style="width:${i === P.cells ? P.refill / CFG.refill * 100 : 0}%"></b></i>`).join('');
  $('corenum').textContent = `${P.cells} of ${CFG.cells}`;
}
const txt = (id, s) => { const e = $(id); if (e.textContent !== s) e.textContent = s };
function drawHud(dt) {
  txt('hpnum', String(Math.max(0, Math.ceil(P.hp)))); $('hpfill').style.width = clamp(P.hp, 0, 100) + '%'; $('hpfill').classList.toggle('low', P.hp < 30);
  txt('score', String(P.score)); txt('fly', `${Math.round(P.vel.length() * 3.6)} km/h, ${Math.max(0, Math.round(P.pos.y - HALF.y))} m up`);
  txt('wave', 'Wave ' + wave); txt('left', foes.length ? `${foes.length} left` : 'Clear');
  $('cells').classList.toggle('drained', P.drained > 0);
  txt('corenote', P.drained > 0 ? `Suit recovering ${P.drained.toFixed(1)}` : P.cells < CFG.cells ? `${CFG.refill - P.refill} kills to refill` : 'Full');
  $('hurt').style.opacity = Math.max(0, $('hurt').style.opacity - dt * 2.2);
  if (msgT > 0 && (msgT -= dt) <= 0) $('msg').classList.remove('on');
  hitMark -= dt;

  g.clearRect(0, 0, W, H); const cx = W / 2, cy = H / 2;
  for (const f of foes) {
    tmp.copy(f.pos).project(cam); const back = tmp.z > 1; let x = tmp.x, y = -tmp.y; if (back) { x = -x; y = -y }
    const sx = cx + x * cx, sy = cy + y * cy;
    if (!back && Math.abs(x) < 1 && Math.abs(y) < 1) {
      const far = f.pos.distanceTo(cam.position), px = f.r / far * H / Math.tan(cam.fov * Math.PI / 360) / 2;
      if (far > 70) { g.strokeStyle = '#e8480c'; g.lineWidth = 2; const s = Math.max(9, px * 1.25); g.strokeRect(sx - s, sy - s, s * 2, s * 2) }
      if (f.hp < f.max || f.kind === 'heavy') { const w = f.kind === 'heavy' ? 110 : 44, by = sy - px - 16; g.fillStyle = '#1d2326aa'; g.fillRect(sx - w / 2, by, w, 7); g.fillStyle = '#ff5a1a'; g.fillRect(sx - w / 2, by, w * clamp(f.hp / f.max, 0, 1), 7) }
    } else {                                              // arrow at the edge for enemies out of view
      const a = Math.atan2(y * cy, x * cx), rx = isTouch && W > H ? cx * .46 : Math.min(cx - 26, 420), ry = isTouch ? cy * .42 : Math.min(cy - 26, 300), k = 1 / Math.max(Math.abs(Math.cos(a)) / rx, Math.abs(Math.sin(a)) / ry);
      g.save(); g.translate(cx + Math.cos(a) * k, cy + Math.sin(a) * k); g.rotate(a); g.fillStyle = f.wind > 0 ? '#fff' : '#e8480c'; g.strokeStyle = '#1d2326'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(12, 0); g.lineTo(-7, -9); g.lineTo(-7, 9); g.closePath(); g.fill(); g.stroke(); g.restore();
    }
  }
  const col = locked ? '#e8480c' : '#1d2326';
  for (const [c, w] of [['#fbf6ea', 5], [col, 2.5]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(cx + a * 8, cy + b * 8); g.lineTo(cx + a * 17, cy + b * 17) } g.stroke() }
  if (hitMark > 0) { g.strokeStyle = hitKill ? '#e8480c' : '#fff'; g.lineWidth = hitKill ? 5 : 3; g.beginPath(); for (const a of [-1, 1]) for (const b of [-1, 1]) { g.moveTo(cx + a * 10, cy + b * 10); g.lineTo(cx + a * 20, cy + b * 20) } g.stroke() }
  if (P.core === 'charging') { const k = P.coreT / CHARGE, s = 34; g.fillStyle = '#1d232655'; g.fillRect(cx - s, cy + 30, s * 2, 9); g.fillStyle = '#1f5bff'; g.fillRect(cx - s, cy + 30, s * 2 * k, 9) }
  if (locked && !(P.core === 'firing')) { tmp.copy(locked.pos).project(cam); if (tmp.z < 1) { const x = cx + tmp.x * cx, y = cy - tmp.y * cy; g.fillStyle = '#1f5bff'; g.fillRect(x - 4, y - 4, 8, 8) } }
}

/* ---------- Game flow ---------- */
const show = id => { for (const p of ['menu', 'pause', 'dead', 'tune']) $(p).hidden = p !== id; $('hud').hidden = !(mode === 'play' || mode === 'pause'); if (mode === 'play' && document.activeElement) document.activeElement.blur() };
const free = () => { freedAt = performance.now(); if (document.pointerLockElement) document.exitPointerLock() };
function clearFoes() { foes.forEach(f => scene.remove(f.m)); foes = []; while (bolts.length) dropBolt(0) }
function begin(at = 1) {
  audioOn(); clearFoes(); buildWorld(); letGo(); tch.boost = false; $('bBoost').classList.remove('on');
  Object.assign(P, { yaw: 0, pitch: 0, hp: 100, hurtAt: -9, flying: false, ground: true, firing: false, armT: 0, punchCd: 0, punchT: 0, punchAt: null, lunge: 0, cells: CFG.cells, refill: 0, drained: 0, core: 'idle', coreT: 0, latch: true, score: 0, kills: 0, shots: 0, hits: 0, blasts: 0, t: 0 }); freeze = shake = 0;
  P.pos.set(0, HALF.y, 0); P.vel.set(0, 0, 0); beam.visible = false; mode = 'play'; show(''); drawCells(); startWave(at); grab();
}
function pause() { if (mode !== 'play') return; mode = 'pause'; letGo(); show('pause'); free() }
function resume() { audioOn(); mode = 'play'; P.latch = true; show(''); drawCells(); grab() }
function die() {
  mode = 'dead'; burst(P.pos, 7, 0xffffff); noise(.9, 900, .5); suit.visible = false; beam.visible = chargeCube.visible = false; free(); letGo();
  const best = Math.max(P.score, load('kestrel.best', 0)); save('kestrel.best', best);
  $('result').textContent = `You reached wave ${wave} with ${P.score} points. Best score: ${best}.`;
  $('stats').innerHTML = [['Time', `${Math.floor(P.t / 60)}:${String(Math.floor(P.t % 60)).padStart(2, '0')}`], ['Kills', P.kills], ['Beam on target', P.shots ? Math.round(P.hits / P.shots * 100) + '%' : 'not used'], ['Core blasts used', P.blasts]].map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join(''); show('dead');
}
let tuneBack = 'menu';
function openTune() { if (mode === 'play') { mode = 'pause'; letGo(); free() } tuneBack = mode === 'menu' ? 'menu' : mode === 'dead' ? 'dead' : 'pause'; drawTune(); show('tune') }
function closeTune() { keep(); drawCells(); show(tuneBack) }
const nice = v => String(+(+v).toFixed(2));
function drawTune() {
  const now = Object.entries(FEEL).find(([, f]) => feelKeys.every(k => CFG[k] === (f[k] ?? DEF[k])));
  $('feel').innerHTML = Object.keys(FEEL).map(n => `<button data-f="${n}" aria-pressed="${!!now && now[0] === n}">${n}</button>`).join('');
  $('sliders').innerHTML = TUNE.map(([k, name, a, b, s]) => `<label for="s_${k}"><span>${name}</span><input id="s_${k}" type="range" min="${a}" max="${b}" step="${s}" value="${+CFG[k]}"><output id="o_${k}">${nice(CFG[k])}</output></label>`).join('')
    + `<div class="checks"><label for="s_no"><input id="s_no" type="checkbox" ${CFG.noDamage ? 'checked' : ''}>Take no damage</label><label for="s_fl"><input id="s_fl" type="checkbox" ${CFG.lessFlash ? 'checked' : ''}>Fewer flashes</label></div>`;
  for (const [k] of TUNE) $('s_' + k).oninput = e => { CFG[k] = +e.target.value; $('o_' + k).textContent = nice(CFG[k]); if (feelKeys.includes(k)) for (const b of $('feel').children) b.setAttribute('aria-pressed', false) };
  $('s_no').onchange = e => CFG.noDamage = e.target.checked; $('s_fl').onchange = e => CFG.lessFlash = e.target.checked;
  $('waves').innerHTML = [1, 2, 3, 4, 5, 6, 8, 10].map(n => `<button data-n="${n}" aria-label="Wave ${n}">${n}</button>`).join('');
}
$('waves').onclick = e => { const n = +e.target.dataset.n; if (n) { keep(); begin(n) } };
$('feel').onclick = e => { const f = FEEL[e.target.dataset.f]; if (!f) return; for (const k of feelKeys) CFG[k] = f[k] ?? DEF[k]; keep(); drawTune() };
$('tuneDone').onclick = closeTune;
$('tuneReset').onclick = () => { Object.assign(CFG, DEF); keep(); drawTune() };
$('tuneCopy').onclick = async e => { const b = e.currentTarget; let ok = true; try { await navigator.clipboard.writeText(JSON.stringify(CFG)) } catch { ok = false } b.textContent = ok ? 'Copied' : 'Could not copy'; setTimeout(() => b.textContent = 'Copy settings', 1400) };
function toggleSound() { muted = !muted; save('kestrel.muted', muted); if (out) out.gain.value = muted ? 0 : .5; soundLabel() }
const keyed = (s, k) => isTouch ? s : `${s} (${k})`;     // the mouse is busy aiming, so on a computer these work by key
function soundLabel() { $('tSound').textContent = keyed(muted ? 'Muted' : 'Sound', 'M') }
soundLabel(); $('tTune').textContent = keyed('Tune', 'T'); $('tPause').textContent = keyed('Pause', 'P');
$('start').onclick = () => begin(1); $('again').onclick = () => begin(1); $('pRestart').onclick = () => begin(1);
$('resume').onclick = resume; $('pTune').onclick = $('dTune').onclick = $('tTune').onclick = openTune; $('tPause').onclick = pause;
$('tSound').onclick = e => { toggleSound(); e.currentTarget.blur() };
{ const b = load('kestrel.best', 0); $('best').textContent = b ? `Your best score: ${b}` : 'Early draft: plain boxes on a flat map, built to test how it feels.' }

/* ---------- Loop ---------- */
function step(dt) {
  const real = dt; clock += real; shake = Math.max(0, shake - real * 2.2);
  if (freeze > 0 && mode !== 'pause') { freeze = Math.max(0, freeze - real); dt *= .06 }
  time += dt;
  if (mode === 'play') { P.t += dt; stepPlayer(dt); stepCam(dt); stepAim(); stepWeapons(dt); stepFoes(dt); stepBolts(dt); if (mode === 'play') { stepWaves(dt); poseSuit(dt) } }
  if (mode !== 'play') P.firing = false;
  drawRays(); beamSound(P.firing);
  if (mode !== 'pause') stepFx(dt);
  if (mode === 'menu') {                                  // the suit hovers beside the menu
    P.pos.set(0, 9 + Math.sin(time) * .4, 0); P.vel.set(0, 0, 0); P.flying = true; P.yaw = Math.PI + .55 + Math.sin(time * .3) * .35;
    flatF.set(-Math.sin(P.yaw), 0, -Math.cos(P.yaw)); right.set(Math.cos(P.yaw), 0, -Math.sin(P.yaw)); poseSuit(dt);
    cam.position.set(W > 800 ? -2.4 : 0, 9.6, W > 800 ? 7.4 : 11); cam.rotation.set(-.04, 0, 0);
    sun.target.position.set(0, 0, 0); sun.position.set(90, 190, 60);
  }
  if (mode === 'play') drawHud(real); else if (mode === 'dead' || mode === 'menu') g.clearRect(0, 0, W, H);
}
let last = 0, slow = 0, frames = 0;
function frame(t) {
  requestAnimationFrame(frame);
  const raw = (t - last) / 1000; last = t; const dt = clamp(raw, .001, 1 / 30);
  step(dt); gl.render(scene, cam);
  if (mode === 'play' && raw < .5) {                      // slow device: drop shadows first, then sharpness
    slow += raw; if (++frames >= 90) { const avg = slow / frames; slow = frames = 0; if (avg > 1 / 38) { if (sun.castShadow && gl.shadowMap.enabled) sun.castShadow = false; else if (quality > .75) { quality = Math.max(.75, quality * .8); resize() } } }
  }
}
buildWorld(); drawCells(); show('menu'); requestAnimationFrame(frame);
window.GAME = { P, CFG, step, begin, spawn, get foes() { return foes }, get bolts() { return bolts }, get blocks() { return blocks }, get mode() { return mode }, get freeze() { return freeze }, get shake() { return shake }, get wave() { return wave }, clearFoes };
}
