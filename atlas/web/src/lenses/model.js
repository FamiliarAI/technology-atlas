// The Lenses page's model: every milestone and every finding as a row of numbers, read from
// data/lens.json (store.lens) and joined to the atlas (titles, fields, chart positions).
//
// Two populations of cells. A milestone belongs to a breakthrough; a finding belongs to a
// milestone. Every lens sorts one of the two into groups; nothing here decides how.

export const STATUS = ['Not yet assessed', 'In progress', 'Met'];

export const SET_BY = {
  regulator: 'Regulator',
  government_programme: 'Government programme',
  standards_body: 'Standards body',
  professional_society: 'Professional society',
  prize: 'Prize',
  protocol: 'Published protocol',
  community_convention: 'Community convention',
  atlas: 'The atlas itself',
};

export const KINDS = {
  journal: 'Journal article',
  preprint: 'Preprint',
  report: 'Report',
  registry: 'Registry entry',
  filing: 'Filing',
  book: 'Book',
  press_release: 'Press release',
  web: 'Web page',
};

// How well a milestone's state is supported. A result is confirmed by peer review, replication
// or an official record; otherwise it is a claim (the page marks it with a dagger).
export const PROOF = [
  'Not yet assessed',
  'In progress, on a claim alone',
  'In progress, confirmed',
  'Met, on a claim alone',
  'Met, independently confirmed',
];

export function buildModel(lens, atlas) {
  const fieldRank = Object.fromEntries(atlas.fields.map((f, i) => [f.id, i]));
  const regionRank = Object.fromEntries(atlas.regions.map((r, i) => [r, i]));
  // Breakthroughs in the atlas's own reading order: region, field, ID.
  const entries = lens.breakthroughs
    .filter((b) => atlas.items[b.id])
    .map((b) => ({ ...b, item: atlas.items[b.id], field: atlas.field[atlas.items[b.id].field] }))
    .sort(
      (a, b) =>
        regionRank[a.field.region] - regionRank[b.field.region] ||
        fieldRank[a.field.id] - fieldRank[b.field.id] ||
        a.id.localeCompare(b.id),
    );
  const M = entries.reduce((n, b) => n + b.milestones.length, 0);
  const F = entries.reduce((n, b) => n + b.findings.length, 0);
  const m = {
    count: M,
    of: new Uint16Array(M), // breakthrough
    at: new Uint8Array(M), // position within it
    status: new Uint8Array(M),
    by: new Int8Array(M),
    proof: new Uint8Array(M),
    first: new Uint16Array(M), // year of the earliest dated source that meets it, or 0
    findings: new Uint16Array(M),
    title: new Array(M),
  };
  const f = {
    count: F,
    of: new Uint16Array(F), // milestone
    verdict: new Uint8Array(F),
    kind: new Int8Array(F),
    year: new Uint16Array(F),
    confirmed: new Uint8Array(F),
    peer: new Uint8Array(F),
  };
  const world = atlas.sky.world;
  const breakthroughs = [];
  let mi = 0;
  let fi = 0;
  entries.forEach((b, bi) => {
    const start = mi;
    b.milestones.forEach(([title, status, by], k) => {
      m.of[mi] = bi;
      m.at[mi] = k;
      m.status[mi] = status;
      m.by[mi] = by;
      m.title[mi] = title;
      mi++;
    });
    for (const [k, verdict, kind, year, confirmed, peer] of b.findings) {
      const milestone = start + k;
      f.of[fi] = milestone;
      f.verdict[fi] = verdict;
      f.kind[fi] = kind;
      f.year[fi] = year;
      f.confirmed[fi] = confirmed;
      f.peer[fi] = peer;
      m.findings[milestone]++;
      // The strongest support for the state the milestone is in.
      const reach = verdict === 2 ? 3 : 1;
      if (verdict === m.status[milestone]) m.proof[milestone] = Math.max(m.proof[milestone], reach + confirmed);
      if (verdict === 2 && year && (!m.first[milestone] || year < m.first[milestone])) m.first[milestone] = year;
      fi++;
    }
    for (let i = start; i < mi; i++) {
      // A state with no finding behind it (an unpublished page) still has a class.
      if (m.status[i] && !m.proof[i]) m.proof[i] = m.status[i] === 2 ? 3 : 1;
    }
    const n = mi - start;
    let met = 0;
    for (let i = start; i < mi; i++) met += m.status[i] === 2;
    breakthroughs.push({
      id: b.id,
      title: b.item.title,
      field: b.field.id,
      region: b.field.region,
      sequence: b.sequence,
      complete: b.item.complete,
      start,
      n,
      met,
      left: n - met,
      // Chart position, 0 to 1 across the chart's width (and its own ratio down).
      u: b.item.x / world.w,
      v: b.item.y / world.w,
    });
  });
  return {
    m,
    f,
    breakthroughs,
    fields: atlas.fields,
    regions: atlas.regions,
    field: atlas.field,
    setBy: lens.set_by,
    kinds: lens.kinds,
    ratio: world.h / world.w,
    figures: atlas.sky.figures,
    regionBoxes: atlas.sky.regions,
    world,
  };
}

const percent = (part, whole) => (whole ? Math.round((100 * part) / whole) : 0);
const number = (n) => n.toLocaleString('en-GB');

// One or two exact sentences per lens, for everything or for one field.
export function takeaway(lens, model, focus) {
  const { m, f, breakthroughs } = model;
  const inFocus = (bi) => !focus || breakthroughs[bi].field === focus;
  const ms = [];
  for (let i = 0; i < m.count; i++) if (inFocus(m.of[i])) ms.push(i);
  const fs = [];
  for (let i = 0; i < f.count; i++) if (inFocus(m.of[f.of[i]])) fs.push(i);
  const bs = breakthroughs.filter((b) => !focus || b.field === focus);
  const count = (list, test) => list.reduce((n, i) => n + (test(i) ? 1 : 0), 0);
  const met = count(ms, (i) => m.status[i] === 2);
  const moving = count(ms, (i) => m.status[i] === 1);

  if (lens === 'chart') {
    return `${number(ms.length)} milestones on ${number(bs.length)} breakthroughs: ${number(met)} met, ${number(moving)} in progress, ${number(ms.length - met - moving)} not yet assessed.`;
  }
  if (lens === 'territory') {
    if (focus) return `${number(ms.length)} milestones, ${percent(met, ms.length)}% met.`;
    const rows = model.fields
      .map((field) => {
        const own = ms.filter((i) => breakthroughs[m.of[i]].field === field.id);
        return { name: field.name, n: own.length, share: percent(count(own, (i) => m.status[i] === 2), own.length) };
      })
      .filter((row) => row.n >= 20);
    const bySize = [...rows].sort((a, b) => b.n - a.n)[0];
    const byShare = [...rows].sort((a, b) => b.share - a.share);
    return `The largest field is ${bySize.name} (${number(bySize.n)} milestones). ${byShare[0].name} has the largest share met (${byShare[0].share}%), ${byShare[byShare.length - 1].name} the smallest (${byShare[byShare.length - 1].share}%).`;
  }
  if (lens === 'distance') {
    const all = bs.filter((b) => b.left === 0).length;
    const complete = bs.filter((b) => b.complete).length;
    const one = bs.filter((b) => b.left === 1).length;
    const none = bs.filter((b) => b.met === 0).length;
    return `${number(all)} breakthroughs have every milestone met; ${number(complete)} have met their completion test. ${number(one)} are one milestone away. ${number(none)} have none met.`;
  }
  if (lens === 'authority') {
    const rows = model.setBy
      .map((key, k) => {
        const own = ms.filter((i) => m.by[i] === k);
        return { key, n: own.length, share: percent(count(own, (i) => m.status[i] === 2), own.length) };
      })
      .filter((row) => row.n >= (focus ? 1 : 20));
    if (!rows.length) return 'No milestone here names who set its bar.';
    const sorted = [...rows].sort((a, b) => b.share - a.share);
    const own = rows.find((row) => row.key === 'atlas');
    const last = sorted[sorted.length - 1];
    return `Bars set by a ${SET_BY[sorted[0].key].toLowerCase()} are met most often (${sorted[0].share}%)${sorted.length > 1 ? `, those set by a ${SET_BY[last.key].toLowerCase()} least (${last.share}%)` : ''}.${own ? ` The atlas set ${number(own.n)} itself, where it found no outside test.` : ''}`.replace(
      'a the atlas itself',
      'the atlas itself',
    );
  }
  if (lens === 'proof') {
    const firm = count(ms, (i) => m.proof[i] === 4);
    const claim = count(ms, (i) => m.proof[i] === 3);
    return `Of ${number(met)} met milestones, ${number(firm)} rest on a result that is peer-reviewed, replicated or on an official record, and ${number(claim)} on a claim alone.`;
  }
  if (lens === 'cleared') {
    const years = ms.filter((i) => m.status[i] === 2 && m.first[i]).map((i) => m.first[i]).sort((a, b) => a - b);
    if (!years.length) return 'No met milestone here cites a dated source.';
    const median = years[Math.floor(years.length / 2)];
    const quarter = years[Math.floor(years.length * 0.75)];
    return `Of ${number(years.length)} met milestones with a dated source, half were first met by one published in ${median} or later, and a quarter by one from ${quarter} or later.`;
  }
  if (lens === 'sources') {
    if (!fs.length) return 'No findings are filed here yet.';
    const journal = count(fs, (i) => model.kinds[f.kind[i]] === 'journal');
    const preprint = count(fs, (i) => model.kinds[f.kind[i]] === 'preprint');
    const confirmed = count(fs, (i) => f.confirmed[i] === 1);
    return `${number(fs.length)} findings: ${percent(journal, fs.length)}% cite journal articles and ${percent(preprint, fs.length)}% preprints. ${percent(confirmed, fs.length)}% are independently confirmed.`;
  }
  if (lens === 'years') {
    const dated = fs.filter((i) => f.year[i]);
    if (!dated.length) return 'No finding here cites a dated source.';
    const sorted = dated.map((i) => f.year[i]).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const quarter = sorted[Math.floor(sorted.length * 0.75)];
    return `Of ${number(dated.length)} findings with a dated source, half cite one published in ${median} or later, and a quarter one from ${quarter} or later.`;
  }
  return '';
}
