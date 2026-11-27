// Runs the flight: reads the scroll, moves the camera, draws the frame, and keeps the page's
// words and instruments in step. Everything per-frame is written straight to the DOM; React
// renders the markup once and stays out of the way.

import { Engine } from './engine.js';
import {
  ACTS,
  AUTO_END,
  actAt,
  altitude,
  cameraFor,
  clamp,
  flatFor,
  flightAt,
  paceAt,
  project,
  ramp,
} from './flight.js';
import { createSound } from './sound.js';

const LABELS = 8;
const FLYERS = 20;
const EASE = (t) => t * t * (3 - 2 * t);

export function startFlight(root, sky, { onOpen, fieldName }) {
  const $ = (name) => root.querySelector(`[data-tk="${name}"]`);
  const canvas = $('gl');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const { stars, edges, fieldMarks, regionMarks, ratio, spacing } = sky;
  const n = stars.length;

  let engine = null;
  try {
    engine = new Engine(canvas);
  } catch (error) {
    // No WebGL2: the words and instruments still run over a plain ground.
    root.classList.add('no-gl');
    console.warn(error);
  }
  const sound = createSound();

  // ---- Layout -------------------------------------------------------------------------
  let width = 1;
  let height = 1;
  let dpr = 1;
  let cam = cameraFor(1, 1, ratio);
  let flat = flatFor(1, 1, ratio, spacing);
  let scrollMax = 1;
  let lookUp = [];

  // Lowered a step at a time if this machine cannot keep up (see step()).
  let quality = 1;
  let slow = 0;
  function layout() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, width * height > 2.4e6 ? 1.25 : 1.75) * quality;
    cam = cameraFor(width, height, ratio);
    flat = flatFor(width, height, ratio, spacing);
    root.classList.toggle('end-side', flat.side);
    root.style.setProperty('--end-top', flat.side ? 'auto' : `${flat.textTop.toFixed(0)}px`);
    root.style.setProperty('--end-width', flat.side ? `${flat.textWidth.toFixed(0)}px` : 'auto');
    root.style.setProperty('--chart-w', flat.chartW.toFixed(0));
    root.classList.toggle('end-small', flat.chartW < 640);
    scrollMax = Math.max(1, document.documentElement.scrollHeight - height);
    // A star is lit as it leaves the view, or just before it is reached if it never leaves.
    for (const s of stars) {
      const r0 = Math.max(Math.abs(s.u * cam.S) / (cam.aspect * cam.tanHalf), Math.abs(s.v * cam.S) / cam.tanHalf);
      s.lit = clamp(1 - r0 / 1.04, 0.06, 0.9);
      s.ly = s.L - Math.log10(s.lit);
      s.seed = s.key;
    }
    if (engine) {
      engine.resize(Math.round(width * dpr), Math.round(height * dpr));
      engine.setStars(stars, edges);
    }
    lookUp = stars.map((s) => project(s.u, s.v, 0, cam, Math.PI / 2));
    marksKey = '';
  }

  // ---- Words --------------------------------------------------------------------------
  const beats = [...root.querySelectorAll('[data-beat]')].map((el) => {
    const [a, b] = el.dataset.beat.split(',').map(Number);
    return { el, a, b, shown: null, squeeze: [...el.querySelectorAll('[data-squeeze]')] };
  });
  const title = $('title');

  function updateBeats(p) {
    for (const beat of beats) {
      const t = (p - beat.a) / (beat.b - beat.a);
      const shown = t > -0.02 && t < 1.02;
      if (shown !== beat.shown) {
        beat.shown = shown;
        beat.el.style.visibility = shown ? 'visible' : 'hidden';
        beat.el.toggleAttribute('inert', !shown);
      }
      if (!shown) continue;
      const o = Math.min(EASE(clamp(t / 0.2)), EASE(clamp((1 - t) / 0.2)));
      beat.el.style.setProperty('--o', o.toFixed(3));
      beat.el.style.setProperty('--t', clamp(t).toFixed(3));
      for (const el of beat.squeeze) {
        // The type itself is compressed: the width axis runs down as the beat plays.
        const [from, to] = el.dataset.squeeze.split(',').map(Number);
        const w = from + (to - from) * EASE(clamp((t - 0.1) / 0.5));
        el.style.fontVariationSettings = `"wdth" ${w.toFixed(1)}`;
      }
    }
    if (title && p < 0.09) {
      // TAKEOFF stands on the ground, tall and narrow, then is pulled wide as the engine lights.
      const t = EASE(clamp((p - 0.012) / 0.06));
      title.style.fontVariationSettings = `"wdth" ${(50 + 100 * t).toFixed(1)}, "wght" ${(900 - 300 * t).toFixed(0)}`;
      title.style.letterSpacing = `${(t * 0.22).toFixed(3)}em`;
    }
  }

  // ---- Instruments --------------------------------------------------------------------
  const text = new Map();
  const write = (name, value) => {
    if (text.get(name) === value) return;
    text.set(name, value);
    const el = $(name);
    if (el) el.textContent = value;
  };
  const fieldIds = [...new Set(stars.map((s) => s.field))];
  const fieldIndex = Object.fromEntries(fieldIds.map((id, i) => [id, i]));
  const fieldTotal = fieldIds.map((id) => stars.filter((s) => s.field === id).length);
  const fieldLit = fieldIds.map(() => 0);
  const fieldCells = fieldIds.map((id) => root.querySelector(`[data-f="${id}"]`));
  let lit = 0;
  let fieldsDone = 0;

  function setLit(next) {
    if (next === lit) return;
    const touched = new Set();
    const step = next > lit ? 1 : -1;
    for (let i = lit; i !== next; i += step) {
      const star = stars[step > 0 ? i : i - 1];
      const f = fieldIndex[star.field];
      fieldLit[f] += step;
      touched.add(f);
      if (step > 0 && next - lit < 40) sound.tick(f);
    }
    lit = next;
    for (const f of touched) {
      const cell = fieldCells[f];
      if (!cell) continue;
      const k = fieldLit[f] / fieldTotal[f];
      cell.style.setProperty('--k', k.toFixed(3));
      cell.classList.toggle('done', k >= 1);
    }
    fieldsDone = fieldLit.filter((v, i) => v >= fieldTotal[i]).length;
  }

  const sparkClip = $('spark-clip');
  const sparkDot = $('spark-dot');
  const curveClip = $('curve-clip');
  const curveDot = $('curve-dot');
  const railFill = $('rail-fill');
  const CURVE_K = 7;
  const curveY = (x) => 500 - (470 * (Math.exp(CURVE_K * x) - 1)) / (Math.exp(CURVE_K * 0.8) - 1);

  function updateHud(p, f) {
    const over = p > 0.772;
    const [value, unit] = altitude(f.L);
    write('alt', over ? 'OVER' : value);
    write('alt-unit', over ? '' : unit);
    write('lit', String(lit).padStart(3, '0'));
    const pace = paceAt(p);
    write('pace', over ? '×∞' : `×${pace < 10 ? pace.toFixed(1) : Math.round(pace)}`);
    write('fields', String(fieldsDone).padStart(2, '0'));
    if (sparkClip) sparkClip.setAttribute('width', (p * 100).toFixed(2));
    if (sparkDot) {
      sparkDot.setAttribute('cx', (p * 100).toFixed(2));
      sparkDot.setAttribute('cy', (38 - (lit / n) * 36).toFixed(2));
    }
    if (railFill) railFill.style.transform = `scaleY(${p.toFixed(4)})`;
    if (curveClip) {
      const t = clamp((p - 0.35) / 0.12);
      curveClip.setAttribute('width', (t * 1000).toFixed(1));
      if (curveDot) {
        const y = curveY(t);
        curveDot.style.left = `${(t * 100).toFixed(2)}%`;
        curveDot.style.top = `${(y / 6).toFixed(2)}%`;
        curveDot.style.opacity = y < -10 || t <= 0 ? 0 : 1;
      }
    }
  }

  // ---- Names on the sky: regions and fields, at the map and on paper -------------------
  const marksBox = $('marks');
  const marks = [];
  for (const r of regionMarks) {
    const el = document.createElement('span');
    el.className = 'tk-region';
    el.textContent = r.name;
    marksBox.append(el);
    marks.push({ el, u: r.u, v: r.v });
  }
  for (const m of fieldMarks) {
    const el = document.createElement('span');
    el.className = 'tk-code';
    el.textContent = m.id;
    marksBox.append(el);
    marks.push({ el, u: m.u, v: m.v });
  }
  let marksKey = '';

  const toPx = (ndc) => [(ndc[0] * 0.5 + 0.5) * width, (0.5 - ndc[1] * 0.5) * height];
  const flatPx = (u, v) => [flat.cx + (u * flat.chartW) / 2, flat.cy + (v * flat.chartW) / 2];

  function updateMarks(f) {
    const onPaper = f.paper;
    const opacity = onPaper ? f.inkStars : f.marks;
    const key = opacity < 0.004 ? 'off' : `${onPaper}|${f.pitch.toFixed(4)}|${width}|${height}`;
    marksBox.style.opacity = opacity.toFixed(3);
    if (key === marksKey) return;
    marksKey = key;
    marksBox.style.visibility = key === 'off' ? 'hidden' : 'visible';
    if (key === 'off') return;
    for (const m of marks) {
      let at = null;
      if (onPaper) at = flatPx(m.u, m.v);
      else {
        const ndc = project(m.u, m.v, 0, cam, f.pitch);
        if (ndc) at = toPx(ndc);
      }
      m.el.style.transform = at ? `translate3d(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px, 0) translate(-50%, 0)` : 'scale(0)';
    }
  }

  // ---- Titles beside the stars being reached -------------------------------------------
  const labelsBox = $('labels');
  const labels = Array.from({ length: LABELS }, () => {
    const el = document.createElement('div');
    el.className = 'tk-label';
    el.innerHTML = '<b></b><span></span>';
    labelsBox.append(el);
    return { el, star: -1, id: el.firstChild, name: el.lastChild };
  });

  function updateLabels(f) {
    const wanted = new Map();
    if (!f.paper && f.p > 0.475 && f.p < 0.81) {
      const found = [];
      for (let i = lit; i < n && i < lit + 60; i++) {
        const s = stars[i];
        if (s.L - f.L > 0.56) break;
        const rho = 10 ** (f.L - s.ly);
        const e = ramp(rho, 0.3 * s.lit, s.lit);
        if (e < 0.03) continue;
        const ndc = project(s.u, s.v, rho, cam, f.pitch);
        if (!ndc || Math.abs(ndc[0]) > 0.96 || Math.abs(ndc[1]) > 0.94) continue;
        found.push({ i, e, at: toPx(ndc), side: ndc[0] > 0.45 ? -1 : 1 });
      }
      found.sort((a, b) => b.e - a.e);
      const kept = found.slice(0, LABELS).sort((a, b) => a.at[1] - b.at[1]);
      // Stars of one field arrive together: their titles are stacked, not piled.
      for (let k = 1; k < kept.length; k++) {
        for (let j = 0; j < k; j++) {
          if (Math.abs(kept[k].at[0] - kept[j].at[0]) < 320 && kept[k].at[1] - kept[j].at[1] < 46) {
            kept[k].at[1] = kept[j].at[1] + 46;
          }
        }
      }
      for (const item of kept) wanted.set(item.i, item);
    }
    for (const label of labels) {
      if (label.star >= 0 && !wanted.has(label.star)) {
        label.star = -1;
        label.el.style.opacity = 0;
      }
    }
    for (const [i, item] of wanted) {
      let label = labels.find((l) => l.star === i);
      if (!label) {
        label = labels.find((l) => l.star < 0);
        if (!label) continue;
        label.star = i;
        label.id.textContent = stars[i].id;
        label.name.textContent = stars[i].title;
      }
      const o = Math.min(1, item.e * 3) * (1 - ramp(item.e, 0.86, 1));
      label.el.style.opacity = o.toFixed(3);
      label.el.classList.toggle('left', item.side < 0);
      const gap = 14 + item.e * 26;
      label.el.style.transform = `translate3d(${(item.at[0] + item.side * gap).toFixed(1)}px, ${item.at[1].toFixed(1)}px, 0)`;
    }
  }

  // ---- The torrent: titles thrown past the camera faster than they can be read ---------
  const torrentBox = $('torrent');
  const flyers = Array.from({ length: FLYERS }, (_, k) => {
    const el = document.createElement('span');
    el.className = 'tk-fly' + (k % 3 === 0 ? ' solid' : '');
    torrentBox.append(el);
    return { el, life: 1, angle: 0, speed: 1, star: 0 };
  });
  let spawn = 0;
  let spawned = 0;

  function updateTorrent(dt, f) {
    const live = f.torrent > 0.01 && !reduced;
    torrentBox.style.visibility = live ? 'visible' : 'hidden';
    if (!live) return;
    spawn += dt * (3 + 15 * f.warp);
    for (const fly of flyers) {
      if (fly.life >= 1) {
        if (spawn < 1) continue;
        spawn -= 1;
        spawned += 1;
        fly.life = 0;
        fly.angle = spawned * 2.39996 + Math.sin(spawned) * 0.4;
        fly.speed = 0.55 + ((spawned * 7) % 5) * 0.12;
        fly.star = clamp(lit + ((spawned * 13) % 40) - 10, 0, n - 1);
        fly.el.textContent = stars[fly.star].title;
        fly.el.style.fontVariationSettings = `"wdth" ${50 + ((spawned * 37) % 100)}`;
      }
      fly.life = Math.min(1, fly.life + dt * fly.speed * (0.5 + 1.6 * f.warp));
      const k = fly.life * fly.life;
      const reach = Math.hypot(width, height) * 0.5;
      const x = width / 2 + Math.cos(fly.angle) * reach * (0.03 + k * 1.15);
      const y = height / 2 + Math.sin(fly.angle) * reach * (0.03 + k * 1.15) * 0.8;
      const scale = 0.08 + k * 2.6;
      const o = Math.sin(Math.PI * Math.min(1, fly.life * 1.1)) ** 0.7 * f.torrent;
      fly.el.style.opacity = (o * 0.5).toFixed(3);
      fly.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
    }
  }

  // ---- Pointing at a star ---------------------------------------------------------------
  const tip = $('tip');
  const pointer = { x: -1e4, y: -1e4, inside: false };
  let hovered = -1;

  function updateHover(f) {
    const mapOpen = !f.paper && f.marks > 0.6;
    const paperOpen = f.paper && f.inkStars > 0.6;
    let best = -1;
    if ((mapOpen || paperOpen) && pointer.inside) {
      let bestD = 22 * 22;
      for (let i = 0; i < n; i++) {
        let at;
        if (paperOpen) at = flatPx(stars[i].u, stars[i].v);
        else {
          const rho = 10 ** (f.L - stars[i].ly);
          const ndc = project(stars[i].u, stars[i].v, rho, cam, f.pitch);
          if (!ndc) continue;
          at = toPx(ndc);
        }
        const d = (at[0] - pointer.x) ** 2 + (at[1] - pointer.y) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
          tip.style.transform = `translate3d(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px, 0)`;
        }
      }
    }
    if (best !== hovered) {
      hovered = best;
      root.classList.toggle('has-star', best >= 0);
      if (best >= 0) {
        const s = stars[best];
        tip.querySelector('b').textContent = s.id;
        tip.querySelector('strong').textContent = s.title;
        const state = s.complete
          ? 'Complete'
          : s.met + s.moving === 0
            ? 'Not yet assessed'
            : `${s.met} of ${s.total} milestones met` + (s.moving ? `, ${s.moving} in progress` : '');
        tip.querySelector('em').textContent = `${fieldName(s.field)} · ${state}`;
        tip.classList.toggle('left', pointer.x > width * 0.62);
      }
    }
    return mapOpen || paperOpen ? 1 : 0;
  }

  // ---- Scroll, autopilot, sound ---------------------------------------------------------
  let auto = false;
  let autoY = 0;
  let p = clamp(window.scrollY / Math.max(1, document.documentElement.scrollHeight - window.innerHeight));
  let travel = 0;
  let speed = 0;
  let shownAct = -1;
  let wasPaper = false;
  let last = performance.now();
  let raf = 0;
  let time = 0;

  const scrollTo = (y) => window.scrollTo({ top: y, behavior: 'instant' });
  const setAuto = (value) => {
    auto = value && !reduced;
    autoY = window.scrollY;
    root.dataset.auto = auto ? 'on' : 'off';
  };
  const setSound = (value) => {
    sound.setOn(value);
    root.dataset.sound = sound.on ? 'on' : 'off';
  };
  const goTo = (target) => {
    setAuto(false);
    scrollTo(target * scrollMax);
  };

  let dead = false;
  function frame(now) {
    if (dead) return;
    raf = requestAnimationFrame(frame);
    step(now);
  }
  function step(now) {
    // Frames slower than 26 ms, forty in a row: draw fewer pixels. (A hidden tab's frames are
    // far slower than that and are not counted.)
    const took = now - last;
    slow = took > 26 && took < 120 ? slow + 1 : 0;
    if (slow > 40 && quality > 0.5) {
      slow = 0;
      quality = Math.max(0.5, quality - 0.2);
      layout();
    }
    const dt = Math.min(0.05, took / 1000);
    last = now;
    time += dt;

    let target = clamp(window.scrollY / scrollMax);
    if (auto) {
      const act = ACTS[actAt(clamp(autoY / scrollMax))];
      autoY += ((act.to - act.from) / act.secs) * scrollMax * dt;
      if (autoY >= AUTO_END * scrollMax) {
        autoY = AUTO_END * scrollMax;
        setAuto(false);
      }
      scrollTo(autoY);
      target = clamp(autoY / scrollMax);
    }
    const before = p;
    p += (target - p) * (1 - Math.exp(-dt * (auto ? 9 : 5)));
    if (Math.abs(target - p) < 2e-5) p = target;
    speed += ((Math.abs(p - before) / Math.max(dt, 1e-3)) - speed) * (1 - Math.exp(-dt * 6));

    const f = flightAt(p);
    let next = 0;
    while (next < n && stars[next].p <= p) next++;
    setLit(next);
    // The sky glows with what has been lit, until the horizon takes the light back.
    const heat = (lit / n) * (1 - ramp(p, 0.8, 0.826));
    const hurry = Math.min(1, speed * 5);
    travel += dt * (0.02 + f.warp * 1.5 + hurry * 0.8 * ramp(p, 0.3, 0.5));

    const act = actAt(p);
    if (act !== shownAct) {
      shownAct = act;
      root.dataset.act = ACTS[act].id;
      write('act-no', String(act + 1).padStart(2, '0'));
      write('act-name', ACTS[act].name);
      for (const el of root.querySelectorAll('[data-act-tick]')) {
        el.classList.toggle('on', Number(el.dataset.actTick) === act);
      }
    }
    root.classList.toggle('is-paper', p > 0.885);
    root.classList.toggle('is-dark', f.dark);
    root.classList.toggle('is-flying', p > 0.075 && p < 0.845);
    if (f.paper && !wasPaper && now - started > 1500) sound.bell();
    wasPaper = f.paper;

    updateBeats(p);
    updateHud(p, f);
    updateMarks(f);
    updateLabels(f);
    updateTorrent(dt, f);
    const loupe = updateHover(f);
    sound.update(dt, { drive: f.drive, thrust: f.thrust, warp: f.warp, mute: p > 0.842 });

    const shake = reduced ? 0 : f.shake;
    const sx = (Math.sin(time * 61) + Math.sin(time * 97.3)) * 0.5 * shake;
    const sy = (Math.sin(time * 73.7) + Math.sin(time * 113.1)) * 0.5 * shake;
    root.style.setProperty('--shake-x', `${(sx * 180).toFixed(2)}px`);
    root.style.setProperty('--shake-y', `${(sy * 180).toFixed(2)}px`);
    if (engine) {
      engine.render({
        time,
        L: f.L,
        pitch: f.pitch,
        cam,
        flat,
        dpr,
        shake: [sx, sy],
        travel,
        thrust: f.thrust,
        warp: f.warp,
        heat,
        core: f.core,
        horizon: f.horizon,
        grid: f.grid,
        limb: f.limb,
        paper: f.paper,
        flood: f.flood,
        inkStars: f.inkStars,
        skyStars: f.skyStars,
        lineAlpha: f.figures,
        dust: reduced ? 0 : Math.min(0.6, f.warp * 0.6 + hurry * 0.15 * ramp(p, 0.32, 0.5)) * f.skyStars,
        streak: 0.1 + f.warp * 4 + hurry * 0.8,
        bloom: 0.75 + f.warp * 0.35 + f.thrust * 0.2,
        aberration: reduced ? 0 : 0.0012 + f.warp * 0.004 + f.liftoff * 0.003 + ramp(p, 0.8, 0.842) * 0.004,
        grain: 0.035,
        haze: reduced ? 0 : f.liftoff,
        loupe,
        pointer: [(pointer.x / width) * 2 - 1, 1 - (pointer.y / height) * 2],
      });
    }
  }

  // ---- Input ----------------------------------------------------------------------------
  const started = performance.now();
  const ignite = $('ignite');
  let hold = 0;
  let holding = false;
  let holdRaf = 0;
  const holdRing = $('ignite-ring');
  let holdAt = 0;
  const holdStep = (now) => {
    // 0.8 seconds to fill, by the clock, whatever the screen's refresh rate.
    const dt = Math.min(0.1, (now - (holdAt || now)) / 1000);
    holdAt = now;
    hold = clamp(hold + (holding ? dt / 0.8 : -dt / 0.3));
    if (holdRing) holdRing.style.strokeDashoffset = String(1 - hold);
    if (hold >= 1) {
      holding = false;
      hold = 0;
      holdAt = 0;
      if (holdRing) holdRing.style.strokeDashoffset = '1';
      launch();
      return;
    }
    if (holding || hold > 0) holdRaf = requestAnimationFrame(holdStep);
    else holdAt = 0;
  };
  const launch = () => {
    if (reduced) scrollTo(ACTS[1].from * scrollMax + 2);
    else setAuto(true);
  };
  const press = (event) => {
    if (event.type === 'keydown' && event.key !== ' ' && event.key !== 'Enter') return;
    if (event.type === 'keydown') {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
    }
    holding = true;
    holdAt = 0;
    cancelAnimationFrame(holdRaf);
    holdRaf = requestAnimationFrame(holdStep);
  };
  const release = () => {
    // Let go too soon: the hint says to keep holding.
    if (holding && hold < 1) {
      root.classList.add('nudge');
      setTimeout(() => root.classList.remove('nudge'), 900);
    }
    holding = false;
  };
  const listeners = [];
  const on = (target, type, fn, options) => {
    target.addEventListener(type, fn, options);
    listeners.push(() => target.removeEventListener(type, fn, options));
  };
  if (ignite) {
    on(ignite, 'pointerdown', press);
    on(ignite, 'keydown', press);
    on(ignite, 'keyup', release);
    on(window, 'pointerup', release);
    on(ignite, 'pointerleave', release);
  }
  // Any scroll of the reader's own takes the controls back.
  const takeOver = () => auto && setAuto(false);
  on(window, 'wheel', takeOver, { passive: true });
  on(window, 'touchmove', takeOver, { passive: true });
  on(window, 'keydown', (event) => {
    if (event.target.closest?.('input, textarea')) return;
    if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', 'Escape'].includes(event.key)) takeOver();
    if (event.key === 's' || event.key === 'S') setSound(!sound.on);
    if (event.key === ' ' && !event.target.closest?.('button, a')) {
      event.preventDefault();
      setAuto(!auto);
    }
  });
  on(window, 'pointermove', (event) => {
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.inside = event.pointerType !== 'touch';
  });
  on(document, 'pointerleave', () => {
    pointer.inside = false;
  });
  on(window, 'click', (event) => {
    if (hovered < 0 || event.target.closest('a, button')) return;
    onOpen(stars[hovered].id);
  });
  on(window, 'resize', layout);

  layout();
  setAuto(false);
  root.dataset.sound = 'off';
  root.classList.add('ready');
  raf = requestAnimationFrame(frame);

  return {
    toggleSound: () => setSound(!sound.on),
    toggleAuto: () => setAuto(!auto),
    goTo,
    // Milliseconds the GPU takes to draw one frame at the current point (for checking speed).
    cost(frames = 30) {
      if (!engine) return null;
      const gl = engine.gl;
      const pixel = new Uint8Array(4);
      const begin = performance.now();
      for (let i = 0; i < frames; i++) step(performance.now());
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      return { ms: (performance.now() - begin) / frames, size: [engine.width, engine.height], dpr };
    },
    // Go straight to a point of the flight, without the glide (for checking a single frame).
    jump(target) {
      goTo(target);
      p = clamp(target);
    },
    dispose() {
      dead = true;
      cancelAnimationFrame(raf);
      cancelAnimationFrame(holdRaf);
      listeners.forEach((off) => off());
      sound.dispose();
      if (engine) engine.dispose();
      marksBox.replaceChildren();
      labelsBox.replaceChildren();
      torrentBox.replaceChildren();
    },
  };
}
