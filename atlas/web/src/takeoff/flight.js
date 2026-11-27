// The flight's model: where the camera is at each point of the scroll, when each star is
// passed, and how a star's chart position becomes a direction in the sky. Pure functions of the
// scroll position p (0 at the ground, 1 at the end), shared by the renderer and the page.
//
// The sky is the atlas's own chart. Every star has a fixed direction from the ground (its chart
// position, centred on the zenith) and a height; the camera climbs straight up, and its height
// grows exponentially with the scroll, so stars are passed at an accelerating rate.

import { hash, random } from '../sky.js';

export const ACTS = [
  { id: 'ground', name: 'Ground', from: 0, to: 0.08, secs: 4 },
  { id: 'liftoff', name: 'Liftoff', from: 0.08, to: 0.2, secs: 12 },
  { id: 'map', name: 'The map', from: 0.2, to: 0.34, secs: 15 },
  { id: 'slope', name: 'The slope', from: 0.34, to: 0.48, secs: 15 },
  { id: 'cascade', name: 'Cascade', from: 0.48, to: 0.66, secs: 16 },
  { id: 'vertical', name: 'Vertical', from: 0.66, to: 0.8, secs: 12 },
  { id: 'horizon', name: 'The horizon', from: 0.8, to: 0.9, secs: 17 },
  { id: 'atlas', name: 'The atlas', from: 0.9, to: 1, secs: 7 },
];

// Where the autopilot stops: the last act's text is fully in.
export const AUTO_END = 0.972;

export const actAt = (p) => {
  for (let i = ACTS.length - 1; i >= 0; i--) if (p >= ACTS[i].from) return i;
  return 0;
};

export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const ramp = (x, a, b) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// A monotone cubic through the keys (Fritsch–Carlson): no overshoot, no stops at the keys.
export function spline(keys) {
  const n = keys.length;
  const xs = keys.map((k) => k[0]);
  const ys = keys.map((k) => k[1]);
  const d = [];
  for (let i = 0; i < n - 1; i++) d[i] = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
  const m = new Array(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = (x - xs[i]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * ys[i] +
      (t3 - 2 * t2 + t) * h * m[i] +
      (-2 * t3 + 3 * t2) * ys[i + 1] +
      (t3 - t2) * h * m[i + 1]
    );
  };
}

// log10 of the camera's height in metres.
export const heightLog = spline([
  [0, 0.2],
  [0.08, 0.2],
  [0.2, 2.0],
  [0.34, 2.5],
  [0.48, 3.3],
  [0.66, 5.4],
  [0.8, 9.0],
  [0.845, 10.3],
  [1, 10.3],
]);

// The camera's pitch above the horizon, in radians: level on the ground, straight up by the map.
const DEG = Math.PI / 180;
export const pitchAt = spline([
  [0, 7 * DEG],
  [0.08, 8 * DEG],
  [0.19, 11 * DEG],
  [0.3, 90 * DEG],
  [1, 90 * DEG],
]);

// The stars are passed between these two points of the scroll, at a rate that grows e^RISE-fold.
export const PASS_FROM = 0.5;
export const PASS_TO = 0.792;
export const RISE = 5.5;

// When the i-th of n stars is passed.
export const passAt = (i, n) =>
  PASS_FROM + ((PASS_TO - PASS_FROM) * Math.log(1 + ((i + 0.5) * (Math.exp(RISE) - 1)) / n)) / RISE;

// How many times faster stars are being passed than at the first one.
export const paceAt = (p) => Math.exp(RISE * clamp((p - PASS_FROM) / (PASS_TO - PASS_FROM)));

export const TAN_HALF = Math.tan(30 * DEG); // half the vertical field of view

// The camera for a viewport: its field of view, and how wide the chart is drawn on the sky.
export function cameraFor(width, height, chartRatio) {
  const aspect = width / height;
  // The chart fits the view when the camera looks straight up.
  const S = Math.min(aspect * TAN_HALF * 0.9, (TAN_HALF * 0.84) / chartRatio);
  return { aspect, S, tanHalf: TAN_HALF, width, height };
}

// A star's place on screen, in normalised device coordinates, or null when it is behind the
// camera. rho is the camera's height over the star's height.
export function project(u, v, rho, cam, pitch) {
  const sp = Math.sin(pitch);
  const cp = Math.cos(pitch);
  const rx = u * cam.S;
  const ry = 1 - rho;
  const rz = -v * cam.S;
  const yc = ry * cp + rz * sp;
  const zc = ry * sp - rz * cp;
  if (zc <= 1e-3) return null;
  return [rx / (cam.aspect * cam.tanHalf * zc), yc / (cam.tanHalf * zc)];
}

// Where the chart sits on the paper at the end: to the right of the words on a wide screen,
// above them otherwise. spacing is the least distance between two stars, in chart units.
export function flatFor(width, height, chartRatio, spacing) {
  const side = width / height >= 1.45 && width >= 1100;
  let chartW;
  let cx;
  let cy;
  if (side) {
    chartW = Math.min((height * 0.78) / chartRatio, width * 0.6);
    cx = width * 0.965 - chartW / 2;
    cy = height * 0.53;
  } else {
    chartW = Math.min(width * 0.94, (height * 0.48) / chartRatio);
    cx = width / 2;
    cy = Math.max(56, height * 0.075) + (chartW * chartRatio) / 2;
  }
  return {
    side,
    chartW,
    cx,
    cy,
    // The words' box: beside the chart, or under it.
    textTop: side ? null : cy + (chartW * chartRatio) / 2 + 18,
    textWidth: side ? cx - chartW / 2 - 28 : null,
    // A star's disc is just under half the least spacing, so no two touch.
    star: clamp(spacing * (chartW / 2) * 0.46, 1.1, 3.6),
    scale: [chartW / width, -chartW / height],
    off: [(2 * cx) / width - 1, 1 - (2 * cy) / height],
  };
}

const STATUS_DIGIT = { none: 0, in_progress: 1, met: 2 };

// The stars in the order they are passed: a few on their own near the middle of the sky, then
// whole fields, then everything else in a shuffle.
export function buildSky(atlas) {
  const { world, figures, regions } = atlas.sky;
  const half = world.w / 2;
  const cx = world.w / 2;
  const cy = world.h / 2;
  const next = random(hash('takeoff'));
  const all = Object.values(atlas.items)
    .filter((i) => Number.isFinite(i.x))
    .map((i) => {
      const status = i.complete ? i.status.map(() => 'met') : i.status;
      let code = 0;
      for (let k = Math.min(status.length, 11) - 1; k >= 0; k--) code = code * 3 + STATUS_DIGIT[status[k]];
      return {
        id: i.id,
        title: i.title,
        field: i.field,
        u: (i.x - cx) / half,
        v: (i.y - cy) / half,
        n: Math.min(i.status.length, 11),
        code,
        glow: i.glow,
        met: i.met,
        moving: i.moving,
        total: i.status.length,
        complete: i.complete === true,
        key: next(),
      };
    });
  const byKey = (a, b) => a.key - b.key;
  const shuffled = [...all].sort(byKey);
  const taken = new Set();
  const order = [];
  const take = (s) => {
    if (taken.has(s.id)) return;
    taken.add(s.id);
    order.push(s);
  };
  // Solos: from different fields, near enough the zenith to pass close.
  const soloFields = new Set();
  for (const s of shuffled) {
    const d = Math.hypot(s.u, s.v);
    if (d < 0.07 || d > 0.3 || soloFields.has(s.field) || s.n < 4) continue;
    soloFields.add(s.field);
    take(s);
    if (order.length === 6) break;
  }
  // Then ten fields at a time, nearest the zenith first.
  const near = Object.values(figures)
    .map((f) => ({ id: f.id, d: Math.hypot(f.x - cx, f.y - cy) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, 10);
  for (const f of near) all.filter((s) => s.field === f.id).forEach(take);
  shuffled.forEach(take);
  order.forEach((s, i) => {
    s.p = passAt(i, order.length);
    s.L = heightLog(s.p);
  });
  const index = Object.fromEntries(order.map((s, i) => [s.id, i]));
  const edges = [];
  for (const f of Object.values(figures)) {
    for (const [a, b] of f.edges || []) {
      if (index[a] !== undefined && index[b] !== undefined) edges.push([index[a], index[b]]);
    }
  }
  const fieldMarks = Object.values(figures).map((f) => ({
    id: f.id,
    u: (f.label.x - cx) / half,
    v: (f.label.y + 2 - cy) / half,
  }));
  const regionMarks = regions.map((r) => ({
    name: r.name,
    u: (r.x + r.w / 2 - cx) / half,
    v: (r.y + 9 - cy) / half,
  }));
  // The least distance between two stars, in the chart's own units (half its width is 1).
  let spacing = Infinity;
  for (let i = 0; i < order.length; i++) {
    for (let j = i + 1; j < order.length; j++) {
      const d = Math.hypot(order[i].u - order[j].u, order[i].v - order[j].v);
      if (d < spacing) spacing = d;
    }
  }
  return { stars: order, edges, fieldMarks, regionMarks, ratio: world.h / world.w, spacing };
}

// Everything the picture needs at scroll position p, apart from the stars themselves.
export function flightAt(p) {
  const L = heightLog(p);
  const liftoff = ramp(p, 0.078, 0.1) * (1 - ramp(p, 0.24, 0.34));
  const burn = ramp(p, 0.45, 0.56) * (1 - ramp(p, 0.8, 0.82));
  const warp = Math.pow(ramp(p, 0.47, 0.79), 1.6) * (1 - ramp(p, 0.8, 0.84));
  const fall = clamp((p - 0.8) / 0.045);
  // The horizon's radius on screen: nothing, then everything.
  const horizon = p <= 0.8 ? 0 : 0.006 * Math.exp(7.2 * fall);
  const flood = ramp(p, 0.872, 0.898);
  return {
    p,
    L,
    pitch: pitchAt(p),
    thrust: clamp(liftoff + burn),
    liftoff,
    warp,
    core: (ramp(p, 0.36, 0.5) * 0.25 + ramp(p, 0.5, 0.8) * 0.75) * (1 - ramp(p, 0.8, 0.815)),
    horizon,
    flood,
    paper: p >= 0.898,
    dark: p > 0.842 && p < 0.874,
    inkStars: ramp(p, 0.9, 0.93),
    // Dimmed while the slope is argued over them, gone past the horizon.
    skyStars: (1 - 0.5 * ramp(p, 0.335, 0.36) * (1 - ramp(p, 0.455, 0.49))) * (1 - ramp(p, 0.81, 0.84)),
    grid: 1 - ramp(L, 1.3, 2.3),
    // The lit edge of the world: a hairline from the ground, a broad limb from above.
    limb: 26 - 21 * ramp(L, 0.6, 2.6),
    figures: ramp(p, 0.22, 0.3) * (1 - 0.6 * ramp(p, 0.335, 0.36)) * (1 - ramp(p, 0.5, 0.62)),
    marks: ramp(p, 0.262, 0.29) * (1 - ramp(p, 0.335, 0.358)),
    torrent: ramp(p, 0.655, 0.69) * (1 - ramp(p, 0.785, 0.8)),
    drive: (ramp(p, 0.085, 0.2) * 0.35 + ramp(p, 0.46, 0.79) * 0.65) * (1 - ramp(p, 0.8, 0.842)),
    shake: liftoff * 0.011 + warp * 0.007 + ramp(p, 0.8, 0.842) * (1 - ramp(p, 0.842, 0.848)) * 0.012,
  };
}

// The camera's height in words: a number and a unit.
export function altitude(L) {
  const H = 10 ** L;
  const fmt = (x) => (x < 10 ? x.toFixed(2) : x < 100 ? x.toFixed(1) : Math.round(x).toLocaleString('en-GB'));
  if (H < 1000) return [H < 10 ? H.toFixed(1) : String(Math.round(H)), 'm'];
  if (H < 1e6) return [fmt(H / 1e3), 'km'];
  if (H < 1e9) return [fmt(H / 1e6), 'Mm'];
  return [fmt(H / 1e9), 'Gm'];
}
