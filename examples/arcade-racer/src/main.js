import * as T from 'three';
import * as R from './engine.js';
import { buildWorld } from './world.js';
import { makeCar, Car, collide } from './cars.js';
import { Audio } from './audio.js';

const $ = (id) => document.getElementById(id);
const clamp = R.clamp, PI = Math.PI;
const turnA = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const aheadV = (a, out = new T.Vector3()) => out.set(Math.cos(a), 0, -Math.sin(a));
const fmt = (t) => { if (!t || !isFinite(t)) return '—'; const m = Math.floor(t / 60); return `${m}:${(t - m * 60).toFixed(1).padStart(4, '0')}`; };

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* storage unavailable (private mode, some file:// setups) */ } },
};
const errBox = $('error');
addEventListener('error', (e) => { errBox.style.display = 'block'; errBox.textContent = '⚠ ' + (e.message || e.error); });

// ---------------------------------------------------------------- renderer
const renderer = new T.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
$('app').appendChild(renderer.domElement);
const scene = new T.Scene();
const camera = new T.PerspectiveCamera(56, 1, .3, 900);

const GOLDEN = { height: 24, turn: -72, color: 0xffc080, strength: 4.3, zenith: 0x3f6fae, horizon: 0xf3c79a, ground: 0x9a9680, clouds: .55, ambient: .65, shadowSize: 2048, shadowFar: 130 };
const race = R.createRace(renderer, scene, camera, { ...GOLDEN, haze: .0016, bloom: .35, shutter: 1 / 90, mirrorSize: 256, dust: 0xffffff });
const fx = race.fx;
const audio = new Audio();

// ---------------------------------------------------------------- state
let state = 'loading';            // title | countdown | racing | paused | photo | results
let mode = 'race';                // race | time
let world = null, player = null, rivals = [], cars = [];
let raceTime = 0, countT = 0, countStage = -1, goTimer = 0;
let camMode = 0, camLook = 0;
let prevLap = 1, prevBest = 0, lastLapStamp = 0, ttLaps = [];
let playerFinished = false, finishTimer = 0;
let storedBest = parseFloat(store.get('sa_bestLap', 0)) || 0;
let settingsFrom = 'title', photoFrom = 'title';
let lastScrape = 0, fpsEma = 60, fpsT = 0, samples = 0;
const keys = {}, touch = { gas: false, brake: false, left: false, right: false, drift: false, nitro: false };
const coarse = matchMedia('(pointer: coarse)').matches;

const fxObj = {
  get raceTime() { return raceTime; },
  onFinish(car) {
    if (car === player) { playerFinished = true; finishTimer = 2.6; toast('FINISH!'); audio.countBeep(true); }
    else if (car.ai) toast(`${car.name} finished P${rankOf(car)}`);
  },
  scrape(car) {
    if (car !== player) return;
    const now = performance.now(); if (now - lastScrape > 280) { lastScrape = now; audio.thud(); }
  },
};

function toast(msg, ms = 2200) {
  const el = $('toast'); el.textContent = msg; el.style.opacity = 1;
  clearTimeout(toast._t); toast._t = setTimeout(() => el.style.opacity = 0, ms);
}

// ---------------------------------------------------------------- cars
const RIVAL_DEFS = [
  ['VEX', 0xff2fb3, .97], ['NOVA', 0x27e6ff, 1.01], ['KAI', 0xffd23c, .93],
  ['MIRA', 0xb6ff3c, .95], ['OTTO', 0xff5e3c, .90], ['SOL', 0x7b2ff7, .99], ['ZEPHYR', 0xfff6e9, .87],
];
const PAINTS = [0xff2fb3, 0x27e6ff, 0xffd23c, 0xb6ff3c, 0xff5e3c, 0x7b2ff7, 0xfff6e9, 0xe33f2e];
let paintMat = null, headlights = null;

function addJets(mesh) {
  mesh.userData.jets = (mesh.pipes ?? [[-2.42, .33, -.37], [-2.42, .33, .37]]).map((p) => {
    const f = R.flame(); f.position.set(...p); mesh.add(f); return f;
  });
}

function createCars() {
  const myColor = parseInt(store.get('sa_color', PAINTS[0]));
  const pMesh = makeCar(myColor);
  race.add(pMesh); // player first: gets live reflections + ripples
  addJets(pMesh);
  pMesh.traverse((o) => { if (!paintMat && o.isMesh && o.material?.isMeshPhysicalMaterial && o.material.clearcoat > 0) paintMat = o.material; });
  player = new Car(pMesh, world.road, { name: 'YOU', totalLaps: 3 });
  rivals = RIVAL_DEFS.map(([name, color, skill]) => {
    const m = makeCar(color); race.add(m); addJets(m);
    return new Car(m, world.road, { ai: true, skill, name, totalLaps: 3 });
  });
  cars = [player, ...rivals];
  // night headlights ride on the player car
  headlights = new T.Group();
  for (const z of [-.6, .6]) {
    const sp = new T.SpotLight(0xfff2dc, 0, 130, .42, .7, 1.1);
    sp.position.set(2.2, .8, z); sp.target.position.set(26, 0, z * 2);
    headlights.add(sp, sp.target);
  }
  pMesh.add(headlights);
}

function faceCar(car, s) { car.mesh.rotation.set(0, world.road.heading(s), 0, 'YXZ'); }
function gridSetup() {
  const slot = (i) => [16 + Math.floor(i / 2) * 7, i % 2 ? 3.2 : -3.2];
  rivals.forEach((r, i) => { const [s, l] = slot(i); r.reset(s, l); faceCar(r, s); });
  const [ps, pl] = slot(7); player.reset(ps, pl); faceCar(player, ps);
  camLook = player.move;
}
function rankOf(car) { return [...cars].sort((a, b) => b.progress - a.progress).indexOf(car) + 1; }

// ---------------------------------------------------------------- input
const ZERO = { gas: false, brake: false, steer: 0, drift: false, boost: false };
function playerInput() {
  return {
    gas: !!(keys.KeyW || keys.ArrowUp || touch.gas),
    brake: !!(keys.KeyS || keys.ArrowDown || touch.brake),
    steer: ((keys.KeyA || keys.ArrowLeft || touch.left) ? 1 : 0) - ((keys.KeyD || keys.ArrowRight || touch.right) ? 1 : 0),
    drift: !!(keys.Space || touch.drift),
    boost: !!(keys.ShiftLeft || keys.ShiftRight || touch.nitro),
  };
}
addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  keys[e.code] = true; audio.init();
  if (e.repeat) return;
  if (e.code === 'KeyM') { const m = audio.toggleMute(); toast(m ? 'MUTED' : 'SOUND ON'); }
  if (e.code === 'Escape') {
    if (!$('settings').classList.contains('hidden')) closeSettings();
    else if (state === 'photo') exitPhoto();
    else if (state === 'racing' || state === 'countdown') pauseGame();
    else if (state === 'paused') resumeGame();
  }
  if (e.code === 'KeyC' && (state === 'racing' || state === 'results')) { camMode = (camMode + 1) % 3; toast(['CHASE CAM', 'LOW CAM', 'HOOD CAM'][camMode]); }
  if (e.code === 'KeyP') {
    if (state === 'photo') exitPhoto();
    else if (state === 'title') enterPhoto('title');
    else if (state === 'racing' || state === 'countdown') enterPhoto('racing');
    else if (state === 'paused') enterPhoto('paused');
  }
  if (e.code === 'KeyR' && state === 'racing') recoverCar();
  if (e.code === 'Enter' && state === 'title' && $('settings').classList.contains('hidden')) startRace('race');
});
addEventListener('keyup', (e) => keys[e.code] = false);
addEventListener('blur', () => { for (const k in keys) keys[k] = false; for (const k in touch) touch[k] = false; });
document.addEventListener('visibilitychange', () => { if (document.hidden && (state === 'racing' || state === 'countdown')) pauseGame(); });

function recoverCar() {
  const p = player.mesh.position, road = world.road;
  const w = road.where(p.x, p.z, player.s);
  p.copy(road.at(w.s, clamp(w.d, -(world.side - 1.5), world.side - 1.5), .02));
  player.s = w.s; player.dir = player.move = road.heading(w.s); player.v = Math.min(player.v, 8); player.steer = 0;
  toast('BACK ON TRACK');
}

function bindPad(id, prop) {
  const el = $(id);
  const on = (e) => { e.preventDefault(); touch[prop] = true; audio.init(); };
  const off = (e) => { e.preventDefault(); touch[prop] = false; };
  el.addEventListener('pointerdown', on);
  el.addEventListener('pointerup', off); el.addEventListener('pointerleave', off); el.addEventListener('pointercancel', off);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
bindPad('tleft', 'left'); bindPad('tright', 'right'); bindPad('tgas', 'gas'); bindPad('tbrake', 'brake'); bindPad('tdrift', 'drift'); bindPad('tnitro', 'nitro');
function syncTouch() { $('touch').style.display = (coarse && (state === 'racing' || state === 'countdown')) ? 'block' : 'none'; }

// ---------------------------------------------------------------- camera
let curFov = 56;
function setFov(v) { if (Math.abs(v - curFov) > .05) { curFov = v; camera.fov = v; camera.updateProjectionMatrix(); } }
const _f = new T.Vector3();
function chaseCam(dt) {
  const p = player.mesh.position;
  camLook += turnA(player.move + player.slip * .35 - camLook) * Math.min(1, dt * 5);
  if (camMode === 2) {
    aheadV(player.dir, _f);
    camera.position.copy(p).addScaledVector(_f, 2.05); camera.position.y = p.y + .78;
    camera.lookAt(p.x + _f.x * 30, p.y + .7, p.z + _f.z * 30);
    setFov(68 + player.nitro * 8); fx.focus.value = 30; return;
  }
  let back, up, fov;
  if (camMode === 1) { back = 5.2 + player.nitro * .4; up = 1.0; fov = 62; }
  else { back = 6.6 + player.nitro * .8; up = 1.95; fov = 56; }
  if (camera.aspect < 1) fov += 18;
  fov += player.nitro * 9;
  aheadV(camLook, _f);
  camera.position.copy(p).addScaledVector(_f, -back);
  camera.position.y = p.y + up;
  const sh = player.shake + (player.offroad && Math.abs(player.v) > 5 ? .12 : 0);
  if (sh > 0) { camera.position.x += (Math.random() - .5) * sh * .3; camera.position.y += (Math.random() - .5) * sh * .3; }
  camera.lookAt(p.x + _f.x * 4, p.y + .95, p.z + _f.z * 4);
  setFov(fov);
  fx.focus.value = camera.position.distanceTo(p);
}

// ---------------------------------------------------------------- flow
function show(el, on) { $(el).classList.toggle('hidden', !on); }
function showTitle() {
  state = 'title'; settingsFrom = 'title';
  show('title', true); show('hud', false); show('pause', false); show('results', false); show('settings', false); show('photo', false);
  rivals.forEach((r) => r.mesh.visible = true);
  gridSetup();
  $('titleBest').textContent = storedBest ? `Best lap  ${fmt(storedBest)}` : '';
  syncTouch();
}
function toTitle() { audio.click(); showTitle(); }

function startRace(m) {
  mode = m; audio.init(); audio.click();
  player.totalLaps = m === 'time' ? 999 : 3;
  rivals.forEach((r) => r.totalLaps = player.totalLaps);
  gridSetup();
  rivals.forEach((r) => r.mesh.visible = m === 'race');
  ttLaps = []; lastLapStamp = 0; prevLap = 1; prevBest = player.bestLap;
  playerFinished = false; finishTimer = 0; raceTime = 0;
  fx.fstop.value = 5.6; fx.blades.value = 6;
  for (const mt of world.lights) { mt.emissive.setHex(0xff2020); mt.emissiveIntensity = 0; }
  show('title', false); show('results', false); show('pause', false); show('settings', false); show('photo', false);
  show('hud', true);
  camMode = 0; camLook = player.move;
  countT = 0; countStage = -1; goTimer = 0;
  state = 'countdown';
  $('count').textContent = '';
  syncTouch();
  toast(m === 'time' ? 'TIME TRIAL — chase your best lap!' : 'GET READY…', 1600);
}
function pauseGame() { if (state !== 'racing' && state !== 'countdown') return; state = 'paused'; show('pause', true); syncTouch(); }
function resumeGame() { show('pause', false); state = raceTime === 0 && countStage < 3 ? 'countdown' : 'racing'; syncTouch(); }

function showResults() {
  state = 'results'; syncTouch();
  const tbl = $('rTable');
  if (mode === 'time') {
    $('rPlace').textContent = 'TT'; $('rTitle').textContent = 'Time Trial';
    tbl.innerHTML = '<tr><th>Lap</th><th>Time</th></tr>' + ttLaps.map((t, i) => `<tr${t === storedBest ? ' class="me"' : ''}><td>${i + 1}</td><td>${fmt(t)}</td></tr>`).join('');
    $('rBest').textContent = storedBest ? `Best lap  ${fmt(storedBest)}  ·  Drift score ${Math.round(player.driftScore)}` : '';
  } else {
    const sorted = [...cars].sort((a, b) => (a.finished && b.finished) ? a.finishTime - b.finishTime : a.finished ? -1 : b.finished ? 1 : b.progress - a.progress);
    const pos = sorted.indexOf(player) + 1;
    $('rPlace').textContent = 'P' + pos;
    $('rTitle').textContent = pos === 1 ? 'VICTORY!' : 'FINISH';
    tbl.innerHTML = '<tr><th>#</th><th>Driver</th><th>Time</th><th>Best lap</th></tr>' + sorted.map((c, i) =>
      `<tr${c === player ? ' class="me"' : ''}><td>${i + 1}</td><td>${c.name}</td><td>${c.finished ? fmt(c.finishTime) : '—'}</td><td>${fmt(c.bestLap)}</td></tr>`).join('');
    $('rBest').textContent = `Drift score ${Math.round(player.driftScore)}` + (storedBest ? `  ·  Best lap ${fmt(storedBest)}` : '');
  }
  show('results', true);
  [523, 659, 784].forEach((f, i) => setTimeout(() => audio.blip(f, .25, 'square', .25), i * 140));
}

// ---------------------------------------------------------------- HUD
function gearText(v) {
  if (v < -1) return 'R'; if (Math.abs(v) < .6) return 'N';
  const a = Math.abs(v); return String(a < 10 ? 1 : a < 20 ? 2 : a < 30 ? 3 : a < 40 ? 4 : a < 50 ? 5 : 6);
}
let mapBox = null;
function drawMap() {
  const cv = $('map'), g = cv.getContext('2d'), W = cv.width, H = cv.height;
  if (!mapBox) {
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (const [x, z] of world.mapPts) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z); }
    const k = Math.min((W - 36) / (maxX - minX), (H - 36) / (maxZ - minZ));
    mapBox = { minX, minZ, k, ox: (W - (maxX - minX) * k) / 2, oy: (H - (maxZ - minZ) * k) / 2 };
  }
  const { minX, minZ, k, ox, oy } = mapBox;
  const X = (x) => ox + (x - minX) * k, Y = (z) => oy + (z - minZ) * k;
  g.clearRect(0, 0, W, H);
  g.beginPath();
  world.mapPts.forEach(([x, z], i) => i ? g.lineTo(X(x), Y(z)) : g.moveTo(X(x), Y(z)));
  g.closePath();
  g.strokeStyle = 'rgba(42,18,80,.9)'; g.lineWidth = 13; g.stroke();
  g.strokeStyle = '#fff6e9'; g.lineWidth = 7; g.stroke();
  g.strokeStyle = '#7b2ff7'; g.lineWidth = 2; g.stroke();
  const dot = (car, color, r) => { const p = car.mesh.position; g.fillStyle = color; g.beginPath(); g.arc(X(p.x), Y(p.z), r, 0, 7); g.fill(); };
  if (mode === 'race') for (const r of rivals) dot(r, '#ff5e7e', 5);
  const p = player.mesh.position;
  g.strokeStyle = '#27e6ff'; g.lineWidth = 3; g.beginPath(); g.arc(X(p.x), Y(p.z), 9, 0, 7); g.stroke();
  dot(player, '#27e6ff', 6);
}

function updateHUD(res) {
  $('pos').textContent = mode === 'time' ? 'TT' : `${rankOf(player)}/8`;
  $('lapn').textContent = mode === 'time' ? `L${player.lap}` : `${Math.min(player.lap, 3)}/3`;
  $('time').textContent = fmt(raceTime);
  $('best').textContent = 'BEST ' + fmt(player.bestLap || storedBest);
  $('kmh').innerHTML = `${Math.round(res.kmh)}<small> KM/H</small>`;
  $('gear').textContent = gearText(player.v);
  $('nfill').style.width = `${res.meter * 100}%`;
  $('wrong').classList.toggle('hidden', res.wrong < .4);
  const dr = $('drift');
  if (res.drift > .35) { dr.textContent = `DRIFT +${Math.round(player.driftScore)}`; dr.style.opacity = 1; } else dr.style.opacity = 0;
  fx.speed.value = player.nitro;
  drawMap();
}

// ---------------------------------------------------------------- settings UI
const TIMES = {
  golden: { label: 'Golden Hour', height: 24, turn: -72, color: 0xffc080, strength: 4.3, zenith: 0x3f6fae, horizon: 0xf3c79a, ground: 0x9a9680, clouds: .55, ambient: .65, shadowFar: 130, haze: .0016, headlights: false },
  midday: { label: 'Midday', height: 58, turn: 35, color: 0xfff3e0, strength: 4.8, zenith: 0x2f7fe0, horizon: 0xc4e5f7, ground: 0x9aa88a, clouds: .45, ambient: .9, shadowFar: 140, haze: .0012, headlights: false },
  sunset: { label: 'Sunset', height: 6, turn: -100, color: 0xff8a4a, strength: 3.8, zenith: 0x4a4a9a, horizon: 0xffb98a, ground: 0x8a7a6a, clouds: .5, ambient: .5, shadowFar: 120, haze: .0035, headlights: false },
  dawn: { label: 'Dawn', height: 13, turn: 120, color: 0xffe3b8, strength: 4.0, zenith: 0x5a8fc8, horizon: 0xf7d9b0, ground: 0x9a9680, clouds: .6, ambient: .7, shadowFar: 130, haze: .002, headlights: false },
  night: { label: 'Night GP', height: 40, turn: -60, color: 0x9db8ff, strength: .9, zenith: 0x0a1430, horizon: 0x1c2c50, ground: 0x2a2a3a, clouds: .12, ambient: .28, shadowFar: 110, haze: .001, headlights: true },
};
const QUALITY = {
  ultra: { label: 'Ultra', pr: Math.min(devicePixelRatio || 1, 2), shadow: 2048, clouds: 44 },
  balanced: { label: 'Balanced', pr: Math.min(devicePixelRatio || 1, 1.5), shadow: 2048, clouds: 30 },
  swift: { label: 'Swift', pr: 1, shadow: 1024, clouds: 16 },
};
let curQuality = 'balanced', curTime = 'golden';
const gradeVals = { exposure: 1, sat: 1.14, vibrance: .28, vignette: .42, grainAmt: .03, aberr: .0015 };
function applyGrade() {
  const onG = R.on.grade.value > .5;
  fx.exposure.value = onG ? gradeVals.exposure : 1;
  fx.sat.value = onG ? gradeVals.sat : 1;
  fx.vibrance.value = onG ? gradeVals.vibrance : 0;
  fx.vignette.value = onG ? gradeVals.vignette : 0;
  fx.grainAmt.value = onG ? gradeVals.grainAmt : 0;
  fx.aberr.value = onG ? gradeVals.aberr : 0;
  fx.splitS.value.setScalar(0); fx.splitH.value.setScalar(0);
  if (onG) { fx.splitS.value.set(.02, .03, .06); fx.splitH.value.set(.05, .03, 0); }
}
function applyTime(key) {
  const t = TIMES[key]; curTime = key;
  const { label, haze, headlights: hl, ...sky } = t;
  race.setSky({ ...sky, shadowSize: QUALITY[curQuality].shadow });
  race.haze.value = haze;
  if (headlights) headlights.traverse((o) => { if (o.isSpotLight) o.intensity = hl ? 260 : 0; });
  document.querySelectorAll('#times .chipbtn').forEach((b) => b.classList.toggle('sel', b.dataset.k === key));
}
function applyQuality(key) {
  const q = QUALITY[key]; curQuality = key;
  renderer.setPixelRatio(q.pr); onResize();
  race.setSky({ shadowSize: q.shadow });
  race.cloudSteps(q.clouds);
  document.querySelectorAll('#presets .chipbtn').forEach((b) => b.classList.toggle('sel', b.dataset.k === key));
}

const TOGGLES = [
  ['mirror', 'Live reflections', 'cube-camera car paint'],
  ['parallax', 'Parallax depth', 'road surface relief'],
  ['leaves', 'Leaf translucency', 'sun through canopy'],
  ['shadows', 'Cascaded shadows', 'SunLight CSM'],
  ['ripples', 'Ripple simulation', 'car wakes in lagoon'],
  ['smoke', 'Volumetric smoke', 'raymarched tire smoke'],
  ['haze', 'Heat haze', 'exhaust shimmer'],
  ['rays', 'God rays', 'volumetric light shafts'],
  ['blur', 'Motion blur', 'per-object velocity'],
  ['ao', 'Ambient occlusion', 'screen-space grounding'],
  ['grade', 'Color grade', 'retro filmic look'],
  ['dof', 'Depth of field', 'diaphragm bokeh'],
  ['clouds', 'Volumetric clouds', 'raymarched sky'],
  ['scatter', 'Atmospheric scattering', 'Rayleigh sky'],
];
const SLIDERS = [
  ['exposure', 'Exposure', .4, 2, .02, (v) => v.toFixed(2)],
  ['sat', 'Saturation', .5, 1.9, .02, (v) => v.toFixed(2)],
  ['vibrance', 'Vibrance', 0, 1, .02, (v) => v.toFixed(2)],
  ['vignette', 'Vignette', 0, 1, .02, (v) => v.toFixed(2)],
  ['grainAmt', 'Film grain', 0, .25, .005, (v) => v.toFixed(2)],
  ['aberr', 'Chromatic abb.', 0, .01, .0005, (v) => (v * 1000).toFixed(1)],
  ['aoRad', 'AO radius', .3, 4, .1, (v) => v.toFixed(1)],
  ['aoInt', 'AO intensity', 0, 2, .05, (v) => v.toFixed(2)],
  ['_haze', 'Air haze', 0, .02, .0002, (v) => (v * 1000).toFixed(1)],
];
function buildSettings() {
  const mkChips = (box, defs, fn) => {
    for (const [k, v] of Object.entries(defs)) {
      const b = document.createElement('button'); b.className = 'chipbtn'; b.textContent = v.label; b.dataset.k = k;
      b.onclick = () => { audio.init(); audio.click(); fn(k); };
      $(box).appendChild(b);
    }
  };
  mkChips('presets', QUALITY, applyQuality);
  mkChips('times', TIMES, applyTime);
  const tg = $('toggles');
  for (const [key, label, sub] of TOGGLES) {
    const lab = document.createElement('label'); lab.className = 'tgl';
    const inp = document.createElement('input'); inp.type = 'checkbox'; inp.checked = R.on[key].value > .5;
    inp.onchange = () => { R.on[key].value = inp.checked ? 1 : 0; if (key === 'grade') applyGrade(); audio.click(); };
    lab.append(inp, Object.assign(document.createElement('span'), { innerHTML: `${label} <small>${sub}</small>` }));
    tg.appendChild(lab);
  }
  const sl = $('sliders');
  for (const [key, label, mn, mx, st, f] of SLIDERS) {
    const row = document.createElement('div'); row.className = 'slider';
    const cur = key === '_haze' ? race.haze.value : (gradeVals[key] ?? (fx[key] ? fx[key].value : 1));
    row.innerHTML = `<label>${label}</label><input type="range" min="${mn}" max="${mx}" step="${st}" value="${cur}"><output></output>`;
    const inp = row.querySelector('input'), out = row.querySelector('output'); out.textContent = f(cur);
    inp.oninput = () => {
      const v = parseFloat(inp.value); out.textContent = f(v);
      if (key === '_haze') race.haze.value = v;
      else if (key in gradeVals) { gradeVals[key] = v; applyGrade(); }
      else if (fx[key]) fx[key].value = v;
    };
    sl.appendChild(row);
  }
  const au = $('audioSliders');
  for (const [key, label] of [['master', 'Master'], ['music', 'Music'], ['sfx', 'Effects']]) {
    const row = document.createElement('div'); row.className = 'slider';
    row.innerHTML = `<label>${label}</label><input type="range" min="0" max="1" step="0.02" value="${audio.vol[key]}"><output></output>`;
    const inp = row.querySelector('input'), out = row.querySelector('output'); out.textContent = Math.round(audio.vol[key] * 100);
    inp.oninput = () => { audio.setVol(key, parseFloat(inp.value)); out.textContent = Math.round(inp.value * 100); };
    au.appendChild(row);
  }
}
function openSettings(from) {
  settingsFrom = from; audio.click();
  if (from === 'title') show('title', false); else show('pause', false);
  show('settings', true);
}
function closeSettings() {
  show('settings', false);
  if (settingsFrom === 'title') show('title', true); else if (state === 'paused') show('pause', true);
}

// ---------------------------------------------------------------- photo mode
const photo = { az: .8, pol: 1.18, radius: 9, target: new T.Vector3() };
function pokeAccum() { race.resetAccum(); samples = 0; $('pSamples').textContent = ''; }
function enterPhoto(from) {
  photoFrom = from; state = 'photo'; audio.init(); audio.click();
  photo.target.copy(player.mesh.position); photo.target.y += .8;
  photo.az = Math.atan2(camera.position.z - photo.target.z, camera.position.x - photo.target.x);
  photo.radius = clamp(camera.position.distanceTo(photo.target), 4, 40);
  show('photo', true); show('hud', false); show('pause', false); show('title', false); syncTouch();
  const pc = $('pFocus'); pc.value = fx.focus.value; $('pFocusO').textContent = Math.round(fx.focus.value);
  $('pFstop').value = fx.fstop.value; $('pFstopO').textContent = (+fx.fstop.value).toFixed(1);
  $('pBlades').value = fx.blades.value; $('pBladesO').textContent = fx.blades.value;
  pokeAccum();
}
function exitPhoto() {
  show('photo', false); audio.click();
  if (photoFrom === 'title') { state = 'title'; show('title', true); }
  else if (photoFrom === 'paused') { state = 'paused'; show('pause', true); }
  else { state = 'racing'; show('hud', true); syncTouch(); }
}
function applyPhotoCam() {
  const acc = R.on.accum.value > .5, t = R.world.time.value;
  const az = photo.az + (acc ? Math.sin(t * 12.9) * .0016 : 0);
  const pol = photo.pol + (acc ? Math.cos(t * 10.7) * .0016 : 0);
  camera.position.set(
    photo.target.x + photo.radius * Math.sin(pol) * Math.cos(az),
    photo.target.y + photo.radius * Math.cos(pol),
    photo.target.z + photo.radius * Math.sin(pol) * Math.sin(az));
  camera.lookAt(photo.target);
  const want = camera.aspect < 1 ? 52 : 40;
  if (Math.abs(want - curFov) > .05) { curFov = want; camera.fov = want; camera.updateProjectionMatrix(); }
}
function photoKeys(dt) {
  const sp = photo.radius * 1.1 * dt;
  const fwd = new T.Vector3(-Math.cos(photo.az), 0, -Math.sin(photo.az));
  const right = new T.Vector3(-Math.sin(photo.az), 0, Math.cos(photo.az));
  let moved = false;
  if (keys.KeyW || keys.ArrowUp) { photo.target.addScaledVector(fwd, sp); moved = true; }
  if (keys.KeyS || keys.ArrowDown) { photo.target.addScaledVector(fwd, -sp); moved = true; }
  if (keys.KeyA || keys.ArrowLeft) { photo.target.addScaledVector(right, -sp); moved = true; }
  if (keys.KeyD || keys.ArrowRight) { photo.target.addScaledVector(right, sp); moved = true; }
  if (keys.KeyE) { photo.target.y += sp; moved = true; }
  if (keys.KeyQ) { photo.target.y -= sp; moved = true; }
  if (moved) pokeAccum();
}
let dragging = false, lastPX = 0, lastPY = 0;
renderer.domElement.addEventListener('pointerdown', (e) => { if (state !== 'photo') return; dragging = true; lastPX = e.clientX; lastPY = e.clientY; renderer.domElement.setPointerCapture(e.pointerId); });
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!dragging || state !== 'photo') return;
  photo.az -= (e.clientX - lastPX) * .005;
  photo.pol = clamp(photo.pol - (e.clientY - lastPY) * .005, .15, 1.52);
  lastPX = e.clientX; lastPY = e.clientY; pokeAccum();
});
renderer.domElement.addEventListener('pointerup', () => dragging = false);
renderer.domElement.addEventListener('wheel', (e) => {
  if (state !== 'photo') return;
  photo.radius = clamp(photo.radius * Math.exp(e.deltaY * .0012), 3, 45); pokeAccum();
}, { passive: true });

function wirePhoto() {
  const bind = (id, out, fn) => $(id).addEventListener('input', (e) => { const v = parseFloat(e.target.value); $(out).textContent = fn(v); pokeAccum(); });
  bind('pFocus', 'pFocusO', (v) => { fx.focus.value = v; return Math.round(v); });
  bind('pFstop', 'pFstopO', (v) => { fx.fstop.value = v; return v.toFixed(1); });
  bind('pBlades', 'pBladesO', (v) => { fx.blades.value = v; return Math.round(v); });
  $('pAccum').onchange = (e) => { R.on.accum.value = e.target.checked ? 1 : 0; pokeAccum(); };
  $('pCapture').onclick = () => {
    applyPhotoCam(); race.render();
    renderer.domElement.toBlob((b) => {
      if (!b) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(b); a.download = `sunset-apex-${Date.now()}.png`; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast('Saved PNG');
    }, 'image/png');
  };
  $('pExit').onclick = exitPhoto;
}

// ---------------------------------------------------------------- audio helpers
function engineAudio(speed01, throttle, slip, boost) {
  if (!audio.ctx) return;
  if (state === 'title' || state === 'photo') {
    const t = audio.ctx.currentTime;
    audio.engGain.gain.setTargetAtTime(.001, t, .1);
    audio.skidGain.gain.setTargetAtTime(0, t, .1);
    audio.nitroGain.gain.setTargetAtTime(0, t, .1);
    return;
  }
  audio.updateEngine(speed01, throttle, slip, boost);
}

// ---------------------------------------------------------------- sim step
function sim(dt) {
  raceTime += dt;
  const inp = state === 'racing' ? playerInput() : ZERO;
  const res = player.update(dt, inp, world, race, cars, player.s, fxObj);
  if (mode === 'race') for (const r of rivals) r.update(dt, null, world, race, cars, player.s, fxObj);
  if (mode === 'race') collide(cars);
  race.update(dt);
  chaseCam(dt);
  updateHUD(res);
  engineAudio(clamp(Math.abs(player.v) / 58, 0, 1), inp.gas ? 1 : 0, Math.abs(player.slip), player.nitro);
  if (goTimer > 0) { goTimer -= dt; if (goTimer <= 0) { $('count').textContent = ''; for (const m of world.lights) m.emissiveIntensity = 0; } }
  // laps
  if (player.lap !== prevLap) {
    const lt = raceTime - lastLapStamp; lastLapStamp = raceTime;
    if (mode === 'time') { if (lt > 5) ttLaps.push(lt); toast(`LAP ${player.lap} — ${fmt(lt)}`); }
    else if (player.lap === 2) toast('LAP 2/3');
    else if (player.lap === 3) toast('FINAL LAP!');
    prevLap = player.lap;
  }
  if (player.bestLap && player.bestLap !== prevBest) {
    prevBest = player.bestLap;
    if (!storedBest || player.bestLap < storedBest - .01) {
      storedBest = player.bestLap; store.set('sa_bestLap', storedBest);
      toast(`NEW BEST LAP ${fmt(storedBest)}`);
    }
  }
  if (playerFinished && state === 'racing') { finishTimer -= dt; if (finishTimer <= 0) showResults(); }
}

function countdownStep(dt) {
  race.update(dt);
  chaseCam(dt);
  countT += dt;
  const stage = Math.min(3, Math.floor(countT / .9));
  if (stage !== countStage) {
    countStage = stage;
    if (stage < 3) { $('count').textContent = String(3 - stage); world.lights[stage].emissiveIntensity = 2.4; audio.countBeep(false); }
    else {
      $('count').textContent = 'GO!';
      for (const m of world.lights) { m.emissive.setHex(0x2bff5e); m.emissiveIntensity = 2.4; }
      audio.countBeep(true);
      state = 'racing'; goTimer = .9; syncTouch();
      if (mode === 'race') for (const r of rivals) r.lapStart = 0;
      player.lapStart = 0; lastLapStamp = 0;
    }
  }
  const inp = playerInput();
  engineAudio(.03, inp.gas ? 1 : .25, 0, 0);
  fx.speed.value = 0;
}

function step(dt) {
  fpsEma += (1 / Math.max(dt, 1e-4) - fpsEma) * .05;
  fpsT += dt; if (fpsT > .5) { fpsT = 0; $('fps').textContent = `${Math.round(fpsEma)} fps`; }
  switch (state) {
    case 'title': {
      race.update(dt);
      const t = R.world.time.value, p = player.mesh.position, a = t * .07;
      camera.position.set(p.x + Math.cos(a) * 9.5, p.y + 2.6 + Math.sin(t * .23) * .6, p.z + Math.sin(a) * 9.5);
      camera.lookAt(p.x, p.y + .8, p.z);
      setFov(50); fx.focus.value = 9.5; fx.speed.value = 0;
      engineAudio(0, 0, 0, 0);
      break;
    }
    case 'countdown': countdownStep(dt); break;
    case 'racing': case 'results': sim(dt); break;
    case 'paused': break;
    case 'photo': {
      race.update(dt); photoKeys(dt); applyPhotoCam();
      engineAudio(0, 0, 0, 0);
      if (R.on.accum.value > .5) { samples++; if (samples % 12 === 0) $('pSamples').textContent = `${samples} samples`; }
      break;
    }
  }
}

// ---------------------------------------------------------------- resize
function onResize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', onResize);

// ---------------------------------------------------------------- UI wiring
function buildSwatches() {
  const box = $('swatches');
  const mine = parseInt(store.get('sa_color', PAINTS[0]));
  PAINTS.forEach((c) => {
    const b = document.createElement('button');
    b.className = 'swatch' + (c === mine ? ' sel' : '');
    b.style.background = '#' + c.toString(16).padStart(6, '0');
    b.onclick = () => {
      audio.init(); audio.click();
      store.set('sa_color', c);
      if (paintMat) paintMat.color.setHex(c);
      box.querySelectorAll('.swatch').forEach((s) => s.classList.remove('sel'));
      b.classList.add('sel');
    };
    box.appendChild(b);
  });
}
function wireButtons() {
  $('bRace').onclick = () => startRace('race');
  $('bTime').onclick = () => startRace('time');
  $('bPhoto').onclick = () => enterPhoto('title');
  $('bSettings').onclick = () => openSettings('title');
  $('bResume').onclick = () => { audio.click(); resumeGame(); };
  $('bRestart').onclick = () => startRace(mode);
  $('bPauseSettings').onclick = () => openSettings('pause');
  $('bQuit').onclick = () => { audio.click(); if (mode === 'time') { show('pause', false); showResults(); } else toTitle(); };
  $('bAgain').onclick = () => startRace(mode);
  $('bMenu').onclick = toTitle;
  $('bCloseSettings').onclick = () => { audio.click(); closeSettings(); };
}

// ---------------------------------------------------------------- boot
const nextFrame = () => new Promise((r) => requestAnimationFrame(r));
function setLoading(p, msg) { $('lfill').style.width = `${Math.round(p * 100)}%`; if (msg) $('ltip').textContent = msg; }

async function boot() {
  buildSwatches(); buildSettings(); wireButtons(); wirePhoto();
  onResize(); applyQuality('balanced');
  document.querySelector('#presets .chipbtn[data-k="balanced"]')?.classList.add('sel');
  document.querySelector('#times .chipbtn[data-k="golden"]')?.classList.add('sel');
  setLoading(.1, 'warming up…'); await nextFrame();
  world = buildWorld(scene, (p, t) => setLoading(.15 + p * .55, t));
  await nextFrame();
  setLoading(.85, 'lining up the grid…'); await nextFrame();
  createCars();
  gridSetup();
  setLoading(1, 'ready!');
  await nextFrame();
  $('loading').classList.add('hidden');
  showTitle();
  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    let dt = Math.min(.05, (now - last) / 1000); last = now;
    if (!(dt > 0)) dt = .001;
    try { step(dt); race.render(); }
    catch (e) { errBox.style.display = 'block'; errBox.textContent = '⚠ ' + e.message; console.error(e); }
  });
}
boot().catch((e) => { errBox.style.display = 'block'; errBox.textContent = '⚠ ' + e.message; console.error(e); });
