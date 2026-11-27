// Draws the cells and moves them between lenses. Two populations share the canvas: one cell
// per milestone, and one per finding. A finding rests on its milestone, unseen, until a lens
// asks for findings; then each milestone opens into its findings, and closes again after.
//
// Nothing is drawn unless something changed: the loop runs only during a move.

const MOVE = 1150; // milliseconds for a change of lens
const STAGGER = 0.32; // share of the move by which the last breakthrough trails the first
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const clamp = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

function population(count) {
  return {
    count,
    x: new Float32Array(count),
    y: new Float32Array(count),
    fromX: new Float32Array(count),
    fromY: new Float32Array(count),
    toX: new Float32Array(count),
    toY: new Float32Array(count),
    delay: new Float32Array(count),
    size: 4,
    fromSize: 4,
    toSize: 4,
    alpha: 0,
    fromAlpha: 0,
    toAlpha: 0,
  };
}

export function createField(canvas, model, { onHover, onOpen }) {
  const ctx = canvas.getContext('2d');
  const { m, f, breakthroughs } = model;
  const M = population(m.count);
  const F = population(f.count);
  const B = breakthroughs.length;
  for (let i = 0; i < m.count; i++) M.delay[i] = (m.of[i] / B) * STAGGER;
  for (let i = 0; i < f.count; i++) F.delay[i] = (m.of[f.of[i]] / B) * STAGGER;
  // Which breakthrough each finding belongs to, and each milestone's findings.
  const findingOf = new Uint16Array(f.count);
  for (let i = 0; i < f.count; i++) findingOf[i] = m.of[f.of[i]];

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let width = 1;
  let height = 1;
  let dpr = 1;
  let layout = null;
  let started = 0;
  let moving = false;
  let raf = 0;
  let focus = null; // a field ID, or null
  let hover = null; // { population, index }
  let colours = {};
  let grid = null;
  let first = true;

  function readColours() {
    const style = getComputedStyle(canvas);
    const read = (name, fallback) => style.getPropertyValue(name).trim() || fallback;
    colours = {
      met: read('--met', '#1d2027'),
      moving: read('--amber', '#a8650a'),
      none: read('--hair-strong', '#cfccc4'),
      accent: read('--accent', '#2f5ea8'),
      rule: read('--hair-strong', '#cfccc4'),
      ink: read('--text', '#1d2027'),
      ground: read('--paper', '') || read('--void', '#fbfaf7'),
    };
  }

  function resize(w, h) {
    width = w;
    height = h;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    readColours();
  }

  // Take a layout as the new destination. Cells start from wherever they are now.
  function show(next) {
    const instant = first || reduced;
    first = false;
    const findings = next.population === 'f';
    const wasFindings = layout?.population === 'f';
    for (const p of [M, F]) {
      p.fromX.set(p.x);
      p.fromY.set(p.y);
      p.fromSize = p.size;
      p.fromAlpha = p.alpha;
    }
    const mend = () => {
      // A cell the last lens had no place for starts from where it is going.
      for (const p of [M, F]) {
        for (let i = 0; i < p.count; i++) {
          if (p.fromX[i] !== p.fromX[i]) {
            p.fromX[i] = p.toX[i];
            p.fromY[i] = p.toY[i];
          }
        }
      }
    };
    if (findings) {
      F.toX.set(next.x);
      F.toY.set(next.y);
      F.toSize = next.size;
      F.toAlpha = 1;
      // Milestones stay where they are and fade: their findings leave from under them.
      M.toX.set(M.x);
      M.toY.set(M.y);
      M.toSize = M.size;
      M.toAlpha = 0;
    } else {
      M.toX.set(next.x);
      M.toY.set(next.y);
      M.toSize = next.size;
      M.toAlpha = 1;
      if (wasFindings) {
        // Unseen, so they may wait at their places for the findings to come home.
        M.fromX.set(next.x);
        M.fromY.set(next.y);
        M.fromSize = next.size;
      }
      for (let i = 0; i < f.count; i++) {
        F.toX[i] = next.x[f.of[i]];
        F.toY[i] = next.y[f.of[i]];
      }
      F.toSize = next.size;
      F.toAlpha = 0;
      if (!wasFindings) {
        // Not on show before or after: no need to fly, just be there.
        F.fromX.set(F.toX);
        F.fromY.set(F.toY);
        F.fromSize = next.size;
      }
    }
    mend();
    layout = next;
    grid = null;
    hover = null;
    onHover(null);
    if (instant) {
      settle();
      draw(1);
      return;
    }
    started = performance.now();
    if (!moving) {
      moving = true;
      raf = requestAnimationFrame(tick);
    }
  }

  function settle() {
    for (const p of [M, F]) {
      p.x.set(p.toX);
      p.y.set(p.toY);
      p.size = p.toSize;
      p.alpha = p.toAlpha;
    }
    moving = false;
  }

  function tick(now) {
    const T = clamp((now - started) / MOVE);
    const span = 1 - STAGGER;
    for (const p of [M, F]) {
      for (let i = 0; i < p.count; i++) {
        const t = ease(clamp((T - p.delay[i]) / span));
        p.x[i] = p.fromX[i] + (p.toX[i] - p.fromX[i]) * t;
        p.y[i] = p.fromY[i] + (p.toY[i] - p.fromY[i]) * t;
      }
      p.size = p.fromSize + (p.toSize - p.fromSize) * ease(T);
    }
    // The population leaving goes quickly; the one arriving shows at once and is whole by the end.
    const toFindings = layout.population === 'f';
    if (toFindings) {
      M.alpha = M.fromAlpha * (1 - clamp(T / 0.22));
      F.alpha = Math.max(F.fromAlpha, clamp(T / 0.12));
    } else {
      F.alpha = F.fromAlpha * (1 - clamp((T - 0.62) / 0.3));
      M.alpha = Math.max(M.fromAlpha, clamp((T - 0.66) / 0.3));
    }
    draw(T);
    if (T < 1) {
      raf = requestAnimationFrame(tick);
    } else {
      settle();
      draw(1);
    }
  }

  const gapOf = (size) => (size >= 6 ? 1.5 : size >= 3.5 ? 1 : size >= 2 ? 0.5 : 0.2);

  // One population: a path per colour, for the cells in focus and then (faint) the rest.
  function drawPopulation(p, statusOf, ownerOf, crisp) {
    if (p.alpha < 0.01) return;
    const d = Math.max(0.6, p.size - gapOf(p.size));
    const fills = [colours.none, colours.moving, colours.met];
    for (const lit of focus ? [false, true] : [true]) {
      ctx.globalAlpha = p.alpha * (lit ? 1 : 0.13);
      for (let status = 0; status < 3; status++) {
        ctx.beginPath();
        for (let i = 0; i < p.count; i++) {
          if (statusOf(i) !== status) continue;
          const x = p.x[i];
          if (x !== x) continue; // NaN: this lens has no place for it
          if (focus && (breakthroughs[ownerOf(i)].field === focus) !== lit) continue;
          if (crisp) ctx.rect(Math.round(x * dpr) / dpr, Math.round(p.y[i] * dpr) / dpr, d, d);
          else ctx.rect(x, p.y[i], d, d);
        }
        ctx.fillStyle = fills[status];
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  function draw(T) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (!layout) return;
    // Rules belong to the destination: they arrive with it.
    ctx.globalAlpha = clamp((T - 0.7) / 0.3);
    for (const [x1, y1, x2, y2, weight] of layout.rules) {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.strokeStyle = weight === 'strong' ? colours.ink : colours.rule;
      ctx.lineWidth = weight === 'strong' ? 1.5 : 1;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const crisp = T >= 1;
    drawPopulation(M, (i) => m.status[i], (i) => m.of[i], crisp);
    drawPopulation(F, (i) => f.verdict[i], (i) => findingOf[i], crisp);
    if (hover && crisp) drawHover();
  }

  // The breakthrough under the pointer: all its cells ringed, the one pointed at more so.
  function drawHover() {
    const p = hover.population === 'f' ? F : M;
    const owner = hover.population === 'f' ? findingOf[hover.index] : m.of[hover.index];
    const d = Math.max(0.6, p.size - gapOf(p.size));
    const grow = d < 5 ? (5 - d) / 2 : 0; // small cells are drawn larger, to be seen
    const cells = [];
    if (hover.population === 'f') {
      for (let i = 0; i < f.count; i++) if (findingOf[i] === owner && p.x[i] === p.x[i]) cells.push(i);
    } else {
      const b = breakthroughs[owner];
      for (let i = b.start; i < b.start + b.n; i++) cells.push(i);
    }
    const fills = [colours.none, colours.moving, colours.met];
    for (const pass of ['ground', 'cell']) {
      for (const i of cells) {
        const x = p.x[i] - grow;
        const y = p.y[i] - grow;
        const s = d + grow * 2;
        if (pass === 'ground') {
          ctx.fillStyle = colours.ground;
          ctx.fillRect(x - 2, y - 2, s + 4, s + 4);
          ctx.strokeStyle = colours.accent;
          ctx.lineWidth = i === hover.index ? 2.5 : 1;
          ctx.strokeRect(x - 1.5, y - 1.5, s + 3, s + 3);
        } else {
          ctx.fillStyle = fills[hover.population === 'f' ? f.verdict[i] : m.status[i]];
          ctx.fillRect(x, y, s, s);
        }
      }
    }
  }

  // Cells bucketed by place, built once a move has settled, so pointing is cheap.
  function buildGrid() {
    const p = layout.population === 'f' ? F : M;
    const cell = Math.max(12, p.size * 3);
    const cols = Math.ceil(width / cell) + 1;
    const buckets = new Map();
    for (let i = 0; i < p.count; i++) {
      const x = p.x[i];
      if (x !== x) continue;
      const key = Math.floor(p.y[i] / cell) * cols + Math.floor(x / cell);
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(i);
    }
    grid = { cell, cols, buckets, p };
  }

  function pick(px, py) {
    if (moving || !layout) return null;
    if (!grid) buildGrid();
    const { cell, cols, buckets, p } = grid;
    const half = p.size / 2;
    const reach = Math.max(7, p.size * 0.9);
    let best = -1;
    let bestD = reach * reach;
    const gx = Math.floor(px / cell);
    const gy = Math.floor(py / cell);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const i of buckets.get((gy + dy) * cols + gx + dx) || []) {
          if (focus && breakthroughs[layout.population === 'f' ? findingOf[i] : m.of[i]].field !== focus) continue;
          const d = (p.x[i] + half - px) ** 2 + (p.y[i] + half - py) ** 2;
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
      }
    }
    return best < 0 ? null : { population: layout.population, index: best, x: p.x[best] + half, y: p.y[best] + half };
  }

  function point(event) {
    const box = canvas.getBoundingClientRect();
    const found = pick(event.clientX - box.left, event.clientY - box.top);
    if (found?.index === hover?.index && found?.population === hover?.population) return;
    hover = found;
    onHover(found);
    if (!moving) draw(1);
  }
  const leave = () => {
    if (!hover) return;
    hover = null;
    onHover(null);
    if (!moving) draw(1);
  };
  let pointerType = 'mouse';
  const down = (event) => {
    pointerType = event.pointerType;
  };
  const click = (event) => {
    point(event);
    // A finger only points (the card has the link); a mouse click opens the page.
    if (hover && pointerType !== 'touch') {
      onOpen(breakthroughs[hover.population === 'f' ? findingOf[hover.index] : m.of[hover.index]].id);
    }
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', point);
  canvas.addEventListener('pointerleave', leave);
  canvas.addEventListener('click', click);

  return {
    resize,
    show,
    setFocus(field) {
      focus = field;
      if (!moving) draw(1);
    },
    restyle() {
      readColours();
      if (!moving) draw(1);
    },
    dispose() {
      cancelAnimationFrame(raf);
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', point);
      canvas.removeEventListener('pointerleave', leave);
      canvas.removeEventListener('click', click);
    },
  };
}
