import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import './lenses.css';
import { loadLens, useAtlas } from '../data.jsx';
import { useTitle } from '../pages/common.jsx';
import { createField } from './field.js';
import { LENSES, layoutOf } from './layouts.js';
import { KINDS, SET_BY, STATUS, buildModel, takeaway } from './model.js';

// Lenses: every milestone in the atlas is one cell, and every lens is a question that sorts
// the cells. The cells are the same ones throughout, so a reader can watch where a field's
// milestones go from one question to the next. Two lenses go one level down: each milestone
// opens into its findings.

const VERDICT = ['', 'Partial', 'Meets the bar'];

function Card({ hover, model, stage }) {
  if (!hover) return null;
  const { m, f, breakthroughs } = model;
  const finding = hover.population === 'f' ? hover.index : -1;
  const milestone = finding >= 0 ? f.of[finding] : hover.index;
  const b = breakthroughs[m.of[milestone]];
  const left = hover.x > stage.width * 0.58;
  const up = hover.y > stage.height * 0.55;
  const style = {
    left: left ? undefined : hover.x + 14,
    right: left ? stage.width - hover.x + 14 : undefined,
    top: up ? undefined : hover.y + 14,
    bottom: up ? stage.height - hover.y + 14 : undefined,
  };
  const by = m.by[milestone] >= 0 ? SET_BY[model.setBy[m.by[milestone]]] : null;
  return (
    <div className="lens-card" style={style}>
      <p className="lens-card-id">
        <b>{b.id}</b> {model.field[b.field].name}
      </p>
      <p className="lens-card-title">{b.title}</p>
      <p className="lens-card-milestone">
        <span>
          Milestone {m.at[milestone] + 1} of {b.n}
        </span>
        {m.title[milestone]}
      </p>
      <p className={'lens-card-state s' + m.status[milestone]}>
        <i />
        {STATUS[m.status[milestone]]}
        {by && <span> · bar set by: {by.toLowerCase()}</span>}
      </p>
      {finding >= 0 ? (
        <p className={'lens-card-state s' + f.verdict[finding]}>
          <i />
          This finding: {VERDICT[f.verdict[finding]].toLowerCase()}
          <span>
            {' '}
            · {f.kind[finding] >= 0 ? KINDS[model.kinds[f.kind[finding]]].toLowerCase() : 'source kind not stated'}
            {f.year[finding] ? `, ${f.year[finding]}` : ', no year'} ·{' '}
            {f.confirmed[finding] ? 'independently confirmed' : 'a claim, not yet confirmed'}
          </span>
        </p>
      ) : (
        <p className="lens-card-count">
          {m.findings[milestone] === 0
            ? 'No finding filed.'
            : `${m.findings[milestone]} finding${m.findings[milestone] === 1 ? '' : 's'} filed.`}
        </p>
      )}
      <Link to={`/b/${b.id}`} className="lens-card-open">
        Open the page
      </Link>
    </div>
  );
}

export default function Lenses() {
  useTitle('Lenses');
  const { atlas } = useAtlas();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [labels, setLabels] = useState([]);
  const [hover, setHover] = useState(null);
  const [stage, setStage] = useState({ width: 0, height: 0 });
  const stageRef = useRef(null);
  const canvasRef = useRef(null);
  const field = useRef(null);

  const active = LENSES.some((l) => l.id === params.get('lens')) ? params.get('lens') : 'chart';
  const focus = atlas?.field[params.get('field')] ? params.get('field') : null;
  const lens = LENSES.find((l) => l.id === active);
  const set = (changes) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next, { replace: true });
  };

  useEffect(() => {
    loadLens().then(setData, () => setFailed(true));
  }, []);

  const model = useMemo(() => (data && atlas ? buildModel(data, atlas) : null), [data, atlas]);

  // The canvas, made once the data is in.
  useEffect(() => {
    if (!model || !canvasRef.current) return undefined;
    field.current = createField(canvasRef.current, model, {
      onHover: setHover,
      onOpen: (id) => navigate(`/b/${id}`),
    });
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setStage({ width: Math.floor(width), height: Math.floor(height) });
    });
    observer.observe(stageRef.current);
    return () => {
      observer.disconnect();
      field.current.dispose();
      field.current = null;
    };
  }, [model, navigate]);

  // A new lens or a new size: lay the cells out again and send them there.
  useEffect(() => {
    if (!model || !field.current || stage.width < 50 || stage.height < 50) return;
    field.current.resize(stage.width, stage.height);
    const layout = layoutOf(active, model, stage.width, stage.height);
    field.current.show(layout);
    setLabels(layout.labels);
  }, [model, active, stage.width, stage.height]);

  useEffect(() => {
    field.current?.setFocus(focus);
  }, [focus, model]);

  // Left and right arrows, and the digits, change the lens.
  useEffect(() => {
    const key = (event) => {
      if (event.target.closest?.('input, textarea, select') || event.metaKey || event.ctrlKey || event.altKey) return;
      const at = LENSES.findIndex((l) => l.id === active);
      let next = -1;
      if (event.key === 'ArrowRight') next = (at + 1) % LENSES.length;
      else if (event.key === 'ArrowLeft') next = (at + LENSES.length - 1) % LENSES.length;
      else if (/^[1-9]$/.test(event.key) && Number(event.key) <= LENSES.length) next = Number(event.key) - 1;
      if (next < 0) return;
      event.preventDefault();
      set({ lens: LENSES[next].id });
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const says = useMemo(() => (model ? takeaway(active, model, focus) : ''), [model, active, focus]);
  const finding = lens.cell === 'finding';

  return (
    <div className="lens-page">
      <aside className="lens-side">
        <p className="lens-eyebrow">Lenses</p>
        <h1>Eight ways to sort the same milestones.</h1>
        <p className="lens-intro">
          Each cell is one milestone. Pick a question and the cells sort themselves to answer it; they are the same
          cells every time, so you can watch where they go.
        </p>
        <ol className="lens-list">
          {LENSES.map((l, i) => (
            <li key={l.id}>
              <button type="button" className={l.id === active ? 'on' : ''} aria-pressed={l.id === active} onClick={() => set({ lens: l.id })}>
                <b>{i + 1}</b>
                <span className="lens-name">{l.name}</span>
                <span className="lens-q">{l.question}</span>
              </button>
            </li>
          ))}
        </ol>
        <section className="lens-follow" aria-label="Follow a field">
          <h2>
            Follow a field
            {focus && (
              <button type="button" onClick={() => set({ field: null })}>
                Show all
              </button>
            )}
          </h2>
          {(atlas?.regions || []).map((region) => (
            <p key={region}>
              <span>{region}</span>
              {atlas.fields
                .filter((f) => f.region === region)
                .map((f) => (
                  <button
                    type="button"
                    key={f.id}
                    title={f.name}
                    className={f.id === focus ? 'on' : ''}
                    aria-pressed={f.id === focus}
                    onClick={() => set({ field: f.id === focus ? null : f.id })}
                  >
                    {f.id}
                  </button>
                ))}
            </p>
          ))}
        </section>
      </aside>

      <section className="lens-main">
        <header className="lens-head">
          <div>
            <h2>
              {lens.question}
              {focus && <em> In {atlas.field[focus].name}.</em>}
            </h2>
            <p className="lens-take" aria-live="polite">
              {says}
            </p>
          </div>
          <div className="lens-key">
            <p className="lens-reads">{lens.reads}</p>
            <p className="lens-legend">
              <span className="s2">
                <i />
                {finding ? 'Meets the bar' : 'Met'}
              </span>
              <span className="s1">
                <i />
                {finding ? 'Partial' : 'In progress'}
              </span>
              {!finding && (
                <span className="s0">
                  <i />
                  Not yet assessed
                </span>
              )}
            </p>
          </div>
        </header>
        <div className="lens-stage" ref={stageRef}>
          <canvas ref={canvasRef} role="img" aria-label={`${lens.name}: ${lens.question} ${says}`} />
          <div className="lens-labels" key={active + stage.width + 'x' + stage.height} aria-hidden="true">
            {labels.map((label, i) =>
              label.field ? (
                <button
                  type="button"
                  key={i}
                  className={'lens-label ' + label.kind + (label.field === focus ? ' on' : '')}
                  style={{ left: label.x, top: label.y }}
                  tabIndex={-1}
                  onClick={() => set({ field: label.field === focus ? null : label.field })}
                >
                  {label.text}
                </button>
              ) : (
                <span key={i} className={'lens-label ' + label.kind} style={{ left: label.x, top: label.y, width: label.w }}>
                  {label.text}
                  {label.sub && <small>{label.sub}</small>}
                </span>
              ),
            )}
          </div>
          {model && <Card hover={hover} model={model} stage={stage} />}
          {!model && <p className="lens-wait">{failed ? 'The lens data could not be loaded.' : 'Counting milestones…'}</p>}
        </div>
      </section>
    </div>
  );
}
