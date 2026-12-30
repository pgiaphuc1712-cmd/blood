import * as T from 'three';
import * as R from './engine.js';

const { PI, abs, sin, cos, atan2, min, max } = Math;
const turn = (a) => atan2(sin(a), cos(a));
const ahead = (a) => new T.Vector3(cos(a), 0, -sin(a));

// enhance the skill's clear-coat car with a wing, splitter and exhaust pipes
export function makeCar(color = 0x5a1fd8, opts = {}) {
  const car = R.simpleCar({ color });
  const P = new R.Parts();
  P.color(0x15161a).box(-2.1, .95, 0, .5, .12, 1.7);            // wing blade
  P.box(-2.0, .7, .7, .12, .5, .12).box(-2.0, .7, -.7, .12, .5, .12); // wing stays
  P.color(0x101014).box(2.15, .18, 0, .5, .12, 1.7);           // front splitter
  P.color(0x2a2a30).box(-2.3, .33, .37, .3, .18, .18).box(-2.3, .33, -.37, .3, .18, .18); // pipes
  car.add(P.done());
  car.pipes = [[-2.42, .33, -.37], [-2.42, .33, .37]];
  if (opts.wing === false) car.children[car.children.length - 1].visible = true;
  return car;
}

export class Car {
  constructor(mesh, road, { ai = false, skill = 1, name = 'YOU', lane = 0, totalLaps = 3 } = {}) {
    this.mesh = mesh; this.road = road; this.ai = ai; this.skill = skill; this.name = name; this.lane = lane;
    this.totalLaps = totalLaps; this.L = road.length; this.side = road.width / 2;
    this.s = 0; this.v = 0; this.dir = 0; this.move = 0; this.steer = 0; this.nitro = 0; this.meter = 1;
    this.lap = 1; this.half = false; this.finished = false; this.finishTime = 0; this.lapStart = 0; this.bestLap = 0;
    this.driftScore = 0; this.driftCombo = 0; this.slip = 0; this.wrong = 0; this.offroad = false; this.wet = false;
    this.shake = 0; this.hitFlash = 0;
  }
  reset(s, lane = this.lane) {
    this.s = s; this.v = 0; this.dir = this.road.heading(s); this.move = this.dir; this.steer = 0; this.nitro = 0; this.meter = 1;
    this.lap = 1; this.half = false; this.finished = false; this.finishTime = 0; this.lapStart = 0; this.driftScore = 0; this.driftCombo = 0;
    this.mesh.position.copy(this.road.at(s, lane, .02)); this.lane = lane;
  }
  aiInput(cars, playerS) {
    const s = this.s, v = this.v, road = this.road;
    const bend = abs(turn(road.heading(s + 28) - road.heading(s)));
    // rubber-band: trailing rivals push a little harder, leaders ease off
    const gap = (playerS - s + this.L) % this.L;
    const band = this.ai ? R.clamp(1 + (gap > this.L * .5 ? -.05 : .06), .9, 1.1) : 1;
    const target = min(58 * this.skill * band, 47 - bend * 30);
    let lane = this.lane + sin(R.world.time.value * .4 + this.s * .01) * 1.2;
    for (const o of cars) {
      if (o === this) continue;
      const ds = (o.s - s + this.L) % this.L;
      if (ds > 0 && ds < 14 && abs(o.lane - this.lane) < 2.4) lane += (this.lane >= o.lane ? 1 : -1) * 3.2;
    }
    lane = R.clamp(lane, -this.side + 1.5, this.side - 1.5);
    const to = road.at(s + 6 + v * .45, lane).sub(this.mesh.position);
    const want = R.clamp(turn(atan2(-to.z, to.x) - this.dir) * 3.2, -1, 1);
    return { gas: v < target, brake: v > target + 5, steer: want, drift: bend > .5 && v > 20, boost: bend < .08 && this.meter > .4 };
  }
  update(dt, input, world, race, cars, playerS, fx) {
    const road = this.road, p = this.mesh.position, side = this.side;
    if (this.finished) input = { gas: false, brake: true, steer: 0, drift: false, boost: false };
    if (this.ai) input = this.aiInput(cars, playerS);
    const { gas, brake, steer: want, drift, boost } = input;
    this.wet = world.water.wet(p);
    const here0 = road.where(p.x, p.z, this.s);
    this.offroad = abs(here0.d) > side + .3;
    const boosting = boost && this.meter > 0 && !brake;
    this.nitro += ((boosting ? 1 : 0) - this.nitro) * min(1, dt * 6);
    if (boosting) this.meter = max(0, this.meter - dt * .34);
    else this.meter = min(1, this.meter + dt * (drift && abs(this.slip) > .15 ? .22 : .06));
    const accel = 11 + (this.ai ? this.skill * 1.5 : 0);
    const drag = .12 + this.v * .0022 + (this.wet ? .25 : 0) + (this.offroad ? .5 : 0);
    this.v = max(-8, this.v + (gas * accel + this.nitro * 13 - brake * 24 - this.v * drag) * dt);
    const grip = this.offroad ? .55 : 1;
    this.steer += (want * .5 / (1 + abs(this.v) * .022) - this.steer) * min(1, dt * 8);
    this.dir += this.steer * this.v * (drift ? .55 : .37) * grip * dt;
    this.move += turn(this.dir - this.move) * min(1, dt * (drift ? 1.7 : 7) * grip);
    p.addScaledVector(ahead(this.move), this.v * dt);
    const here = road.where(p.x, p.z, this.s), slip = turn(this.dir - this.move), edge = side + 1.4;
    this.s = here.s; this.slip = slip;
    if (abs(here.d) > edge) { p.copy(road.at(this.s, Math.sign(here.d) * edge)); this.v *= 1 - dt * 1.5; this.shake = max(this.shake, .3); if (fx) fx.scrape(this); }
    p.y = here.y + .02;
    this.mesh.rotation.set(-this.steer * this.v * .004, this.dir, 0, 'YXZ');
    this.mesh.roll(this.v * dt, this.steer);
    // drift scoring + smoke
    if (abs(slip) > .15 && this.v > 12 && !this.wet) {
      this.driftCombo += dt; this.driftScore += abs(slip) * this.v * dt * 12;
      if (!this.ai || abs(slip) > .3) for (const w of this.mesh.wheels.slice(2)) race.smoke.puff(w.getWorldPosition(new T.Vector3()).setY(here.y + .35), ahead(this.move).multiplyScalar(this.v * .3), this.offroad ? .3 : .5);
    } else this.driftCombo = 0;
    if (this.offroad && this.v > 6 && R.world.time.value % .06 < dt) for (const w of this.mesh.wheels.slice(2)) race.smoke.puff(w.getWorldPosition(new T.Vector3()).setY(here.y + .3), ahead(this.move).multiplyScalar(this.v * .2), .28);
    // exhaust flames
    if (this.mesh.userData.jets) for (const j of this.mesh.userData.jets) j.power.value = this.nitro;
    // lap counting (must pass the far side)
    const prev = this._ps ?? this.s; this._ps = this.s;
    this.half ||= abs(this.s / this.L - .5) < .12;
    if (this.half && prev > this.L - 60 && this.s < 60) {
      const lapTime = fx ? fx.raceTime - this.lapStart : 0;
      if (this.lap >= 1 && lapTime > 5) this.bestLap = min(this.bestLap || lapTime, lapTime);
      this.lapStart = fx ? fx.raceTime : 0; this.lap++; this.half = false;
      if (this.lap > this.totalLaps && !this.finished) { this.finished = true; this.finishTime = fx ? fx.raceTime : 0; if (fx) fx.onFinish(this); }
    }
    // wrong-way
    const tang = ahead(road.heading(this.s));
    this.wrong = (tang.dot(ahead(this.move)) < -.3 && this.v > 3) ? min(1, this.wrong + dt * 2) : max(0, this.wrong - dt * 3);
    this.shake = max(0, this.shake - dt * 2); this.hitFlash = max(0, this.hitFlash - dt * 3);
    return { kmh: abs(this.v) * 3.6, slip, drift: this.driftCombo, offroad: this.offroad, wet: this.wet, wrong: this.wrong, nitro: this.nitro, meter: this.meter };
  }
  get progress() { return (this.lap - 1) * this.L + this.s; }
}

// soft car-car collision resolve
export function collide(cars) {
  for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
    const a = cars[i], b = cars[j], pa = a.mesh.position, pb = b.mesh.position;
    const dx = pb.x - pa.x, dz = pb.z - pa.z, d = Math.hypot(dx, dz), minD = 2.5;
    if (d < minD && d > 1e-3) {
      const nx = dx / d, nz = dz / d, push = (minD - d) / 2;
      pa.x -= nx * push; pa.z -= nz * push; pb.x += nx * push; pb.z += nz * push;
      const rel = (b.v - a.v) * .3; a.v += rel; b.v -= rel;
      a.shake = max(a.shake, .35); b.shake = max(b.shake, .35); a.hitFlash = b.hitFlash = 1;
    }
  }
}
