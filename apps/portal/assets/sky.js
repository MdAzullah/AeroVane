/**
 * The portal's background sky: aircraft crossing the page on smooth curves.
 *
 * Smoothness rules this file keeps:
 *  - positions advance by elapsed time (dt capped at 50 ms, so a hidden tab
 *    resumes where it was instead of jumping);
 *  - motion follows an arc-length table, so speed along a curve is steady;
 *  - heading, bank and pitch are low-pass filtered, never snapped;
 *  - only pre-rendered sprites are drawn per frame (see aircraft.js);
 *  - if frames run late, fewer aircraft are flown.
 */
import { AIRCRAFT_TYPES, createAircraft, drawAircraft } from './aircraft.js';

const LAYERS = {
  far: { scale: 0.38, alpha: 0.3, speed: 34, height: 7, detail: 0 },
  mid: { scale: 0.6, alpha: 0.48, speed: 52, height: 12, detail: 1 },
  near: { scale: 0.92, alpha: 0.78, speed: 74, height: 18, detail: 1 },
};
const LAYER_ORDER = ['far', 'mid', 'near'];
/** Near aircraft keep to the top and bottom of the page, clear of the headline and cards. */
const LANES = { far: [[0.1, 0.9]], mid: [[0.08, 0.3], [0.7, 0.92]], near: [[0.05, 0.16], [0.86, 0.96]] };
const MULTIROTORS = new Set(['quad', 'hexa', 'heli']);
const SPEED_FACTOR = { quad: 0.8, hexa: 0.72, heli: 0.85, plane: 1.25, vtol: 1.1, wing: 1.35 };
const MAX_DT = 50;
const MAX_DPR = 2;
const SLOW_FRAME_MS = 20;
const FAST_FRAME_MS = 12;

const query = new URLSearchParams(location.search);
let seed = Number(query.get('seed')) || (Date.now() % 2147483647);
/** Deterministic when ?seed= is given (screenshots, tests). */
function random() {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
}
const between = (min, max) => min + (max - min) * random();
const pick = items => items[Math.floor(random() * items.length)];

class Path {
  /** Cubic Bézier from off-screen to off-screen, sampled into an arc-length table. */
  constructor(p0, p1, p2, p3) {
    this.points = [p0, p1, p2, p3];
    this.table = [];
    let length = 0;
    let previous = this.at(0);
    for (let i = 0; i <= 256; i += 1) {
      const point = this.at(i / 256);
      length += Math.hypot(point.x - previous.x, point.y - previous.y);
      this.table.push({ t: i / 256, length });
      previous = point;
    }
    this.length = length;
  }

  at(t) {
    const [a, b, c, d] = this.points;
    const u = 1 - t;
    return {
      x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x,
      y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y,
    };
  }

  /** Point and tangent angle at a distance travelled along the curve. */
  atDistance(distance) {
    const table = this.table;
    let low = 0;
    let high = table.length - 1;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (table[mid].length < distance) low = mid + 1; else high = mid;
    }
    const after = table[low];
    const before = table[Math.max(0, low - 1)];
    const span = after.length - before.length || 1;
    const t = before.t + (after.t - before.t) * Math.min(1, Math.max(0, (distance - before.length) / span));
    const point = this.at(t);
    const ahead = this.at(Math.min(1, t + 0.002));
    const behind = this.at(Math.max(0, t - 0.002));
    return { ...point, angle: Math.atan2(ahead.y - behind.y, ahead.x - behind.x) };
  }
}

/** Shortest signed difference between two angles. */
function angleDelta(from, to) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

/** Frame-rate independent exponential smoothing toward a target. */
function approach(current, target, dt, timeConstantMs) {
  return current + (target - current) * (1 - Math.exp(-dt / timeConstantMs));
}

class Flight {
  constructor(sky, layerName, progress = 0, others = []) {
    const layer = LAYERS[layerName];
    this.layerName = layerName;
    this.layer = layer;
    // Vary the traffic: avoid types already in the air when possible.
    const flying = new Set(others.map(flight => flight.type));
    const fresh = AIRCRAFT_TYPES.filter(type => !flying.has(type));
    this.type = pick(fresh.length ? fresh : AIRCRAFT_TYPES);
    this.multirotor = MULTIROTORS.has(this.type);
    this.sprite = sky.sprite(this.type, layerName);

    const { width, height } = sky;
    // Keep separation: start well away from aircraft already near either edge.
    const occupied = others.map(flight => flight.y ?? flight.path.points[0].y);
    let y0 = 0;
    let lane = LANES[layerName][0];
    // Lanes already used by this layer are skipped first (e.g. near: top vs bottom band).
    const usedLanes = new Set(others.filter(flight => flight.layerName === layerName).map(flight => flight.lane));
    const freeLanes = LANES[layerName].filter(candidate => !usedLanes.has(candidate));
    for (let attempt = 0; attempt < 12; attempt += 1) {
      lane = pick(freeLanes.length ? freeLanes : LANES[layerName]);
      y0 = height * between(lane[0], lane[1]);
      if (occupied.every(y => Math.abs(y - y0) > height * 0.14)) break;
    }
    this.lane = lane;
    const y3 = height * between(lane[0], lane[1]);
    const margin = this.sprite.size * 0.8;
    const leftToRight = random() < 0.62;
    const [startX, endX] = leftToRight ? [-margin, width + margin] : [width + margin, -margin];
    // Control points pull the curve into a gentle S or arc; amplitude scales with the page.
    const bend = height * between(0.04, 0.12) * (random() < 0.5 ? -1 : 1);
    this.path = new Path(
      { x: startX, y: y0 },
      { x: startX + (endX - startX) * between(0.25, 0.4), y: y0 + bend },
      { x: startX + (endX - startX) * between(0.6, 0.75), y: y3 - bend * between(0.4, 1.2) },
      { x: endX, y: y3 },
    );
    this.cruise = layer.speed * SPEED_FACTOR[this.type] * between(0.85, 1.15) * Math.max(0.75, Math.min(1.35, width / 1440));
    this.distance = this.path.length * progress;
    this.speed = this.cruise;
    const start = this.path.atDistance(this.distance);
    this.heading = start.angle;
    this.bank = 0;
    this.pitch = 0;
    this.wobble = random() * 1000;
    this.done = false;
  }

  update(dt, time) {
    // Multirotors surge and ease (they are not on rails); planes hold cruise speed.
    const target = this.multirotor
      ? this.cruise * (1 + 0.22 * Math.sin(time * 0.00042 + this.wobble) + 0.08 * Math.sin(time * 0.0011 + this.wobble * 2))
      : this.cruise;
    const previousSpeed = this.speed;
    this.speed = approach(this.speed, target, dt, 900);
    this.distance += this.speed * dt / 1000;
    if (this.distance >= this.path.length) { this.done = true; return; }

    const point = this.path.atDistance(this.distance);
    const previousHeading = this.heading;
    this.heading += angleDelta(this.heading, point.angle) * (1 - Math.exp(-dt / 260));
    const turnRate = angleDelta(previousHeading, this.heading) / Math.max(dt, 1) * 1000;
    if (this.multirotor) {
      // Multirotors tilt into acceleration and lean a little into turns.
      const acceleration = (this.speed - previousSpeed) / Math.max(dt, 1) * 1000;
      this.pitch = approach(this.pitch, Math.max(-0.35, Math.min(0.35, acceleration * 0.03)), dt, 300);
      this.bank = approach(this.bank, Math.max(-0.25, Math.min(0.25, turnRate * 0.9)), dt, 350);
    } else {
      // Coordinated turn: bank grows with turn rate, as a real wing does.
      this.bank = approach(this.bank, Math.max(-0.55, Math.min(0.55, turnRate * 1.6)), dt, 450);
    }
    this.x = point.x;
    this.y = point.y;
  }

  draw(ctx, time, detail) {
    if (this.done || this.x === undefined) return;
    // Fade across the first and last 6% of the path, in case an edge is visible.
    const progress = this.distance / this.path.length;
    const fade = Math.min(1, progress / 0.06, (1 - progress) / 0.06);
    drawAircraft(ctx, this.sprite, {
      x: this.x, y: this.y, heading: this.heading, bank: this.bank, pitch: this.pitch,
      height: this.layer.height, time: time + this.wobble, alpha: this.layer.alpha * fade,
      detail: Math.min(detail, this.layer.detail),
    });
  }
}

class Sky {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.sprites = new Map();
    this.flights = [];
    this.nextSpawn = 0;
    this.last = undefined;
    this.frameMs = 16.7;
    this.slowSince = 0;
    this.fastSince = 0;
    this.time = 0;
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  get maxFlights() {
    return this.width < 760 ? Math.min(3, this.capacity) : this.capacity;
  }

  resize() {
    const dpr = Math.min(MAX_DPR, devicePixelRatio || 1);
    this.width = innerWidth;
    this.height = innerHeight;
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    // Aircraft size follows the viewport (full size at 1440 px, 55% on phones),
    // in 5% steps so a window drag does not rebuild sprites every pixel.
    const unit = Math.round(Math.min(1, Math.max(0.55, this.width / 1440)) * 20) / 20;
    if (dpr !== this.dpr || unit !== this.unit) this.sprites.clear();
    this.dpr = dpr;
    this.unit = unit;
    this.capacity ??= 5;
  }

  sprite(type, layerName) {
    const key = `${type}:${layerName}`;
    if (!this.sprites.has(key)) this.sprites.set(key, createAircraft(type, { scale: LAYERS[layerName].scale * this.unit, dpr: this.dpr }));
    return this.sprites.get(key);
  }

  /** Fill the sky at load with flights already under way, so the page never starts empty. */
  populate() {
    for (let i = 0; i < this.maxFlights; i += 1) this.spawn(between(0.1, 0.8));
  }

  spawn(progress = 0) {
    const counts = { far: 0, mid: 0, near: 0 };
    for (const flight of this.flights) counts[flight.layerName] += 1;
    // At most two near aircraft at once; the rest fill the deeper layers.
    const layer = counts.near < 1 ? 'near' : counts.mid < 2 ? 'mid' : counts.near < 2 && random() < 0.4 ? 'near' : pick(['far', 'mid']);
    this.flights.push(new Flight(this, layer, progress, this.flights));
    this.flights.sort((a, b) => LAYER_ORDER.indexOf(a.layerName) - LAYER_ORDER.indexOf(b.layerName));
  }

  frame(now) {
    const dt = this.last === undefined ? 16.7 : Math.min(MAX_DT, now - this.last);
    this.last = now;
    this.time += dt;
    this.adapt(dt);

    for (const flight of this.flights) flight.update(dt, this.time);
    this.flights = this.flights.filter(flight => !flight.done);
    if (this.flights.length < this.maxFlights && this.time >= this.nextSpawn) {
      this.spawn();
      this.nextSpawn = this.time + between(900, 3200);
    }
    while (this.flights.length > this.maxFlights) this.flights.shift();
    this.draw();
  }

  draw() {
    const { ctx, dpr } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const detail = this.capacity >= 4 ? 1 : 0;
    for (const flight of this.flights) flight.draw(ctx, this.time, detail);
  }

  /** Fewer aircraft when frames run late for 2 s; more again after 6 s of headroom. */
  adapt(dt) {
    this.frameMs += (dt - this.frameMs) * 0.05;
    if (this.frameMs > SLOW_FRAME_MS) {
      this.fastSince = 0;
      this.slowSince += dt;
      if (this.slowSince > 2000 && this.capacity > 2) { this.capacity -= 1; this.slowSince = 0; }
    } else if (this.frameMs < FAST_FRAME_MS) {
      this.slowSince = 0;
      this.fastSince += dt;
      if (this.fastSince > 6000 && this.capacity < 5) { this.capacity += 1; this.fastSince = 0; }
    } else {
      this.slowSince = 0;
      this.fastSince = 0;
    }
  }
}

function start() {
  const canvas = document.querySelector('.flight-canvas');
  if (!canvas) return;
  const sky = new Sky(canvas);
  sky.populate();
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let frameId = 0;
  const loop = now => { sky.frame(now); frameId = requestAnimationFrame(loop); };
  const apply = () => {
    cancelAnimationFrame(frameId);
    sky.last = undefined;
    if (reduceMotion.matches) {
      // Still aircraft, no motion: one frame, positions frozen mid-flight.
      for (const flight of sky.flights) flight.update(0, sky.time);
      sky.draw();
    } else {
      frameId = requestAnimationFrame(loop);
    }
  };
  reduceMotion.addEventListener('change', apply);
  // A hidden tab gets no frames; resume from the same time, not a jump.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sky.last = undefined; });
  addEventListener('resize', () => { if (reduceMotion.matches) sky.draw(); });
  apply();
}

start();
