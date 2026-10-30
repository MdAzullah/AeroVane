/**
 * Top-down aircraft for the portal sky, drawn on canvas.
 *
 * Each aircraft faces +x, so its left (port, red light) side is -y. Everything
 * costly — shading, outlines, the blurred ground shadow — is drawn once into
 * sprite canvases at the screen's pixel density; a frame only copies sprites
 * and adds the moving parts (rotor discs, lights).
 */

export const AIRCRAFT_TYPES = ['quad', 'hexa', 'plane', 'vtol', 'wing', 'heli'];

const STEEL = { light: '#c3ccd3', mid: '#6b7680', dark: '#262e35', edge: 'rgba(8, 12, 16, .85)', rim: 'rgba(214, 226, 236, .55)' };
const CARBON = { light: '#55606a', dark: '#161b20' };
const TAU = Math.PI * 2;

/** Shading for a surface: lit on the -y edge, shadowed on +y (one light for every part). */
function shell(ctx, top, bottom, light = STEEL.light, mid = STEEL.mid, dark = STEEL.dark) {
  const gradient = ctx.createLinearGradient(0, top, 0, bottom);
  gradient.addColorStop(0, light);
  gradient.addColorStop(0.45, mid);
  gradient.addColorStop(1, dark);
  return gradient;
}

function finish(ctx, path, fill, lineWidth = 1.1) {
  ctx.fillStyle = fill;
  ctx.fill(path);
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = STEEL.edge;
  ctx.stroke(path);
}

/** A thin bright line along the lit edge, which is what makes metal read as metal. */
function rim(ctx, draw, width = 0.9) {
  ctx.save();
  ctx.lineWidth = width;
  ctx.strokeStyle = STEEL.rim;
  ctx.lineCap = 'round';
  ctx.beginPath();
  draw();
  ctx.stroke();
  ctx.restore();
}

/** Tapered carbon arm from the hub to a motor. */
function arm(ctx, x0, y0, x1, y1, hubWidth, tipWidth) {
  const angle = Math.atan2(y1 - y0, x1 - x0);
  const length = Math.hypot(x1 - x0, y1 - y0);
  ctx.save();
  ctx.translate(x0, y0);
  ctx.rotate(angle);
  const path = new Path2D();
  path.moveTo(0, -hubWidth / 2);
  path.lineTo(length, -tipWidth / 2);
  path.lineTo(length, tipWidth / 2);
  path.lineTo(0, hubWidth / 2);
  path.closePath();
  finish(ctx, path, shell(ctx, -hubWidth / 2, hubWidth / 2, CARBON.light, '#2b333a', CARBON.dark), 0.8);
  ctx.restore();
}

function motor(ctx, x, y, r) {
  const bell = new Path2D();
  bell.arc(x, y, r, 0, TAU);
  const gradient = ctx.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
  gradient.addColorStop(0, '#9aa5ae');
  gradient.addColorStop(0.55, '#3a434b');
  gradient.addColorStop(1, '#0f1418');
  finish(ctx, bell, gradient, 0.8);
  ctx.fillStyle = 'rgba(10, 14, 18, .9)';
  ctx.beginPath();
  ctx.arc(x, y, r * 0.32, 0, TAU);
  ctx.fill();
}

function roundedRect(x, y, w, h, r) {
  const path = new Path2D();
  path.roundRect(x, y, w, h, r);
  return path;
}

/**
 * Geometry per type, in sprite units (about 1 unit = 1 CSS px at scale 1).
 * rotors: { x, y, r, dir, edge } — edge rotors (pushers, tail rotors) are seen side-on.
 * lights: { x, y, color, strobe }.
 */
const DESIGNS = {
  quad: {
    extent: 78,
    rotors: [[38, -38, 1], [38, 38, -1], [-38, 38, 1], [-38, -38, -1]].map(([x, y, dir]) => ({ x, y, r: 30, dir })),
    lights: [{ x: 41, y: -41, color: 'red' }, { x: 41, y: 41, color: 'green' }, { x: -22, y: 0, color: 'white', strobe: true }],
    draw(ctx) {
      for (const [x, y] of [[38, -38], [38, 38], [-38, 38], [-38, -38]]) arm(ctx, 0, 0, x, y, 9, 5);
      for (const [x, y] of [[38, -38], [38, 38], [-38, 38], [-38, -38]]) motor(ctx, x, y, 6.5);
      // Main body: rounded shell with a lighter top plate, battery strap and front gimbal.
      const body = roundedRect(-25, -15, 50, 30, 11);
      finish(ctx, body, shell(ctx, -15, 15));
      const plate = roundedRect(-16, -9.5, 30, 19, 7);
      finish(ctx, plate, shell(ctx, -9.5, 9.5, '#dde4ea', '#8a96a0', '#3a444c'), 0.7);
      ctx.fillStyle = 'rgba(14, 18, 22, .8)';
      ctx.fillRect(-4, -15, 3, 30);
      rim(ctx, () => { ctx.moveTo(-18, -13.6); ctx.quadraticCurveTo(0, -15.5, 18, -13.6); });
      // GPS mast puck at the rear.
      const gps = new Path2D();
      gps.arc(-19, 0, 5.2, 0, TAU);
      finish(ctx, gps, shell(ctx, -5, 5, '#e6ebef', '#9aa4ad', '#4a535b'), 0.7);
      // Camera gimbal under the nose.
      const gimbal = roundedRect(24, -6, 10, 12, 3.5);
      finish(ctx, gimbal, shell(ctx, -6, 6, '#7d8891', '#353e46', '#11161a'), 0.7);
      ctx.fillStyle = '#0b1a24';
      ctx.beginPath();
      ctx.arc(33.5, 0, 2.6, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(120, 220, 255, .55)';
      ctx.beginPath();
      ctx.arc(33.1, -0.7, 0.9, 0, TAU);
      ctx.fill();
    },
  },

  hexa: {
    extent: 84,
    rotors: Array.from({ length: 6 }, (_, i) => {
      const angle = (i * 60 + 30) * Math.PI / 180;
      return { x: Math.cos(angle) * 54, y: Math.sin(angle) * 54, r: 25, dir: i % 2 ? 1 : -1 };
    }),
    lights: [
      { x: Math.cos(-Math.PI / 6) * 58, y: Math.sin(-Math.PI / 6) * 58, color: 'red' },
      { x: Math.cos(Math.PI / 6) * 58, y: Math.sin(Math.PI / 6) * 58, color: 'green' },
      { x: -10, y: 0, color: 'white', strobe: true },
    ],
    draw(ctx) {
      for (let i = 0; i < 6; i += 1) {
        const angle = (i * 60 + 30) * Math.PI / 180;
        arm(ctx, 0, 0, Math.cos(angle) * 54, Math.sin(angle) * 54, 8, 4.5);
      }
      for (let i = 0; i < 6; i += 1) {
        const angle = (i * 60 + 30) * Math.PI / 180;
        motor(ctx, Math.cos(angle) * 54, Math.sin(angle) * 54, 6);
      }
      // Two stacked round centre plates (the classic hexa frame), canopy on top.
      const lower = new Path2D();
      lower.arc(0, 0, 22, 0, TAU);
      finish(ctx, lower, shell(ctx, -22, 22, CARBON.light, '#262d33', CARBON.dark));
      const canopy = new Path2D();
      canopy.ellipse(2, 0, 15, 12, 0, 0, TAU);
      finish(ctx, canopy, shell(ctx, -12, 12, '#e2e8ed', '#86939e', '#2f3840'), 0.8);
      rim(ctx, () => { ctx.ellipse(2, 0, 13.5, 10.5, 0, Math.PI * 1.15, Math.PI * 1.85); });
      ctx.fillStyle = 'rgba(14, 18, 22, .75)';
      ctx.beginPath();
      ctx.arc(-10, 0, 3, 0, TAU);
      ctx.fill();
    },
  },

  plane: {
    extent: 92,
    rotors: [{ x: -58, y: 0, r: 17, dir: 1, edge: true }],
    lights: [{ x: 2, y: -86, color: 'red' }, { x: 2, y: 86, color: 'green' }, { x: -52, y: 0, color: 'white', strobe: true }],
    draw(ctx) {
      // Tapered high wing with slight sweep.
      const wing = new Path2D();
      wing.moveTo(14, -6); wing.lineTo(6, -86); wing.lineTo(-6, -86); wing.lineTo(-8, -6);
      wing.lineTo(-8, 6); wing.lineTo(-6, 86); wing.lineTo(6, 86); wing.lineTo(14, 6); wing.closePath();
      finish(ctx, wing, shell(ctx, -86, 86));
      rim(ctx, () => { ctx.moveTo(13, -7); ctx.lineTo(6, -84); });
      // Ailerons and flaps as panel lines.
      ctx.strokeStyle = 'rgba(10, 14, 18, .55)';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(-3, -84); ctx.lineTo(-4, -46); ctx.moveTo(-3, 84); ctx.lineTo(-4, 46);
      ctx.moveTo(-5, -44); ctx.lineTo(-5, -10); ctx.moveTo(-5, 44); ctx.lineTo(-5, 10);
      ctx.stroke();
      // Horizontal tail.
      const tail = new Path2D();
      tail.moveTo(-42, -4); tail.lineTo(-48, -27); tail.lineTo(-56, -27); tail.lineTo(-55, -4);
      tail.lineTo(-55, 4); tail.lineTo(-56, 27); tail.lineTo(-48, 27); tail.lineTo(-42, 4); tail.closePath();
      finish(ctx, tail, shell(ctx, -27, 27));
      // Fuselage: rounded nose, tapering to the pusher mount.
      const body = new Path2D();
      body.moveTo(52, 0);
      body.bezierCurveTo(50, -8, 38, -10, 22, -9.5);
      body.lineTo(-40, -4.5); body.lineTo(-54, -3); body.lineTo(-54, 3); body.lineTo(-40, 4.5);
      body.lineTo(22, 9.5);
      body.bezierCurveTo(38, 10, 50, 8, 52, 0);
      finish(ctx, body, shell(ctx, -10, 10, '#d2d9df', '#7a858f', '#2a3239'));
      rim(ctx, () => { ctx.moveTo(48, -4); ctx.bezierCurveTo(40, -8.5, 30, -9, 20, -8.5); });
      // Vertical fin seen from above.
      ctx.fillStyle = '#20282e';
      ctx.fillRect(-55, -1.2, 18, 2.4);
      // Camera window under the nose.
      ctx.fillStyle = 'rgba(70, 170, 220, .45)';
      ctx.beginPath();
      ctx.ellipse(36, 0, 6, 3.4, 0, 0, TAU);
      ctx.fill();
    },
  },

  vtol: {
    extent: 96,
    rotors: [
      { x: 44, y: -42, r: 21, dir: 1 }, { x: 44, y: 42, r: 21, dir: -1 },
      { x: -40, y: -42, r: 21, dir: -1 }, { x: -40, y: 42, r: 21, dir: 1 },
      { x: -64, y: 0, r: 16, dir: 1, edge: true },
    ],
    lights: [{ x: 0, y: -90, color: 'red' }, { x: 0, y: 90, color: 'green' }, { x: -58, y: 0, color: 'white', strobe: true }],
    draw(ctx) {
      const wing = new Path2D();
      wing.moveTo(12, -6); wing.lineTo(6, -90); wing.lineTo(-7, -90); wing.lineTo(-9, -6);
      wing.lineTo(-9, 6); wing.lineTo(-7, 90); wing.lineTo(6, 90); wing.lineTo(12, 6); wing.closePath();
      finish(ctx, wing, shell(ctx, -90, 90));
      rim(ctx, () => { ctx.moveTo(11, -7); ctx.lineTo(6, -88); });
      // Two lift booms carrying four vertical-lift rotors.
      for (const y of [-42, 42]) {
        const boom = roundedRect(-44, y - 3, 92, 6, 3);
        finish(ctx, boom, shell(ctx, y - 3, y + 3, CARBON.light, '#2a3238', CARBON.dark), 0.8);
        motor(ctx, 44, y, 6);
        motor(ctx, -40, y, 6);
      }
      const tail = new Path2D();
      tail.moveTo(-46, -4); tail.lineTo(-52, -25); tail.lineTo(-60, -25); tail.lineTo(-59, -4);
      tail.lineTo(-59, 4); tail.lineTo(-60, 25); tail.lineTo(-52, 25); tail.lineTo(-46, 4); tail.closePath();
      finish(ctx, tail, shell(ctx, -25, 25));
      const body = new Path2D();
      body.moveTo(54, 0);
      body.bezierCurveTo(52, -9, 40, -11, 22, -10.5);
      body.lineTo(-44, -5); body.lineTo(-60, -3.2); body.lineTo(-60, 3.2); body.lineTo(-44, 5);
      body.lineTo(22, 10.5);
      body.bezierCurveTo(40, 11, 52, 9, 54, 0);
      finish(ctx, body, shell(ctx, -11, 11, '#d6dde3', '#7c8791', '#2a3239'));
      rim(ctx, () => { ctx.moveTo(50, -4.5); ctx.bezierCurveTo(42, -9.5, 30, -10, 20, -9.5); });
      ctx.fillStyle = '#20282e';
      ctx.fillRect(-60, -1.2, 18, 2.4);
    },
  },

  wing: {
    extent: 92,
    rotors: [{ x: -34, y: 0, r: 16, dir: 1, edge: true }],
    lights: [{ x: -26, y: -88, color: 'red' }, { x: -26, y: 88, color: 'green' }, { x: -24, y: 0, color: 'white', strobe: true }],
    draw(ctx) {
      // Swept flying wing (X8-style): blended centre body, winglets at the tips.
      const wing = new Path2D();
      wing.moveTo(40, 0);
      wing.bezierCurveTo(38, -14, 22, -22, 2, -34);
      wing.lineTo(-22, -88); wing.lineTo(-36, -90); wing.lineTo(-30, -40);
      wing.bezierCurveTo(-28, -22, -26, -10, -28, 0);
      wing.bezierCurveTo(-26, 10, -28, 22, -30, 40);
      wing.lineTo(-36, 90); wing.lineTo(-22, 88); wing.lineTo(2, 34);
      wing.bezierCurveTo(22, 22, 38, 14, 40, 0);
      wing.closePath();
      finish(ctx, wing, shell(ctx, -90, 90, '#c8d0d6', '#6f7a84', '#232b31'));
      rim(ctx, () => { ctx.moveTo(38, -6); ctx.bezierCurveTo(34, -16, 20, -24, 2, -33); ctx.lineTo(-21, -86); });
      // Elevons.
      ctx.strokeStyle = 'rgba(10, 14, 18, .6)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(-28, -36); ctx.lineTo(-33, -82); ctx.moveTo(-28, 36); ctx.lineTo(-33, 82);
      ctx.stroke();
      // Winglets seen from above.
      ctx.fillStyle = '#1d252b';
      ctx.fillRect(-36, -91, 15, 2.4);
      ctx.fillRect(-36, 88.6, 15, 2.4);
      // Centre pod.
      const pod = new Path2D();
      pod.ellipse(14, 0, 19, 7, 0, 0, TAU);
      finish(ctx, pod, shell(ctx, -10, 10, '#dde3e8', '#8995a0', '#323b43'), 0.8);
      rim(ctx, () => { ctx.ellipse(14, 0, 16.5, 5.5, 0, Math.PI * 1.1, Math.PI * 1.9); });
    },
  },

  heli: {
    extent: 92,
    rotors: [{ x: 4, y: 0, r: 62, dir: 1, blades: 2 }, { x: -80, y: 5, r: 10, dir: -1, edge: true, along: true }],
    lights: [{ x: 6, y: -11, color: 'red' }, { x: 6, y: 11, color: 'green' }, { x: -80, y: 0, color: 'white', strobe: true }],
    draw(ctx) {
      // Tail boom with horizontal stabiliser.
      const boom = new Path2D();
      boom.moveTo(-18, -4); boom.lineTo(-80, -2); boom.lineTo(-80, 2); boom.lineTo(-18, 4); boom.closePath();
      finish(ctx, boom, shell(ctx, -4, 4));
      const stab = roundedRect(-64, -11, 6, 22, 2);
      finish(ctx, stab, shell(ctx, -11, 11), 0.7);
      // Teardrop cabin with a tinted canopy.
      const body = new Path2D();
      body.moveTo(34, 0);
      body.bezierCurveTo(33, -12, 18, -15, 2, -14);
      body.bezierCurveTo(-12, -13, -22, -8, -24, 0);
      body.bezierCurveTo(-22, 8, -12, 13, 2, 14);
      body.bezierCurveTo(18, 15, 33, 12, 34, 0);
      finish(ctx, body, shell(ctx, -15, 15, '#d4dbe1', '#7a858f', '#262e35'));
      const canopy = new Path2D();
      canopy.moveTo(32, 0);
      canopy.bezierCurveTo(31, -9, 22, -11, 14, -10);
      canopy.lineTo(14, 10);
      canopy.bezierCurveTo(22, 11, 31, 9, 32, 0);
      const glass = ctx.createLinearGradient(14, -10, 30, 10);
      glass.addColorStop(0, 'rgba(150, 215, 245, .75)');
      glass.addColorStop(1, 'rgba(18, 48, 66, .9)');
      finish(ctx, canopy, glass, 0.7);
      rim(ctx, () => { ctx.moveTo(28, -7); ctx.bezierCurveTo(24, -10, 18, -10.5, 15, -10); });
      // Rotor head.
      motor(ctx, 4, 0, 5.5);
    },
  },
};

/** Builds the static sprites for one aircraft type at one display scale. */
export function createAircraft(type, { scale = 1, dpr = 1 } = {}) {
  const design = DESIGNS[type];
  if (!design) throw new Error(`unknown aircraft type: ${type}`);
  const half = design.extent + 12;
  const pixels = Math.ceil(half * 2 * scale * dpr);
  const body = makeCanvas(pixels);
  const ctx = body.getContext('2d');
  ctx.setTransform(scale * dpr, 0, 0, scale * dpr, pixels / 2, pixels / 2);
  ctx.lineJoin = 'round';
  design.draw(ctx);

  // Ground shadow: the silhouette plus faint rotor discs, darkened, then blurred once.
  const silhouette = makeCanvas(pixels);
  const silhouetteCtx = silhouette.getContext('2d');
  silhouetteCtx.drawImage(body, 0, 0);
  silhouetteCtx.setTransform(scale * dpr, 0, 0, scale * dpr, pixels / 2, pixels / 2);
  silhouetteCtx.fillStyle = 'rgba(0, 0, 0, .35)';
  for (const rotor of design.rotors) {
    silhouetteCtx.beginPath();
    if (rotor.edge) silhouetteCtx.rect(rotor.x - 1.5, rotor.y - rotor.r, 3, rotor.r * 2);
    else silhouetteCtx.arc(rotor.x, rotor.y, rotor.r * 0.95, 0, TAU);
    silhouetteCtx.fill();
  }
  silhouetteCtx.setTransform(1, 0, 0, 1, 0, 0);
  silhouetteCtx.globalCompositeOperation = 'source-in';
  silhouetteCtx.fillStyle = 'rgb(0, 4, 8)';
  silhouetteCtx.fillRect(0, 0, pixels, pixels);
  const shadow = makeCanvas(pixels);
  const shadowCtx = shadow.getContext('2d');
  shadowCtx.filter = `blur(${Math.max(1, 5 * scale * dpr)}px)`;
  shadowCtx.drawImage(silhouette, 0, 0);

  return { type, scale, dpr, body, shadow, size: pixels / dpr, rotors: design.rotors, lights: design.lights };
}

function makeCanvas(size) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(size, size);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return canvas;
}

/** Shared rotor-disc sprite: translucent, brighter rim, as a camera sees a spinning prop. */
const discCache = new Map();
function rotorDisc(radiusPx) {
  const key = Math.round(radiusPx * 2);
  if (discCache.has(key)) return discCache.get(key);
  const size = Math.ceil(radiusPx * 2 + 4);
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext('2d');
  const c = size / 2;
  const gradient = ctx.createRadialGradient(c, c, radiusPx * 0.12, c, c, radiusPx);
  gradient.addColorStop(0, 'rgba(210, 225, 235, .05)');
  gradient.addColorStop(0.7, 'rgba(205, 220, 232, .11)');
  gradient.addColorStop(0.93, 'rgba(225, 236, 245, .24)');
  gradient.addColorStop(1, 'rgba(225, 236, 245, 0)');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.arc(c, c, radiusPx, 0, TAU);
  ctx.fill();
  discCache.set(key, canvas);
  return canvas;
}

const LIGHT_COLORS = { red: '255, 70, 70', green: '70, 255, 150', white: '235, 245, 255' };

/**
 * Draws one aircraft. `heading` in radians (0 = +x), `bank` in radians (a
 * left/right roll: the top-down silhouette narrows across the wings), `pitch`
 * in radians (nose up/down: it shortens along the body), `height`
 * offsets the ground shadow, `time` in ms drives rotors and lights.
 */
export function drawAircraft(ctx, aircraft, { x, y, heading = 0, bank = 0, pitch = 0, height = 18, time = 0, alpha = 1, detail = 1 }) {
  const { size, scale } = aircraft;
  const half = size / 2;
  const roll = Math.cos(bank);
  const nose = Math.cos(pitch);

  ctx.save();
  ctx.globalAlpha = alpha * 0.8;
  ctx.translate(x + height * 0.55 * scale, y + height * scale);
  ctx.rotate(heading);
  ctx.scale(nose, roll);
  ctx.drawImage(aircraft.shadow, -half, -half, size, size);
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(heading);
  ctx.scale(nose, roll);
  ctx.drawImage(aircraft.body, -half, -half, size, size);

  for (const rotor of aircraft.rotors) drawRotor(ctx, rotor, scale, time, detail);
  if (detail > 0) for (const light of aircraft.lights) drawLight(ctx, light, scale, time);
  ctx.restore();
}

function drawRotor(ctx, rotor, scale, time, detail) {
  const cx = rotor.x * scale;
  const cy = rotor.y * scale;
  const r = rotor.r * scale;
  if (rotor.edge) {
    // A pusher or tail rotor, seen edge-on: a thin shimmering bar.
    const flicker = 0.16 + 0.06 * Math.sin(time * 0.05 + rotor.x);
    ctx.fillStyle = `rgba(215, 228, 238, ${flicker})`;
    if (rotor.along) ctx.fillRect(cx - r, cy - 1.1 * scale, r * 2, 2.2 * scale);
    else ctx.fillRect(cx - 1.1 * scale, cy - r, 2.2 * scale, r * 2);
    return;
  }
  const disc = rotorDisc(r);
  ctx.drawImage(disc, cx - disc.width / 2, cy - disc.height / 2);
  if (detail <= 0) return;
  // Blade shimmer: real props alias on camera into slow-drifting blades. A slow
  // apparent rotation (~0.6 rev/s) avoids the flicker of a 'true' 6000 rpm spin.
  const blades = rotor.blades ?? 2;
  const phase = rotor.dir * time * 0.0038 + rotor.x;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(phase);
  ctx.strokeStyle = 'rgba(225, 235, 245, .09)';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1, r * 0.13);
  ctx.beginPath();
  for (let i = 0; i < blades; i += 1) {
    const angle = (i / blades) * TAU;
    ctx.moveTo(Math.cos(angle) * r * 0.18, Math.sin(angle) * r * 0.18);
    ctx.lineTo(Math.cos(angle) * r * 0.92, Math.sin(angle) * r * 0.92);
  }
  ctx.stroke();
  ctx.restore();
}

/** One pre-drawn glow per colour, stamped with globalAlpha (no per-frame gradients). */
const glowCache = new Map();
function glowSprite(color) {
  if (glowCache.has(color)) return glowCache.get(color);
  const size = 64;
  const canvas = makeCanvas(size);
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, `rgba(${LIGHT_COLORS[color]}, .95)`);
  gradient.addColorStop(0.25, `rgba(${LIGHT_COLORS[color]}, .45)`);
  gradient.addColorStop(1, `rgba(${LIGHT_COLORS[color]}, 0)`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  glowCache.set(color, canvas);
  return canvas;
}

function drawLight(ctx, light, scale, time) {
  const on = light.strobe ? (time % 1400) < 70 || ((time - 180) % 1400 + 1400) % 1400 < 50 : true;
  const strength = light.strobe ? (on ? 1 : 0) : 0.75 + 0.25 * Math.sin(time * 0.004);
  if (strength <= 0) return;
  const radius = (light.strobe ? 9 : 5) * scale;
  const alpha = ctx.globalAlpha;
  ctx.globalAlpha = alpha * strength;
  ctx.drawImage(glowSprite(light.color), light.x * scale - radius, light.y * scale - radius, radius * 2, radius * 2);
  ctx.globalAlpha = alpha;
}
