import { useEffect, useMemo, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import '@fontsource-variable/anybody/wdth.css';
import './takeoff.css';
import { formatDate, useAtlas } from '../data.jsx';
import { SITE } from '../site.js';
import { startFlight } from './director.js';
import { ACTS, buildSky } from './flight.js';

// Takeoff: one continuous shot from the ground, up through the atlas's own sky, to the point
// no map is drawn past, and back to the page. The sky is the chart; every star, ring, name and
// count is the atlas's data. The acceleration is the page's own: the atlas makes no forecast.

const number = (n) => n.toLocaleString('en-GB');
const SAMPLES = ['NEP-05', 'PHY-20', 'CHM-10'];

// The atlas's mark for a breakthrough: a ring, one segment per milestone.
function Ring({ states }) {
  const n = states.length;
  const arc = (i) => {
    const a0 = (i / n) * Math.PI * 2 + 0.16;
    const a1 = ((i + 1) / n) * Math.PI * 2 - 0.16;
    const at = (a) => `${(Math.sin(a) * 7).toFixed(2)} ${(-Math.cos(a) * 7).toFixed(2)}`;
    return `M${at(a0)} A7 7 0 0 1 ${at(a1)}`;
  };
  return (
    <svg className="tk-ring" viewBox="-10 -10 20 20" aria-hidden="true">
      {states.map((s, i) => (
        <path key={i} d={arc(i)} className={s} />
      ))}
    </svg>
  );
}

export default function Takeoff() {
  const { atlas } = useAtlas();
  const navigate = useNavigate();
  const root = useRef(null);
  const flight = useRef(null);
  const sky = useMemo(() => (atlas ? buildSky(atlas) : null), [atlas]);

  useEffect(() => {
    document.title = `Takeoff · ${SITE}`;
    const theme = document.querySelector('meta[name="theme-color"]');
    const was = theme?.getAttribute('content');
    theme?.setAttribute('content', '#05070d');
    document.documentElement.classList.add('tk-page');
    // The flight starts on the ground, wherever the last page was scrolled to.
    window.scrollTo({ top: 0, behavior: 'instant' });
    return () => {
      document.documentElement.classList.remove('tk-page');
      if (was) theme.setAttribute('content', was);
    };
  }, []);

  useEffect(() => {
    if (!sky || !root.current) return undefined;
    flight.current = startFlight(root.current, sky, {
      onOpen: (id) => navigate(`/b/${id}`),
      fieldName: (id) => atlas.field[id]?.name || id,
    });
    if (import.meta.env.DEV) window.__takeoff = flight.current;
    return () => {
      flight.current?.dispose();
      flight.current = null;
    };
  }, [sky, atlas, navigate]);

  const T = atlas?.totals;
  const fields = atlas?.fields || [];
  const regions = atlas?.regions || [];
  const samples = atlas ? SAMPLES.map((id) => atlas.items[id]).filter(Boolean) : [];
  const rest = T ? T.milestones - T.met - T.moving : 0;

  // The count of stars lit against the scroll, for the small chart in the corner.
  const spark = useMemo(() => {
    if (!sky) return '';
    const n = sky.stars.length;
    let i = 0;
    let d = '';
    for (let x = 0; x <= 200; x++) {
      const p = x / 200;
      while (i < n && sky.stars[i].p <= p) i++;
      d += `${x ? 'L' : 'M'}${(p * 100).toFixed(1)} ${(38 - (i / n) * 36).toFixed(2)}`;
    }
    return d;
  }, [sky]);

  // The line that stops being a line: flat for most of its length, then out through the top.
  const curve = useMemo(() => {
    let d = '';
    for (let x = 0; x <= 1000; x += 5) {
      const y = 500 - (470 * (Math.exp((7 * x) / 1000) - 1)) / (Math.exp(7 * 0.8) - 1);
      d += `${x ? 'L' : 'M'}${x} ${y.toFixed(1)}`;
      if (y < -400) break;
    }
    return d;
  }, []);

  const randomStar = () => {
    const ids = Object.keys(atlas?.items || {});
    if (ids.length) navigate(`/b/${ids[Math.floor(Math.random() * ids.length)]}`);
  };

  return (
    <div className="tk" ref={root} data-act="ground" data-auto="off" data-sound="off">
      <canvas className="tk-gl" data-tk="gl" aria-hidden="true" />

      <div className="tk-stage">
        {/* Ground */}
        <header className="tk-beat tk-title" data-beat="-0.06,0.074">
          <p className="tk-eyebrow">
            <span>A flight in eight acts</span>
            <span>
              {fields.length || '…'} fields · {regions.length || '…'} regions
            </span>
          </p>
          <h1 data-tk="title" aria-label="Takeoff">
            {'TAKEOFF'.split('').flatMap((c, i) => [
              // On a phone the word stands in two storeys: TAKE over OFF.
              i === 4 && <br key="br" />,
              <span key={i} style={{ '--i': i }} aria-hidden="true">
                {c}
              </span>,
            ])}
          </h1>
          <div className="tk-under">
            <p className="tk-lede">
              {T ? number(T.breakthroughs) : '…'} breakthroughs. {T ? number(T.milestones) : '…'} milestones.
              <br />
              One curve that will not stay flat.
            </p>
            <div className="tk-launch">
              <button className="tk-ignite" data-tk="ignite" type="button" aria-label="Hold to ignite: the flight plays itself">
                <svg viewBox="0 0 100 100" aria-hidden="true">
                  <circle className="track" cx="50" cy="50" r="46" />
                  <circle className="ring" data-tk="ignite-ring" cx="50" cy="50" r="46" pathLength="1" />
                </svg>
                <span>Hold</span>
              </button>
              <p className="tk-hint">
                <b>Hold to ignite</b>
                <span>or scroll and fly it yourself</span>
                <span>
                  <kbd>S</kbd> sound · <kbd>Space</kbd> autopilot
                </span>
              </p>
            </div>
          </div>
        </header>

        {/* Liftoff */}
        <div className="tk-beat at-bl" data-beat="0.086,0.136">
          <p className="tk-say">We left the ground a while ago.</p>
        </div>
        <div className="tk-beat at-bl" data-beat="0.142,0.198">
          <p className="tk-say">
            <em>{T ? number(T.met) : '…'}</em> milestones are already behind us.
          </p>
          <p className="tk-sub">Most people never heard the engines.</p>
        </div>

        {/* The map */}
        <div className="tk-beat at-c" data-beat="0.21,0.262">
          <p className="tk-say xl">Look up.</p>
        </div>
        <div className="tk-beat at-bl narrow scrim" data-beat="0.266,0.302">
          <p className="tk-say sm">Every light is a breakthrough somebody has already named.</p>
        </div>
        <div className="tk-beat at-bl narrow scrim" data-beat="0.304,0.34">
          <ul className="tk-samples">
            {samples.map((s) => (
              <li key={s.id}>
                <b>{s.id}</b>
                <span>{s.title}</span>
              </li>
            ))}
          </ul>
          <p className="tk-legend">
            <span>
              <Ring states={['none', 'none', 'none', 'none']} /> not yet assessed
            </span>
            <span>
              <Ring states={['met', 'moving', 'moving', 'none']} /> in progress
            </span>
            <span>
              <Ring states={['met', 'met', 'met', 'met']} /> met
            </span>
          </p>
          <p className="tk-sub small pointer-only">Each star wears its milestones as a ring. Point at one.</p>
        </div>

        {/* The slope */}
        <div className="tk-beat tk-curve" data-beat="0.345,0.49" aria-hidden="true">
          <svg viewBox="0 0 1000 600" preserveAspectRatio="none">
            <defs>
              <clipPath id="tk-curve-clip">
                <rect data-tk="curve-clip" x="0" y="-600" width="0" height="1300" />
              </clipPath>
            </defs>
            <path className="axis" d="M0 500H1000" />
            <path className="ghost" d={curve} />
            <path className="line" d={curve} clipPath="url(#tk-curve-clip)" />
          </svg>
          <i data-tk="curve-dot" />
        </div>
        <div className="tk-beat at-l" data-beat="0.346,0.386">
          <p className="tk-say">A discovery used to cost a career.</p>
        </div>
        <div className="tk-beat at-l" data-beat="0.39,0.433">
          <p className="tk-say">
            <span className="ln" style={{ '--i': 0 }}>
              Now the researchers can be copied.
            </span>
            <span className="ln" style={{ '--i': 1 }}>
              The copies do not sleep.
            </span>
            <span className="ln" style={{ '--i': 2 }}>
              The copies improve the copies.
            </span>
          </p>
        </div>
        <div className="tk-beat at-l" data-beat="0.437,0.48">
          <p className="tk-say">
            Feed that back into itself and the line stops being <em>a line.</em>
          </p>
        </div>

        {/* Cascade */}
        <div className="tk-beat at-b" data-beat="0.488,0.538">
          <p className="tk-say sm">First, one at a time.</p>
        </div>
        <div className="tk-beat at-b" data-beat="0.548,0.594">
          <p className="tk-say sm">Then a field at a time.</p>
        </div>
        <div className="tk-beat at-b" data-beat="0.606,0.655">
          <p className="tk-say sm">Then faster than anyone can read.</p>
        </div>

        {/* Vertical */}
        <div className="tk-beat at-c" data-beat="0.668,0.715">
          <p className="tk-say xl tight">
            A century of science, <span data-squeeze="150,50">compressed.</span>
          </p>
        </div>
        <div className="tk-beat at-c" data-beat="0.719,0.763">
          <p className="tk-say xl tight twice">
            Then <span data-squeeze="110,50">compressed</span> again.
          </p>
        </div>
        <div className="tk-beat at-c" data-beat="0.767,0.8">
          <p className="tk-say">The altimeter was not built for this.</p>
        </div>

        {/* The horizon */}
        <div className="tk-beat at-c tk-far" data-beat="0.846,0.877">
          <p>Nothing on this side can see past here.</p>
          <p>Every map of the far side was drawn from the near side. Including this one.</p>
        </div>

        {/* The atlas */}
        <section className="tk-beat tk-end" data-beat="0.905,1.06">
          <h2>Back on the ground, the count is exact.</h2>
          <p className="tk-plain">
            The Technology Atlas makes no forecast. It names each breakthrough, states the test for calling it done,
            and files every paper that moves a milestone. The flight was the slope. The atlas is the altimeter.
          </p>
          {T && (
            <dl className="tk-count">
              <div>
                <dt>{number(T.met)}</dt>
                <dd>of {number(T.milestones)} milestones met</dd>
              </div>
              <div>
                <dt>{number(T.moving)}</dt>
                <dd>milestones in progress</dd>
              </div>
              <div>
                <dt>{number(rest)}</dt>
                <dd>milestones not yet assessed</dd>
              </div>
              <div>
                <dt>{number(T.complete)}</dt>
                <dd>of {number(T.breakthroughs)} breakthroughs complete</dd>
              </div>
            </dl>
          )}
          <p className="tk-actions">
            <Link className="primary" to="/atlas">
              Open the atlas
            </Link>
            <button type="button" onClick={randomStar}>
              A star at random
            </button>
            <button type="button" className="quiet" onClick={() => flight.current?.goTo(0)}>
              Fly again
            </button>
          </p>
          {atlas?.asOf && <p className="tk-asof">Atlas data as of {formatDate(atlas.asOf)}. Point at any star above.</p>}
        </section>

        <div className="tk-marks" data-tk="marks" aria-hidden="true" />
        <div className="tk-torrent" data-tk="torrent" aria-hidden="true" />
        <div className="tk-labels" data-tk="labels" aria-hidden="true" />
        <div className="tk-tip" data-tk="tip" aria-hidden="true">
          <b />
          <strong />
          <em />
        </div>
      </div>

      {/* Instruments */}
      <div className="tk-hud">
        <i className="tk-corner tl" />
        <i className="tk-corner tr" />
        <i className="tk-corner bl" />
        <i className="tk-corner br" />
        <nav className="tk-top">
          <Link to="/" className="tk-mark">
            {SITE}
          </Link>
          <span className="tk-act">
            <b data-tk="act-no">01</b>
            <span data-tk="act-name">Ground</span>
          </span>
          <span className="tk-controls">
            <button type="button" className="tk-sound" onClick={() => flight.current?.toggleSound()}>
              Sound <b className="on">on</b>
              <b className="off">off</b>
            </button>
            <button type="button" className="tk-auto" onClick={() => flight.current?.toggleAuto()}>
              Autopilot <b className="on">on</b>
              <b className="off">off</b>
            </button>
            <button type="button" onClick={() => flight.current?.goTo(0.965)}>
              Skip
            </button>
          </span>
        </nav>

        <ol className="tk-rail" aria-label="Acts">
          <i data-tk="rail-fill" />
          {ACTS.map((act, i) => (
            <li key={act.id} style={{ '--at': act.from }}>
              <button type="button" data-act-tick={i} onClick={() => flight.current?.goTo(act.from + 0.004)}>
                <b>{String(i + 1).padStart(2, '0')}</b>
                <span>{act.name}</span>
              </button>
            </li>
          ))}
        </ol>

        <dl className="tk-tele">
          <div>
            <dt>Altitude</dt>
            <dd>
              <span data-tk="alt">1.6</span>
              <small data-tk="alt-unit">m</small>
            </dd>
          </div>
          <div>
            <dt>Breakthroughs lit</dt>
            <dd>
              <span data-tk="lit">000</span>
              <small>/ {T ? T.breakthroughs : '…'}</small>
            </dd>
          </div>
          <div>
            <dt>Pace</dt>
            <dd>
              <span data-tk="pace">×1.0</span>
            </dd>
          </div>
          <div>
            <dt>Fields lit</dt>
            <dd>
              <span data-tk="fields">00</span>
              <small>/ {fields.length || '…'}</small>
            </dd>
          </div>
        </dl>

        <div className="tk-spark" aria-hidden="true">
          <svg viewBox="0 0 100 40" preserveAspectRatio="none">
            <defs>
              <clipPath id="tk-spark-clip">
                <rect data-tk="spark-clip" x="0" y="-4" width="0" height="48" />
              </clipPath>
            </defs>
            <path className="ghost" d={spark} />
            <path className="line" d={spark} clipPath="url(#tk-spark-clip)" />
            <circle data-tk="spark-dot" r="1.6" cx="0" cy="38" />
          </svg>
          <span>Lit, against the scroll</span>
        </div>

        <div className="tk-grid" data-tk="grid" aria-hidden="true">
          {regions.map((r) => (
            <div key={r}>
              <h4>{r}</h4>
              <p>
                {fields
                  .filter((f) => f.region === r)
                  .map((f) => (
                    <i key={f.id} data-f={f.id}>
                      {f.id}
                    </i>
                  ))}
              </p>
            </div>
          ))}
        </div>
      </div>

      <div className="tk-scroll" aria-hidden="true" />
    </div>
  );
}
