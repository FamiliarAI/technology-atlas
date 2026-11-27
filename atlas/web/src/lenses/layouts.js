// The lenses: eight ways to arrange the same cells. Each is a pure function of the model and
// the drawing area, and returns where every cell goes (x, y, top-left, in CSS pixels), the
// cell size, and the words and rules that make the arrangement readable.
//
// A layout never drops a cell: a cell it has no place for gets NaN and is hidden where it is.

import { KINDS, PROOF, SET_BY } from './model.js';

const TAU = Math.PI * 2;
const number = (n) => n.toLocaleString('en-GB');
const percent = (part, whole) => (whole ? Math.round((100 * part) / whole) : 0);

export const LENSES = [
  {
    id: 'chart',
    name: 'The chart',
    question: 'Where does each breakthrough sit?',
    reads: 'One ring per breakthrough, on the atlas’s own chart; one cell per milestone.',
    cell: 'milestone',
  },
  {
    id: 'territory',
    name: 'Territory',
    question: 'How much of each field is done?',
    reads: 'One block per field, each six or so cells deep, so a block’s area is its number of milestones. A column of cells runs through one breakthrough after another.',
    cell: 'milestone',
  },
  {
    id: 'distance',
    name: 'Distance',
    question: 'How far is each breakthrough from done?',
    reads: 'One tower per breakthrough, its first milestone at the foot, grouped by milestones not yet met. A rule under a tower: its completion test is met.',
    cell: 'milestone',
  },
  {
    id: 'authority',
    name: 'Whose bar',
    question: 'Who set each bar?',
    reads: 'Milestones by the kind of body whose test they quote, met at the foot of each column.',
    cell: 'milestone',
  },
  {
    id: 'proof',
    name: 'Proof',
    question: 'How solid is each milestone’s state?',
    reads: 'Confirmed: a result that is peer-reviewed, replicated or on an official record. A claim: a preprint, a company or a single group.',
    cell: 'milestone',
  },
  {
    id: 'cleared',
    name: 'First met',
    question: 'When was each met milestone first met?',
    reads: 'Met milestones by the publication year of the earliest source that meets them. The rest wait on the right.',
    cell: 'milestone',
  },
  {
    id: 'sources',
    name: 'Sources',
    question: 'What is the evidence made of?',
    reads: 'Every milestone opens into its findings: one cell per finding, by the kind of source it cites. The percentage is the share that meet the bar.',
    cell: 'finding',
  },
  {
    id: 'years',
    name: 'Years',
    question: 'When was the evidence published?',
    reads: 'One cell per finding, by the publication year of the source it cites.',
    cell: 'finding',
  },
];

// Columns of cells standing on one baseline, each column a group. The cell size is the largest
// at which the tallest column still fits.
function columns(groups, count, W, H, { gap = W < 640 ? 5 : 12, labelH = 52, top = 10 } = {}) {
  const x = new Float32Array(count).fill(NaN);
  const y = new Float32Array(count).fill(NaN);
  const weight = (g) => g.weight || 1;
  const total = groups.reduce((sum, g) => sum + weight(g), 0);
  const spaces = groups.reduce((sum, g) => sum + (g.space || 0), 0);
  const unit = (W - gap * (groups.length - 1) - spaces) / total;
  const availH = H - labelH - top;
  const colsAt = (g, c) => Math.max(1, Math.floor((unit * weight(g)) / c));
  let c = 16;
  for (; c > 1; c -= 0.25) {
    if (groups.every((g) => Math.ceil(g.items.length / colsAt(g, c)) * c <= availH)) break;
  }
  const base = top + availH;
  const labels = [];
  let gx = 0;
  for (const g of groups) {
    gx += g.space || 0;
    const w = unit * weight(g);
    const cols = colsAt(g, c);
    const x0 = gx + (w - cols * c) / 2;
    g.items.forEach((i, j) => {
      x[i] = x0 + (j % cols) * c;
      y[i] = base - (Math.floor(j / cols) + 1) * c;
    });
    if (g.label) labels.push({ x: gx + w / 2, y: base + 9, w: w + gap - 2, text: g.label, sub: g.sub, kind: g.kind || 'group' });
    gx += w + gap;
  }
  return { x, y, size: c, labels, rules: [[0, base + 0.5, W, base + 0.5]] };
}

function chart(model, W, H) {
  const { m, breakthroughs, world } = model;
  const scale = Math.min(W, (H - 8) / model.ratio);
  const ox = (W - scale) / 2;
  const oy = (H - scale * model.ratio) / 2;
  if (!model.spacing) {
    let least = Infinity;
    for (let i = 0; i < breakthroughs.length; i++) {
      for (let j = i + 1; j < breakthroughs.length; j++) {
        const d = Math.hypot(breakthroughs[i].u - breakthroughs[j].u, breakthroughs[i].v - breakthroughs[j].v);
        if (d < least) least = d;
      }
    }
    model.spacing = least;
  }
  // A ring of n cells is about 2.7 cells across for the usual n: it must not reach its neighbour.
  const c = Math.max(1.1, Math.min(7, model.spacing * scale * 0.3));
  const x = new Float32Array(m.count);
  const y = new Float32Array(m.count);
  for (const b of breakthroughs) {
    const cx = ox + b.u * scale;
    const cy = oy + b.v * scale;
    const r = b.n === 1 ? 0 : Math.max(c * 0.72, (b.n * c * 1.06) / TAU);
    for (let k = 0; k < b.n; k++) {
      const a = (k / b.n) * TAU - Math.PI / 2;
      x[b.start + k] = cx + Math.cos(a) * r - c / 2;
      y[b.start + k] = cy + Math.sin(a) * r - c / 2;
    }
  }
  const labels = [];
  const px = (wx, wy) => [ox + (wx / world.w) * scale, oy + (wy / world.w) * scale];
  if (scale > 520) {
    for (const r of model.regionBoxes) {
      const [lx, ly] = px(r.x + r.w / 2, r.y + 4);
      labels.push({ x: lx, y: ly, text: r.name, kind: 'region' });
    }
  }
  if (scale > 700) {
    for (const figure of Object.values(model.figures)) {
      const [lx, ly] = px(figure.label.x, figure.label.y + 1);
      labels.push({ x: lx, y: ly, text: figure.id, kind: 'code' });
    }
  }
  return { x, y, size: c, labels, rules: [] };
}

// Every field is a block of cells a fixed number of rows deep, so a block's area is exactly its
// number of milestones. Blocks flow like words; a region's fields stay together.
function territory(model, W, H) {
  const { m, breakthroughs } = model;
  const blocks = [];
  for (const b of breakthroughs) {
    const last = blocks[blocks.length - 1];
    if (last && last.id === b.field) last.n += b.n;
    else blocks.push({ id: b.field, name: model.field[b.field].name, region: b.region, start: b.start, n: b.n });
  }
  const small = W < 640;
  const head = small ? 11 : 13;
  const regionHead = small ? 14 : 17;
  let plan = null;
  for (let c = 14; c > 1 && !plan; c -= 0.25) {
    for (const rows of [6, 7, 8, 5, 9, 10, 4, 12]) {
      const gapX = Math.max(small ? 5 : 9, c * 1.3);
      const regionGap = Math.max(small ? 12 : 22, c * 3);
      const lineH = regionHead + head + rows * c + (small ? 8 : 12);
      let x = 0;
      let y = 0;
      let region = null;
      const places = [];
      for (const block of blocks) {
        const w = Math.ceil(block.n / rows) * c;
        const opens = block.region !== region;
        if (opens && x > 0) x += regionGap - gapX;
        if (x + w > W && x > 0) {
          x = 0;
          y += lineH;
        }
        region = block.region;
        places.push({ block, x, y, w, opens });
        // A block is never narrower than its own three-letter name.
        x += Math.max(w, 20) + gapX;
      }
      if (y + lineH <= H || c <= 1.5) {
        plan = { c, rows, places };
        break;
      }
    }
  }
  const { c, rows, places } = plan;
  const x = new Float32Array(m.count);
  const y = new Float32Array(m.count);
  const labels = [];
  for (const { block, x: bx, y: by, w, opens } of places) {
    for (let j = 0; j < block.n; j++) {
      x[block.start + j] = bx + Math.floor(j / rows) * c;
      y[block.start + j] = by + regionHead + head + (j % rows) * c;
    }
    const wide = w > block.name.length * 5.9 + 4;
    labels.push({ x: bx, y: by + regionHead - 1, text: wide ? block.name : block.id, kind: 'field', field: block.id });
    if (opens) labels.push({ x: bx, y: by, text: block.region, kind: 'region left' });
  }
  return { x, y, size: c, labels, rules: [] };
}

const LEFT = ['All met', '1 to go', '2 to go', '3 to go', '4 to go', '5 to go', '6 or more to go'];

function distance(model, W, H) {
  const { m, breakthroughs } = model;
  const key = (b) => Math.min(b.left, 6);
  const order = breakthroughs.map((b, i) => i).sort((a, b) => key(breakthroughs[a]) - key(breakthroughs[b]) || a - b);
  const sizes = LEFT.map((_, k) => breakthroughs.filter((b) => key(b) === k).length);
  const head = 30;
  const groupGap = W < 640 ? 16 : 30;
  let plan = null;
  for (let c = 11; c > 1; c -= 0.25) {
    const step = c + Math.max(1, c * 0.34);
    const shelves = [{ tallest: 0 }];
    const places = [];
    let cursor = 0;
    let group = -1;
    for (const bi of order) {
      const b = breakthroughs[bi];
      const k = key(b);
      const opens = k !== group;
      if (opens && cursor > 0) cursor += groupGap;
      // A group's name needs room beside it; a new group never starts at a shelf's very end.
      if (cursor + c > W || (opens && cursor + 90 > W && cursor > 0)) {
        cursor = 0;
        shelves.push({ tallest: 0 });
      }
      group = k;
      const shelf = shelves.length - 1;
      shelves[shelf].tallest = Math.max(shelves[shelf].tallest, b.n);
      places.push({ bi, shelf, x: cursor, opens, k });
      cursor += step;
    }
    let total = 0;
    for (const shelf of shelves) {
      shelf.top = total;
      shelf.base = total + head + shelf.tallest * c;
      total = shelf.base + 14;
    }
    if (total <= H || c <= 1.25) {
      plan = { c, shelves, places };
      break;
    }
  }
  const { c, shelves, places } = plan;
  const x = new Float32Array(m.count);
  const y = new Float32Array(m.count);
  const labels = [];
  const rules = [];
  for (const place of places) {
    const b = breakthroughs[place.bi];
    const shelf = shelves[place.shelf];
    for (let k = 0; k < b.n; k++) {
      x[b.start + k] = place.x;
      y[b.start + k] = shelf.base - (k + 1) * c;
    }
    if (b.complete) rules.push([place.x, shelf.base + 3.5, place.x + c - 1, shelf.base + 3.5, 'strong']);
    if (place.opens) {
      labels.push({ x: place.x, y: shelf.top, text: LEFT[place.k], sub: number(sizes[place.k]), kind: 'group left' });
    }
  }
  return { x, y, size: c, labels, rules };
}

function byGroup(count, keyOf, order) {
  const groups = new Map(order.map((key) => [key, []]));
  for (let i = 0; i < count; i++) {
    const key = keyOf(i);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  }
  return groups;
}

function authority(model, W, H) {
  const { m } = model;
  const groups = byGroup(m.count, (i) => m.by[i], model.setBy.map((_, k) => k));
  const list = [...groups.entries()]
    .filter(([, items]) => items.length)
    .map(([k, items]) => {
      // Met at the foot, then in progress, then not yet assessed.
      items.sort((a, b) => m.status[b] - m.status[a] || a - b);
      const met = items.filter((i) => m.status[i] === 2).length;
      return {
        label: k < 0 ? 'Not stated' : SET_BY[model.setBy[k]],
        sub: `${number(items.length)} · ${percent(met, items.length)}% met`,
        items,
      };
    });
  return columns(list, m.count, W, H);
}

function proof(model, W, H) {
  const { m } = model;
  const groups = byGroup(m.count, (i) => m.proof[i], [4, 3, 2, 1, 0]);
  const list = [...groups.entries()].map(([k, items]) => ({
    label: PROOF[k],
    sub: number(items.length),
    items,
    space: k === 2 || k === 0 ? (W < 640 ? 8 : 26) : 0,
  }));
  return columns(list, m.count, W, H);
}

// Year bins from `from` to the latest year, with one bin for everything earlier and one for
// sources with no year.
function yearGroups(years, from, W) {
  const latest = years.reduce((top, [, year]) => Math.max(top, year), from);
  const bins = new Map();
  bins.set(-1, []);
  for (let year = from; year <= latest; year++) bins.set(year, []);
  bins.set(0, []);
  for (const [i, year] of years) bins.get(year === 0 ? 0 : year < from ? -1 : year).push(i);
  const span = latest - from + 1;
  const every = W / (span + 6) > 30 ? 1 : W / (span + 6) > 15 ? 2 : 5;
  return [...bins.entries()].map(([year, items]) => ({
    year,
    label: year === -1 ? `Before ${from}` : year === 0 ? 'No year' : (latest - year) % every === 0 ? String(year) : '',
    kind: 'axis',
    weight: year > 0 ? 1 : 1.6,
    space: year === 0 ? 6 : 0,
    items,
  }));
}

function cleared(model, W, H) {
  const { m } = model;
  const met = [];
  const moving = [];
  const none = [];
  for (let i = 0; i < m.count; i++) {
    if (m.status[i] === 2) met.push([i, m.first[i]]);
    else (m.status[i] === 1 ? moving : none).push(i);
  }
  const from = W < 700 ? 2012 : 2000;
  const groups = yearGroups(met, from, W * 0.72);
  const pile = W < 700 ? 3.5 : 5.5;
  groups.push(
    { label: 'In progress', sub: number(moving.length), items: moving, weight: pile * 1.25, space: W < 700 ? 10 : 30 },
    { label: 'Not yet assessed', sub: number(none.length), items: none, weight: pile },
  );
  return columns(groups, m.count, W, H, { gap: W < 700 ? 2 : 4 });
}

function sources(model, W, H) {
  const { f } = model;
  const groups = byGroup(f.count, (i) => f.kind[i], model.kinds.map((_, k) => k));
  const list = [...groups.entries()]
    .filter(([, items]) => items.length)
    .sort((a, b) => b[1].length - a[1].length)
    .map(([k, items]) => {
      items.sort((a, b) => f.verdict[b] - f.verdict[a] || a - b);
      const met = items.filter((i) => f.verdict[i] === 2).length;
      // The few kinds that hold most findings get most of the width.
      const weight = Math.max(1.3, Math.sqrt(items.length / 60));
      return {
        label: k < 0 ? 'Not stated' : KINDS[model.kinds[k]],
        sub: `${number(items.length)} · ${percent(met, items.length)}%${weight > 2.5 ? ' meet the bar' : ''}`,
        items,
        weight,
      };
    });
  return columns(list, f.count, W, H, { labelH: 64 });
}

function years(model, W, H) {
  const { f } = model;
  const all = [];
  for (let i = 0; i < f.count; i++) all.push([i, f.year[i]]);
  // Met findings at the foot of each year.
  all.sort((a, b) => f.verdict[b[0]] - f.verdict[a[0]] || a[0] - b[0]);
  return columns(yearGroups(all, W < 700 ? 2012 : 2000, W), f.count, W, H, { gap: W < 700 ? 2 : 4 });
}

const LAYOUT = { chart, territory, distance, authority, proof, cleared, sources, years };

export function layoutOf(id, model, W, H) {
  const lens = LENSES.find((l) => l.id === id);
  return { ...LAYOUT[id](model, W, H), population: lens.cell === 'finding' ? 'f' : 'm' };
}
