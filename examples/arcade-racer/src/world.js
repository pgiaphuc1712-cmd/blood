import * as T from 'three';
import * as R from './engine.js';

const { PI, sin, cos, hypot, abs, floor } = Math;
const rnd = R.random(11);
const pick = (a) => a[floor(rnd() * a.length)];

// small value-noise fbm for rock erosion / dunes
function makeNoise(seed) {
  const r = R.random(seed), g = [];
  for (let i = 0; i < 256; i++) g.push(r());
  const at = (x, y) => g[((x % 16 + 16) % 16) + ((y % 16 + 16) % 16) * 16];
  const n = (x, y) => { const i = floor(x), j = floor(y), u = R.smooth(0, 1, x - i), v = R.smooth(0, 1, y - j);
    return R.mix(R.mix(at(i, j), at(i + 1, j), u), R.mix(at(i, j + 1), at(i + 1, j + 1), u), v); };
  return (x, y) => { let a = .5, s = 0, f = 1; for (let o = 0; o < 4; o++) { s += a * n(x * f, y * f); f *= 2.1; a *= .5; } return s; };
}

// a palm: curved trunk + a crown of solid fronds (instanced via copies)
function palm(seed = 1, height = 8) {
  const r = R.random(seed), P = new R.Parts().color(0x8a6a3f), H = height, lean = (r() - .5) * .5;
  const pts = []; for (let i = 0; i <= 5; i++) { const t = i / 5; pts.push([lean * t * t * H * .35, t * H, (r() - .5) * .3 * t]); }
  P.tube(pts, .28, .16, 7);
  const top = pts[5];
  const p = [], n = [], u = [], c = [];
  const fronds = 9;
  for (let f = 0; f < fronds; f++) {
    const a = f / fronds * PI * 2 + r() * .3, droop = .5 + r() * .3, len = H * (.42 + r() * .12);
    const dir = new T.Vector3(cos(a), 0, sin(a));
    const side = new T.Vector3(-sin(a), 0, cos(a));
    const segs = 5;
    for (let s = 0; s < segs; s++) {
      const t0 = s / segs, t1 = (s + 1) / segs;
      const pt = (t) => new T.Vector3(top[0], top[1], top[2]).addScaledVector(dir, len * t).add(new T.Vector3(0, len * .28 * t - len * droop * t * t, 0));
      const w0 = .5 * (1 - t0) + .06, w1 = .5 * (1 - t1) + .06;
      const A = pt(t0).addScaledVector(side, w0), B = pt(t0).addScaledVector(side, -w0), Cc = pt(t1).addScaledVector(side, w1), D = pt(t1).addScaledVector(side, -w1);
      const tint = new T.Color(0x3f9a2e).offsetHSL((r() - .5) * .04, 0, (r() - .5) * .08);
      for (const v of [A, B, Cc, B, D, Cc]) { p.push(v.x, v.y, v.z); n.push(0, 1, 0); u.push(0, 0); c.push(tint.r, tint.g, tint.b); }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(n, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(u, 2));
  g.setAttribute('color', new T.Float32BufferAttribute(c, 3));
  const frondMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: .6, side: T.DoubleSide });
  const crown = new T.Mesh(g, frondMat); crown.castShadow = true;
  const grp = new T.Group(); grp.add(P.done(), crown); return grp;
}

// erosion-noise rock
function rock(seed = 1, size = 2, color = 0xa5654a) {
  const nz = makeNoise(seed), g = new T.IcosahedronGeometry(size, 3), pos = g.attributes.position, v = new T.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const e = nz(v.x * .9 + seed, v.z * .9 - v.y * .5);
    const ridge = 1 - abs(e * 2 - 1);
    v.multiplyScalar(.72 + .5 * e + .28 * ridge * ridge);
    pos.setXYZ(i, v.x, v.y * .8, v.z);
  }
  g.computeVertexNormals();
  return new R.Parts().color(color).add(g).done(R.matte({ grain: .5, tile: 3 }));
}

function billboard(text, bg, fg) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256; const g = cv.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 512, 256);
  g.strokeStyle = fg; g.lineWidth = 14; g.strokeRect(12, 12, 488, 232);
  g.fillStyle = fg; g.font = '900 92px Rubik, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 138);
  const tex = new T.CanvasTexture(cv); tex.anisotropy = 8;
  const grp = new T.Group();
  const board = new T.Mesh(new T.BoxGeometry(8, 4, .3), new T.MeshStandardMaterial({ map: tex, roughness: .5, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: .12 }));
  board.position.y = 6; board.castShadow = true; grp.add(board);
  const P = new R.Parts().color(0x555a66); P.box(-3, 2, 0, .4, 4, .4).box(3, 2, 0, .4, 4, .4); grp.add(P.done());
  return grp;
}

export function buildWorld(scene, load = () => {}) {
  // ---- the circuit (proven layout: beach straight, dune hairpin, lagoon ford, mountain tunnel) ----
  const road = R.track([[0, 0], [120, 0], [222, 14], [262, 70], [214, 118], [226, 196], [105, 224], [65, -.5, 226], [-5, -.5, 227], [-45, 226], [-140, 235], [-225, 175], [-235, 75], [-150, 8]]);
  const L = road.length, side = road.width / 2;
  const ford = road.where(30, 226).s, t0 = road.where(-225, 175).s, t1 = t0 + 94;
  const lake = (x, z) => R.smooth(70, 40, hypot((x - 5) * .9, z - 262));
  const hills = (x, z) => 14 * sin(x * .017 + 1) * sin(z * .014) + 5 * sin(x * .05) * cos(z * .043) + 4 + 24 * R.smooth(230, 340, hypot(x, z - 110));
  load(.15, 'carving the coastline…');
  const land = R.land(road, { size: 760, cells: 240, height: (x, z) => R.mix(hills(x, z), -4, lake(x, z)), color: (x, z, y) => y < -.3 ? 0xe8d9a8 : y > 20 ? 0x8a9a55 : y > 9 ? 0x6f9a3a : 0x57a02c });
  const water = R.water({ width: 230, length: 150, color: 0x1fb4a8, clear: .4 }); water.position.set(5, -.22, 262);
  scene.add(road.road(), land, water);
  load(.35, 'laying kerbs & barriers…');

  // ---- kerbs, barriers, tunnel arches ----
  const kerb = new R.Parts().color(0xff2fb3).box(0, .03, 0, 1.3, .1, .85).color(0xfff6e9).box(1.3, .034, 0, 1.3, .1, .85).done();
  const barrier = new R.Parts().color(0xd8d2c4).box(0, .4, 0, 3.7, .8, .34).box(0, .08, 0, 3.7, .2, .6).done();
  for (const q of [-1, 1]) {
    scene.add(R.copies(kerb, road.along(0, ford - 60, 2.6, q * (side + .4))));
    scene.add(R.copies(kerb, road.along(ford + 60, t0 - 4, 2.6, q * (side + .4))));
    scene.add(R.copies(kerb, road.along(t1 + 4, L - 4, 2.6, q * (side + .4))));
    for (const [a, b] of [[0, ford - 62], [ford + 62, t0 - 3], [t1 + 3, L - 4]]) scene.add(R.copies(barrier, road.along(a, b, 3.9, q * (side + 2))));
  }
  const arch = Array.from({ length: 17 }, (_, i) => [-cos(i / 16 * PI) * (side + 2), sin(i / 16 * PI) * 7 - .1]);
  const wall = R.matte({ color: 0xb9a98c, side: T.DoubleSide });
  for (let s = t0; s < t1; s += 12) scene.add(road.strip(arch, wall, { from: s, to: s + 9.5, step: .5, shadow: true }));
  load(.5, 'raising the town…');

  // ---- town along the start straight ----
  for (const q of [-1, 1]) for (let s = 14; s < 215; s += 17)
    scene.add(road.place(R.house({ seed: s + q * 7, floors: pick([2, 3]), width: 10 + rnd() * 4, wall: pick([0xe8b04a, 0xd98a8a, 0x9cc7b0, 0xe6d6b8, 0xb7a5d8, 0xf0a060]), shutter: pick([0x2f5a3a, 0x7a2030, 0x2b4a7a]) }), s, q * (side + 12), q > 0 ? PI : 0));

  // ---- palms on the beach, broadleaf trees inland (leaf translucency) ----
  const palmSpots = [], treeSpots = [[], [], []];
  for (let i = 0; i < 150; i++) {
    const s = rnd() * L, q = pick([-1, 1]); const { x, z } = road.at(s, q * (side + 6 + rnd() * rnd() * 40));
    if (lake(x, z) > .3 || abs(road.where(x, z).d) < side + 5) continue;
    const y = land.y(x, z) - .2;
    if (y < 2.5 && z > 150) palmSpots.push([x, y, z, rnd() * 6, .8 + rnd() * .5]);
    else treeSpots[floor(rnd() * 3)].push([x, y, z, rnd() * 6, .8 + rnd() * .6]);
  }
  scene.add(R.copies(palm(3, 8), palmSpots));
  for (let k = 0; k < 3; k++) scene.add(R.copies(R.tree({ seed: k + 1, height: 8 + k * 2, leaves: 0x4f9a2e }), treeSpots[k]));
  load(.65, 'scattering rocks…');

  // ---- erosion rocks on the hills ----
  const rockSpots = [[], [], []];
  for (let i = 0; i < 90; i++) {
    const s = rnd() * L, q = pick([-1, 1]); const { x, z } = road.at(s, q * (side + 10 + rnd() * 55));
    if (lake(x, z) > .3 || abs(road.where(x, z).d) < side + 7) continue;
    const y = land.y(x, z); if (y < 6) continue;
    rockSpots[floor(rnd() * 3)].push([x, y - .6, z, rnd() * 6, .7 + rnd() * 1.6]);
  }
  for (let k = 0; k < 3; k++) scene.add(R.copies(rock(k * 5 + 2, 2, [0xa5654a, 0x9a7a5a, 0x8a6a52][k]), rockSpots[k]));

  // ---- billboards ----
  const boards = [['SUNSET APEX', '#2a1250', '#ffd23c'], ['TURBO', '#ff2fb3', '#fff6e9'], ['NITRO+', '#27e6ff', '#1a0f2e'], ['DRIFT', '#b6ff3c', '#1a0f2e'], ['GOLDEN HOUR', '#ff5e7e', '#fff6e9']];
  boards.forEach((b, i) => { const s = 60 + i * (L / 6); const q = i % 2 ? 1 : -1; const o = billboard(...b); road.place(o, s, q * (side + 9), q > 0 ? -PI / 2 : PI / 2); scene.add(o); });

  // ---- start gantry + checkered line + lights ----
  const gantry = new T.Group(); const GP = new R.Parts().color(0x2a1250);
  GP.box(-(side + 2), 4, 0, .8, 8, .8).box(side + 2, 4, 0, .8, 8, .8).box(0, 8, 0, (side + 2) * 2 + .8, 1, 1);
  gantry.add(GP.done());
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128; const g = cv.getContext('2d');
  for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) { g.fillStyle = (i + j) % 2 ? '#1a0f2e' : '#fff6e9'; g.fillRect(i * 32, j * 32, 32, 32); }
  const banner = new T.Mesh(new T.PlaneGeometry((side + 2) * 2, 2.4), new T.MeshStandardMaterial({ map: new T.CanvasTexture(cv), roughness: .6, side: T.DoubleSide }));
  banner.position.set(0, 6.6, .6); gantry.add(banner);
  const lights = [];
  for (let i = 0; i < 5; i++) { const m = new T.MeshStandardMaterial({ color: 0x330000, emissive: 0xff2020, emissiveIntensity: 0 }); const li = new T.Mesh(new T.SphereGeometry(.32, 16, 12), m); li.position.set((i - 2) * 1.6, 7.6, .7); gantry.add(li); lights.push(m); }
  road.place(gantry, 2, 0, 0); scene.add(gantry);
  const lineCv = document.createElement('canvas'); lineCv.width = 256; lineCv.height = 64; const lg = lineCv.getContext('2d');
  for (let i = 0; i < 16; i++) for (let j = 0; j < 4; j++) { lg.fillStyle = (i + j) % 2 ? '#1a0f2e' : '#fff6e9'; lg.fillRect(i * 16, j * 16, 16, 16); }
  const line = new T.Mesh(new T.PlaneGeometry(road.width, 2.4).rotateX(-PI / 2), new T.MeshStandardMaterial({ map: new T.CanvasTexture(lineCv), roughness: .7 }));
  line.position.copy(road.at(4, 0, .06)); line.rotation.y = road.heading(4); scene.add(line);

  // ---- cones at the hairpin & grandstand near start ----
  const cone = new R.Parts().color(0xff7a1a).add(new T.ConeGeometry(.3, .8, 12).translate(0, .4, 0)).color(0xfff6e9).box(0, .5, 0, .5, .12, .5).done();
  const coneSpots = []; for (let s = t0 - 40; s < t0 + 10; s += 4) for (const q of [-1, 1]) coneSpots.push([...road.at(s, q * (side + 1.2)), 0, 1]);
  scene.add(R.copies(cone, coneSpots));
  const stand = new R.Parts(); stand.color(0x6a5a8a).box(0, 2, 0, 30, 4, 8);
  for (let r = 0; r < 4; r++) stand.color([0xff5e7e, 0x27e6ff, 0xffd23c, 0xb6ff3c][r]).box(0, 1 + r * .9, -3 + r * 1.6, 29, .5, 1.4);
  const standMesh = stand.done(); road.place(standMesh, 40, -(side + 16), PI); scene.add(standMesh);
  load(.85, 'warming the sun…');

  // minimap outline
  const mapPts = []; for (let i = 0; i <= 240; i++) { const p = road.at(i / 240 * L); mapPts.push([p.x, p.z]); }

  return { road, land, water, L, side, ford, t0, t1, lake, hills, lights, mapPts };
}
