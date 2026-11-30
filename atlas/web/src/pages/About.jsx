import { Link } from 'react-router-dom';
import { formatDate, useAtlas } from '../data.jsx';
import { AUTHOR, ISSUES_URL, REPOSITORY_PUBLIC } from '../site.js';
import { useTitle } from './common.jsx';

// Every statement here is checked against the repository: the list pipeline in ingestion/README.md,
// the page questions and quote check in atlas/page.py (QUESTIONS, check, passage_matches), the
// calculated marks in pages/Page.jsx (progress), the owner's lock in atlas/core.py (owner_locked)
// and the withheld lists in atlas/core/CLM/field.json and VIR/field.json. No counts or model
// versions are written here: they change with every update.

const STAGES = [
  [
    'Research',
    'A model with web search lists the field’s candidate breakthroughs, without seeing any earlier list, and cites its sources.',
  ],
  [
    'Reconcile',
    'The same model compares its list with the field’s original list of candidates and researches further where they differ.',
  ],
  [
    'Format',
    'The notes become one structured record per breakthrough, with a change log.',
  ],
  [
    'Capture',
    'Every cited source is downloaded and saved, with its text extracted. No model is involved.',
  ],
  [
    'Review',
    'A second model reads each breakthrough against the saved sources and proposes corrections, and the record is rewritten from the review.',
  ],
];

const PARTS = [
  [
    'What it is',
    'What would exist or be true, the closest thing today and where its edges are.',
  ],
  [
    'Why it is a goal',
    'Who is held back without it and by how much, what they rely on instead, and what would change.',
  ],
  [
    'Who has stated it as a goal',
    'Bodies with standing that have named it a goal, quoted, and any that doubt it.',
  ],
  [
    'Completion test',
    'Who in the field decides that it has been achieved, and the bar they set, quoted from their own document.',
  ],
  [
    'Milestones',
    'The recognised steps on the way, each with the body that sets its threshold.',
  ],
];

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
const words = (n) => WORDS[n] || String(n);

const SECTIONS = [
  ['map', 'A map, not a forecast'],
  ['research', 'How the breakthroughs were found'],
  ['pages', 'How a page is written'],
  ['terms', 'What the marks mean'],
  ['sources', 'How sources are saved and quotes checked'],
  ['limits', 'What this is not, yet'],
  ['challenge', 'How to challenge an entry'],
];

export default function About() {
  const { atlas } = useAtlas();
  useTitle('Method');
  const withheld = atlas?.withheld || [];
  return (
    <article className="page about-page">
      <header className="page-head">
        <p className="eyebrow">Method</p>
        <h1>How is this made, and what are its limits?</h1>
        <p className="lead">
          Every entry in the atlas was researched and written by language models, from sources they
          found and that were saved and checked. No person has read every entry. This page says
          how they were made, so that each one can be judged and challenged.
        </p>
        <p className="byline">
          By <span className="byline-name">{AUTHOR}</span>
          {atlas && <> · research as of {formatDate(atlas.asOf)}</>}
        </p>
      </header>

      <div className="about-body">
        <div className="about-main">
          <section id="map" className="prose-section" aria-labelledby="map-title">
            <h2 id="map-title">A map, not a forecast</h2>
            <div className="prose">
              <p>
                The atlas is a map of breakthroughs worth working towards, now that superintelligence
                can help. It is not a forecast. It says nothing about when any breakthrough will
                arrive, or in what order.
              </p>
              <p>
                Each page says what the breakthrough is, why it is a goal, and how anyone would know
                it had been achieved. Wherever a body with standing in the field has set that bar, a
                regulator, a prize committee, a standards body or a professional society, the page
                uses their bar and quotes it. Where none has, the page says so and the test is the
                atlas’s own.
              </p>
              <p>
                A cited source supports one part of the case: a result, a measurement, a gap. It
                does not endorse the way the atlas defines the breakthrough.
              </p>
            </div>
          </section>

          <section id="research" className="prose-section" aria-labelledby="research-title">
            <h2 id="research-title">How the breakthroughs were found</h2>
            <div className="prose">
              <p>
                The list of breakthroughs in each field came from a research pipeline that every
                field went through in the same way. Each stage records the model that did its work.
              </p>
            </div>
            <ol className="stages">
              {STAGES.map(([name, text], n) => (
                <li key={name}>
                  <span className="mono stage-num">{n + 1}</span>
                  <div>
                    <h3>{name}</h3>
                    <p>{text}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="prose">
              <p>
                Grok and OpenAI’s Codex models did the research; Codex formatted, reviewed and
                rewrote the records. Each breakthrough keeps a permanent ID, such as{' '}
                <code>QUA-01</code>, whatever later happens to its page.
              </p>
            </div>
          </section>

          <section id="pages" className="prose-section" aria-labelledby="pages-title">
            <h2 id="pages-title">How a page is written</h2>
            <div className="prose">
              <p>
                A model with web search writes each page by answering a fixed set of questions,
                part by part. Every answer must cite a source and quote the passage it rests on.
              </p>
            </div>
            <ol className="stages">
              {PARTS.map(([name, text], n) => (
                <li key={name}>
                  <span className="mono stage-num">{n + 1}</span>
                  <div>
                    <h3>{name}</h3>
                    <p>{text}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="prose">
              <p>
                Results come next. A model searches for work that bears on the completion test and
                on each milestone, and every source it finds is saved and judged against one of
                them. When a breakthrough covers distinct cases, such as different diseases, each
                case is judged separately.
              </p>
              <p>
                Pages are revised over time. A revision answers the questions again, changes the
                page only where it falls short of its answers, and has every result judged again.
                Each page shows its version and a log of its changes.
              </p>
              <h3>Which models do what</h3>
              <p>
                Most pages are written and judged by OpenAI’s Codex models. When OpenAI’s safety
                filter refuses a page, as it does for some biology and medicine, Anthropic’s Claude
                writes it and DeepSeek judges its sources. The data behind each page records the
                model that judged every result.
              </p>
            </div>
          </section>

          <section id="terms" className="prose-section" aria-labelledby="terms-title">
            <h2 id="terms-title">What the marks mean</h2>
            <dl className="terms">
              <div>
                <dt>Completion test</dt>
                <dd>
                  The bar for the breakthrough as a whole. A page counts as complete only when a
                  result meets it.
                </dd>
              </div>
              <div>
                <dt>Milestone</dt>
                <dd>
                  A recognised step on the way, with a permanent ID such as{' '}
                  <code>QUA-01.m1</code> and the body that sets its threshold. Milestones can be
                  reached in sequence or in any order; the page says which.
                </dd>
              </div>
              <div>
                <dt>Met and partial</dt>
                <dd>
                  A result <em>meets</em> a milestone when it clears the whole threshold, and is{' '}
                  <em>partial</em> when it reaches part of it. Each result gives its finding, a
                  quote and its source.
                </dd>
              </div>
              <div>
                <dt>Claimed † and not peer-reviewed ‡</dt>
                <dd>
                  A result is <em>claimed</em> until it is independently confirmed by peer review,
                  replication or an official record. Claims still count and are marked †. A result
                  from a source that has not been peer-reviewed is marked ‡.
                </dd>
              </div>
              <div>
                <dt>The percentage</dt>
                <dd>
                  Calculated from the results, never typed in. Met milestones share half of it; a
                  met completion test makes it 100%. A partial result adds nothing. A star warms
                  as its breakthrough moves.
                </dd>
              </div>
            </dl>
          </section>

          <section id="sources" className="prose-section" aria-labelledby="sources-title">
            <h2 id="sources-title">How sources are saved and quotes checked</h2>
            <div className="prose">
              <p>
                A source is a paper or a page, identified by its address. When it is cited, a copy
                is downloaded and kept, identified by the SHA-256 hash of its contents, and its text
                is extracted. The saved copies are not published; this site links to the originals.
              </p>
              <p>
                Every quote is checked by code against the saved copy, not by a model. Spacing and
                hyphens between letters may differ, because extracting text from a PDF splits and
                joins words; every letter, digit and other character must match. A quote that is
                not found in its source is not shown.
              </p>
            </div>
          </section>

          <section id="limits" className="prose-section" aria-labelledby="limits-title">
            <h2 id="limits-title">What this is not, yet</h2>
            <div className="prose">
              <p>
                <strong>Written and judged by models.</strong> Every page was written by models and
                its results judged by models, with quotes checked by code. No person has read
                every page. Some breakthroughs may overlap others in neighbouring fields, and some
                judgements will be wrong.
              </p>
              <p>
                <strong>Few editorial decisions.</strong> The content stands as the pipeline
                produced it. Where the owner has made an editorial decision, such as setting a
                breakthrough complete, the page records it, and no model changes that page again.
              </p>
              {withheld.length > 0 && (
                <>
                  <p>
                    <strong>
                      {withheld.length === 1
                        ? 'One concept is withheld.'
                        : `${words(withheld.length)} concepts are withheld.`}
                    </strong>{' '}
                    During the first research, the provider of the reviewing model declined to
                    review {withheld.length === 1 ? 'it' : 'them'}, citing its safety rules, and{' '}
                    {withheld.length === 1 ? 'it was' : 'they were'} left out of the atlas rather
                    than narrowed:
                  </p>
                  <ul className="withheld">
                    {withheld.map((w) => (
                      <li key={w.id}>
                        <span className="mono">{w.id}</span> {w.title}{' '}
                        <span className="muted">
                          (
                          <Link to={'/field/' + w.field}>
                            {atlas.field[w.field]?.name || w.field}
                          </Link>
                          )
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </section>

          <section id="challenge" className="prose-section" aria-labelledby="challenge-title">
            <h2 id="challenge-title">How to challenge an entry</h2>
            <div className="prose">
              <p>
                Every entry can be wrong in a way that can be shown: a milestone that is already
                met, a quote that does not say what it is said to say, a result judged against the
                wrong milestone, a bar that is not the field’s own, or a breakthrough that is not
                one. To challenge one,{' '}
                {REPOSITORY_PUBLIC ? (
                  <a href={ISSUES_URL} target="_blank" rel="noopener noreferrer">
                    open an issue on the repository
                  </a>
                ) : (
                  'open an issue on the repository'
                )}{' '}
                with the entry’s ID and the source that shows it.
              </p>
              {!REPOSITORY_PUBLIC && (
                <p className="muted">
                  The repository is private for now; the link will appear here when it opens.
                </p>
              )}
              <p className="muted">
                The code is under the MIT License; the atlas’s data is under CC BY 4.0, to reuse
                with credit. Quotations from sources remain their authors’.
              </p>
            </div>
            <p className="page-ways">
              <Link to="/atlas" className="text-link">
                Go to the atlas
              </Link>
            </p>
          </section>
        </div>
        <aside className="about-side">
          <nav className="toc" aria-label="On this page">
            <ol>
              {SECTIONS.map(([id, title], n) => (
                <li key={id}>
                  <a href={'#' + id}>
                    <span className="mono">{String(n + 1).padStart(2, '0')}</span>
                    {title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </aside>
      </div>
    </article>
  );
}
