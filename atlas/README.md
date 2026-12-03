# Technology Atlas v1

Local, read-only exploration of the reviewed breakthroughs from **every field the ingestion batch marks complete** (31 fields, 334 breakthroughs as of November 1, 2026). Existing research is imported unchanged; no new model calls or research reruns are required.

## Run

From the repository root, using Python 3.10 or later (standard library only):

```bash
python3 -m atlas.store
python3 -m atlas.server --port 8765
```

Open **http://127.0.0.1:8765**. The server binds only to this computer. It is not a hosted service and is not accessible from another device through that localhost address.

`python3 -m atlas.store` rebuilds `atlas/data/atlas.sqlite3` from the records in `atlas/core/` (files in Git; see the [core design](../docs/plans/2026-11-09-atlas-core-design.md)). It runs `python3 -m atlas.core check` first and stops on any problem, leaving the existing database in place; otherwise it builds a new database beside the old one and swaps it in. Deleting the database and rebuilding gives the same contents. New completed fields enter the core with `python3 -m atlas.core import`, then rebuild.

Saved source copies are not in Git. The rebuild finds each copy by its SHA-256 file name under any `sources/` folder in `ingestion/runs/` or `atlas/data/added/`, verifies its hash, and prints how many copies are missing; a missing copy is skipped (its download is unavailable), a changed one stops the rebuild.

## Website (React)

The site lives in `atlas/web` (React, Vite, React Router, Motion; Jura, Newsreader and JetBrains Mono bundled locally). It follows the [site design](../docs/plans/2026-11-11-site-design.md). Build it once, then open **http://127.0.0.1:8765/**:

```bash
cd atlas/web && npm install && npm run build
```

The build goes to `atlas/static/site/` (ignored by Git) and is served by `atlas.server` at `/`; any path without a file extension outside `/api/` falls back to `index.html` so client routes load directly. For live editing, run `npm run dev` with the server on port 8765; Vite proxies `/api`.

- `/` Home, `/atlas` the star chart (`?field=QUA` focuses a constellation, `&star=QUA-01` selects a star), `/b/QUA-01` a breakthrough, `/field/…` a field, `/about` the method. There is no `/claims` page.
- Star positions are computed in the browser (`src/sky.js`), so the sky is the same on every load.
- `/lenses` sorts every milestone, one cell each, by one question at a time (`src/lenses/`): the chart, field blocks, distance from done, who set each bar, how solid the evidence is, and when it was published; two lenses open each milestone into its findings. `?lens=distance&field=ONC` links to one lens following one field. It reads `data/lens.json` (`store.lens`), which adds no table.
- `/takeoff` is a full-screen flight through that same sky (`src/takeoff/`): scroll, or hold to ignite and it plays itself. It stands outside the layout and loads its renderer (WebGL2, no library), sound and typeface (Anybody) only when opened. The stars, rings, names and counts are the catalog's; the acceleration is the page's own and is not a forecast. In development `window.__takeoff.jump(0.5)` shows any point of the flight and `.cost()` times a frame.
- The site reads only the data contract (`atlas/store.py`: `catalog`, `field_data`, `breakthrough_data`, `search_index`, `lens`), served under `/data/` and written to disk by the export: `data/catalog.json` (fields with `region` and milestone counts; breakthroughs with `milestones` as a status list, `overall`, `moved_at`; `recent`; under 300 KB), `data/field/<ID>.json` (`boundaries` is empty when it is only the research prompt's instruction), `data/b/<ID>.json` (sources as links to originals only; evidence rows with `milestone`, null for a step toward the whole breakthrough) and `data/search.json` (loaded on first search focus). Regions are a constant (`REGIONS`) in `atlas/store.py`. See the [data reference](../docs/data-reference.md) for every key.
- `atlas/web/public/deep-field*.webp` is the Home background plate, generated with GPT Image through the Codex CLI.

## Included

- Full-text search, a star chart on desktop, and list-first pages on phones.
- Each record's completion criteria shown as numbered milestones.
- Every breakthrough's six final sections, source references, unresolved issues, and review change history.
- Deep links such as `http://127.0.0.1:8765/b/SWE-01`.
- Original publisher/repository links and local saved-copy downloads. Copies may be partial; the interface preserves capture status and evidence limitations.
- Review and research provenance downloads, with import history and record revisions in Git.
- A SQLite view rebuilt atomically from `atlas/core/`, with stable IDs; Git holds the history of every record.

The atlas is a map of breakthroughs to work towards, **not a dependency graph**. It makes no order claims. Reviewed concepts are proposals, not completed breakthroughs or forecasts.

## Static export

```bash
python3 -m atlas.store && (cd atlas/web && npm run build)
python3 -m atlas.share atlas/data/share-out          # needs atlas.server running on port 8765
python3 -m atlas.export OUT --share atlas/data/share-out [--base-url https://example.org]
```

Writes the built site, every data file, and one `index.html` per route (`/`, `/atlas`, `/about`, `/field/<ID>/`, `/b/<ID>/`, plus `404.html`), each with its own title, description and Open Graph tags (`og:image` is `share/<ID>.png` for breakthroughs, `share/field-<ID>.png` for fields, `share/default.png` otherwise; absolute when `--base-url` is given). `--share DIR` copies `DIR/share/*.png` into `OUT/share/`; the export prints how many pages have no image. Serve OUT from a site root. Saved source copies and provenance documents are not exported. OUT must be empty or an earlier export.

### Share images

The site draws its own share cards at 1200×630: `/share/default`, `/share/field/QUA` and `/share/b/QUA-01` (`atlas/web/src/Share.jsx`). They show only the card, in its final state, set `<html data-share-ready>` once fonts, data and the plate have loaded and the title is fitted, and carry `noindex`; they are not exported as pages. `python3 -m atlas.share OUT_DIR [--only ID ...] [--base http://127.0.0.1:8765] [--force] [--workers 4]` screenshots them with Playwright (one Chromium, several pages at once) into `OUT_DIR/share/`, quantizes them with Pillow when installed (about 60 KB each), and skips images newer than both the database and the built site unless `--force`. `--only` takes `default`, field IDs and breakthrough IDs. Playwright is imported only by this command; the rest of `atlas` needs nothing beyond the standard library.

## Adding progress

```bash
python3 -m atlas.add https://arxiv.org/abs/2408.13687
python3 -m atlas.add <url> --breakthrough CSC-02   # also judge every milestone of CSC-02
python3 -m atlas.add <url> --no-commit            # write and rebuild, leave changes uncommitted
```

1. Saves the source into `atlas/data/added/sources/<sha256>.<ext>` (page plus any declared PDF, using the ingestion capture code). A URL already saved by the research reuses that copy. A Wayback save is requested; the archive copy is at `https://web.archive.org/web/<url>`.
2. Ranks every milestone against the source's opening text by IDF-weighted word overlap, in memory, and keeps the top 20 (plus all of `--breakthrough`'s milestones).
3. Makes one model call (the ingestion `format` model, strict JSON schema) that returns a row per milestone the source bears on: verdict `advances`/`meets`/`contradicts` and an exact quote. Criterion 0 means a step toward a candidate breakthrough as a whole that bears on no single milestone; the prompt asks for a specific milestone whenever one fits, and forbids `meets` with 0. Prompt, schema, logs and response are kept in `atlas/data/added/calls/`.
4. Writes the URL and saved-copy hash to `atlas/core/sources.jsonl`, merging copies by hash and keeping existing source metadata. Writes rows whose milestone (or, for criterion 0, breakthrough) was a candidate and whose quote is found in the saved copy to `atlas/core/progress.jsonl`, using stable milestone IDs, or `milestone: null` for criterion 0; rejects `meets` with criterion 0; prints the rest as rejected. Output says "whole breakthrough" for criterion-0 rows. Re-adding a URL replaces all its earlier judgement lines, including when the new result is empty.
5. Rebuilds the database from core, including saved-copy assets, then commits `atlas/core/` with the URL, model and call-record folder in the message. `--no-commit` skips Git while still writing core and rebuilding.

## Milestone labels

```bash
python3 -m atlas.labels SWE-01 CSC
python3 -m atlas.labels SWE --no-commit
```

Each ID selects one breakthrough; a field prefix selects its active breakthroughs. Overlapping
arguments are deduplicated. One Codex Sol (`gpt-6.1-sol`) call per breakthrough writes short pass-condition labels,
with three calls running at once by default (`--workers N`); `--missing` labels only breakthroughs this tool has not labelled before. Only milestone `label` strings change; all other file
bytes stay intact. Invalid answers leave that breakthrough untouched, while others continue.
Failures are printed and the command exits non-zero.

Prompts, schemas and raw CLI output are saved in `atlas/data/labels/<ID>-<UTC timestamp>/`.
After processing, the database is rebuilt once and successful breakthroughs are committed
together with the model and repository-relative call folders in the message. `--no-commit`
skips Git. The library function `atlas.labels.relabel(identifier, call=None, core=CORE)`
returns `(milestone id, old label, new label)` tuples without rebuilding or committing;
tests can supply a stub `call(prompt)` returning the parsed answer.

## Finding papers and the reader's version

```bash
python3 -m atlas.find NRL-17 ELE-01 --limit 4 --no-commit
python3 -m atlas.brief QUA-01 NRL-17 --no-commit
python3 -m atlas.pubmed                              # every PubMed cookie wall, no model calls
python3 -m atlas.find --thin --workers 3             # records citing at most one source
python3 -m atlas.brief --missing --workers 4
```

Both passes were piloted on eight breakthroughs (November 11, 2026) and then run across the atlas on November 12: every breakthrough has a reader's version, and the 281 that cited at most one source were topped up.

`atlas.find` makes one Codex Terra (`gpt-6.1-terra`) web-search call per breakthrough, asking for up to `--limit` primary sources that report a result and are not already cited. Each returned URL goes through `atlas.add` with the breakthrough forced and the paper's title, so it is saved, judged and quote-checked as above; rows for other breakthroughs are printed as "other breakthrough, not stored" and dropped. `--url URL` (repeatable, one breakthrough) skips the search and adds the given URLs. A URL that cannot be saved, whose saved copy has under 1,000 characters of text (a cookie wall such as PubMed's), or that is already cited is printed and skipped before any judge call. Calls (the search, one `add-N/` per judge call, and `reports.json`) are saved in `atlas/data/find/<ID>-<UTC timestamp>/`. `--thin` selects active breakthroughs citing at most one source; `--workers N` runs breakthroughs in parallel with every core write, rebuild (at most one per breakthrough) and commit under one lock; breakthroughs with a completed call record are skipped unless `--force`; failures are printed and the run continues; exhaustion stops new calls and keeps what is done; commits every 25 and at the end unless `--no-commit`; no Wayback requests in batch runs.

`atlas.brief` makes one Codex Sol (`gpt-6.1-sol`) call per breakthrough (`--workers N`, default 3), with the whole record and every source: the record's sources plus papers with judged rows, each with the passages citing it, its judged quotes and the opening of its saved copy (12,000 characters each, 80,000 in all; a copy under 1,000 characters, such as PubMed's cookie wall, counts as none). The answer is the record's `brief`: a plain-language title, what becomes possible, why it matters, one item per source (who, what they showed, an exact quote, why it is cited, what it does not establish), what has been shown, what is missing, one explanation per milestone, and what is uncertain. Every source with saved text must appear (others only when the record says what they report). Wrong milestone IDs, unknown, repeated, missing or reordered sources, wrong list counts (possible, why and shown 1 or 2; missing 2 to 4; uncertain 1 to 3), or text more than 10% over the prompt's stated limits rejects the answer; it is asked once more with every problem and its measured length. Each quote is checked against the saved copy's full text; one not found is stored as null with `checked: false`. Only `brief` and `models.brief` are added to the record file; every other byte stays. `brief.prompt` holds a short hash of the prompt; `--all` covers every active breakthrough and `--missing` those with no brief or one from another prompt; `--workers N` with serialised writes, continue on failure, stop on exhaustion, a commit every 50 and one rebuild at the end. Calls are saved in `atlas/data/brief/<ID>-<UTC timestamp>/attempt-N/`. The library function `atlas.brief.brief(identifier, call=None, core=CORE, path=DB)` writes one brief without rebuilding or committing; tests supply a stub `call(prompt)`.

Saved copies: `atlas.copies.choose` picks the copy read by `atlas.add.save` and the brief. The page itself, `alternative` and `manual` copies are trusted; a PDF linked from the page only with evidence it is the same work (named by the page's `citation_pdf_url`, under the page's own path or arXiv's PDF of an abstract page, or carrying the source's title in its opening) and never a supplement. Among trusted copies with at least 1,000 characters, the one with the most text is read. A PubMed page that captures as a cookie wall gets its abstract from NCBI E-utilities and, when named, its PMC article, kept as `alternative` copies (`Archive.pubmed` in `ingestion/sources.py`). `python3 -m atlas.pubmed [ID ...] [--no-commit]` does this for existing sources without a model call (all PubMed sources when no ID is given; resumable); `--list` counts, without fetching (105 of 193 on November 12).

The b file carries `brief` when the record has one, and lists papers that only have judged rows after the record's own sources.

## Breakthrough page entries

```bash
python3 -m atlas.page define BME-12            # the base entry; refuses one that exists
python3 -m atlas.page results BME-12           # incremental: judges only what is new
python3 -m atlas.page add PHY-02 URL [URL ...] # judge named sources, no search
python3 -m atlas.page revise BME-12 --note ".."   # proposal only; --apply applies it
python3 -m atlas.page check                    # validate stored pages (and hand edits)
python3 -m atlas.page define --missing --field AST --limit 1 --model gpt-6.1-sol --effort medium
atlas/run_pages.sh gpt-6.1-sol medium atlas/data/page/run.log --workers 3   # unattended
```

`atlas.page` writes the breakthrough page entry as the record's `page` key (last key; `models.page` = the writer; no other byte changes): a definition, why it is a goal, a completion test and milestones whose thresholds are set by outside bodies (with the body's own passage, checked against a saved copy), results judged against them by the config's `format` model, registry-filled references and a code-written log. An entry is a base improved over time: milestone ids are permanent, `revise --apply` applies proposed operations one by one, `results` judges only source/milestone pairs not yet judged against the current wording, and hand edits are checked by `check` and by `python3 -m atlas.core check`. The b file carries `page` (without its `judged` bookkeeping); `/draft/<ID>` shows it, while `/b/<ID>` still shows the reader's version. `page` is meant to supersede `brief` as the breakthrough page once the owner approves. Batch flags, the run log, failure counts, exit code 75 on provider exhaustion and the 25-entry commit cadence are described in `docs/data-reference.md` section 7. Sources are downloaded outside the capture archive's lock, over a copy holding only that source's entries, and merged into `captures.json` under the lock afterwards, so parallel runs do not wait on each other's downloads. When `define`'s answers cite a source the page itself never cites, that source is kept with the answer (`source`) instead of on the page, so the page is not rejected for an uncited reference. When `dates` replaces a completion date, references that only the old date cited are removed and the rest renumbered. Tests: `atlas/tests/test_page.py` (stubbed calls and network).

## Worklists of outside lists

```bash
python3 -m atlas.prizes fetch                  # every list; or name lists, or --wave 16
python3 -m atlas.prizes fetch --saved abel     # reuse the saved Wikipedia copy
python3 -m atlas.prizes sizes                  # entries per list
python3 -m atlas.prizes shortlist gap-map      # closest existing pages per entry, no model
python3 -m atlas.prizes place gap-map --field "Space Engineering"   # one model call per entry
python3 -m atlas.prizes placements gap-map    # print the placements made so far
python3 -m atlas.prizes apply gap-map --field "Space Engineering"   # after review: records and ledger
python3 -m atlas.prizes confirm gap-map --field "Space Engineering" # re-ask once the pages are written
python3 -m atlas.prizes state gap-map --field "Space Engineering"   # passage onto covering pages
python3 -m atlas.prizes check gap-map         # entries the ledger does not account for
```

`atlas.prizes` builds the worklists for the [outside-list coverage plan](../docs/plans/2026-11-27-prize-coverage-plan.md): prizes, challenges, agency programmes and goal lists, one JSON line per entry (the module's docstring lists the keys), in `atlas/data/prizes/` (not in git). Only `place` and `confirm` call a model (Codex Sol 6.2 at high effort; `--model`, `--effort`). The call's schema opens with `answers`, four questions it answers before it chooses an outcome (`PLACE_QUESTIONS`: the entry's end state, the nearest page's completion test, how the two differ, and whether an earlier entry has the same end state); the answers are kept with the placement. It writes nothing to `atlas/core/`: a placement (covered by a page, the same as an earlier entry, new, or not added) is a proposal kept in `placements/` for the owner to review. After that review, `apply` creates a record for each new entry (its page is then written by `atlas.page define`) and adds one row per entry to the ledger, the home field's `original_dispositions`, with the entry's own page as `url`; An entry left out is recorded as `not_added` on its home field (`home` in its placement, set at review). A list's entries can start a field of their own (`atlas.core.new_field`, decided by the owner; Climate and Atmospheric Science and Ecology started this way on December 2, 2026). `state` adds the entry's passage to the goal statements of a page that covers it, through `atlas.page`'s own revision checks, and skips an entry `confirm` found no longer fits unless the owner kept it there (`review.kept`). A page written after placement can be narrower than the title it was placed under, so `confirm` asks the placement call again about each entry the ledger records on a page, with that page shown in full; it writes nothing to the core, and `state` adds a passage to a new record's page only after its entry is confirmed. The order for a batch is place, review, apply, `atlas.page define` and `results`, confirm, state, check. Pages are written and judged by Sol 6.2 (the owner moved page writing off Astra on December 2, 2026, because Astra uses too much of the weekly limit): `atlas.page define ID --model gpt-6.2-sol --effort high --judge gpt-6.2-sol`, then `atlas.page results ID --model gpt-6.2-sol --effort high --judge gpt-6.2-sol`. None of these commits. The Nobel Prize API, the Gap Map dataset and the ARPA-E, ARPA-H and DARPA sites are read directly; a list whose body publishes no table is read from its English Wikipedia article, which serves only as an index, so those entries have `url: null` until the body's own page is found at placement. `shortlist` ranks existing pages by shared wording (`atlas.similar`) to narrow what a placement call is shown; a low score does not show that no page covers an entry. Tests: `atlas/tests/test_prizes.py` (no network).

## Data and integrity

`atlas/data/atlas.sqlite3` is generated locally and ignored by Git. Tables:

- `fields(id, name, color, boundaries, withheld)` holds navigation groups (one per field), with the colour fixed at import. `imported_from` remains in core field files and is unused by the database.
- `breakthroughs`: the core records of active breakthroughs (retired ones are left out), with each source URL expanded back to `{url, title, status, artifacts}` from `sources.jsonl`.
- `assets`: saved source copies found on this computer, and their hashes.
- `documents`: research, structured-record, and review provenance files inside the repository.
- `progress`: one row per source per milestone it bears on (breakthrough, criterion number, URL, saved-copy hash, source date, verdict `advances`/`meets`/`contradicts`, quote, model, date added). Each `current_state` paragraph's cited sources are derived with criterion and verdict left empty (`research:` IDs); each line of `atlas/core/progress.jsonl` becomes an `added:` row. A line with `milestone: null` is a step toward the whole breakthrough: criterion empty, verdict set, ID ending in `:0`. Milestone status is computed from milestone rows: `meets` → met, `advances` → in progress.

The database is a disposable view. Progress judgements are saved in `atlas/core/` and survive deleting and rebuilding the database.

Saved copies must match their hash at rebuild. Every subsequent download checks the bytes again. Downloads use attachment disposition and `nosniff`, including saved HTML, so source-page scripts are not executed as application content. The API never accepts arbitrary filesystem paths. Local paths in records are redacted from browser API responses.

The database references original private files rather than copying all source documents again. Keep the database and the referenced ingestion directories together when backing up or moving this prototype. The existing per-field backups remain the authoritative recovery copies for research. The app does not modify those files.

API:

- `GET /data/catalog.json`, `/data/search.json`, `/data/field/<ID>.json`, `/data/b/<ID>.json`
- `GET /api/assets/<SHA256>` — verified attachment download
- `GET /api/documents/<ID>:<provenance-kind>` — verified attachment download

No write/intake endpoints, authentication system, public redistribution, or hosted deployment are included in this first exploration prototype. A dated-progress submission flow and reviewed cross-field matching remain subsequent product work.

### Model responses

`atlas/responses/` keeps what every model call returned: `pages/<ID>.jsonl` for the page writers and judges (define, results, add, revise, date), `lists/<list>.jsonl` for placing and confirming outside-list entries. One line per call: `run`, `step`, `at`, `call`, `provider`, `model`, `effort`, and the parsed `response`. A call that returned nothing has `response: null` and `failure`, the refusal or error it printed. Prompts are left out: they hold the full text of the sources the judge read. The call folders themselves stay in the ignored `atlas/data/page/` and `atlas/data/prizes/calls/`.

This happens on its own. When `atlas.page` or `atlas.prizes` finishes a step, it rewrites the files of the breakthroughs and lists it made calls for. Every `atlas.core.commit` also commits `atlas/responses/` with `atlas/core/`. A run with `--no-commit` leaves the files written but uncommitted. A script that commits a record should add `atlas/responses/pages/<ID>.jsonl` beside `atlas/core/<FIELD>/<ID>.json`, as the page pools' `commit.sh` does.

`python3 -m atlas.calls` rebuilds every file from the call folders. Run it on this computer, where those folders are, after a run made outside these commands, or to check that nothing was missed.

## Validation

```bash
python3 -m unittest discover -s atlas/tests -v
python3 -m atlas.core check
(cd atlas/web && npm run build)
```

`test_core.py` covers importing into and checking `atlas/core/`; `test_atlas.py` covers the rebuild (identical tables after deleting and rebuilding, a check problem or changed copy leaving the old database in place, missing copies skipped), download allowlisting/integrity, progress (including whole-breakthrough steps), and the add pass; `test_site.py` covers the site data files (no order links, no claims file), the server and the export. `test_passes.py` covers `atlas.find` (including `--url` and dropped rows for other breakthroughs) and `atlas.brief` with stubbed calls, copy choice in `atlas.add.save`, `atlas.pubmed`, the `brief` check and the b file's `brief` and judged-only sources; `test_batch.py` covers whole-atlas runs (selection flags, resumability, lock-serialised writes and commits, stopping on exhaustion) and the copy rule; `ingestion/tests/test_pubmed.py` covers the PubMed fetch with a stubbed network.
