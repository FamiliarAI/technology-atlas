"""Keep the models' answers in the repository: what each page writer, judge and placement call
returned, without the prompts (those hold the full text of the sources read).

    python3 -m atlas.calls

Reads the call folders the runs leave in atlas/data/page/ (one per page step) and
atlas/data/prizes/calls/ (one per placement or confirm call), and rewrites
atlas/responses/pages/<ID>.jsonl and atlas/responses/lists/<list>.jsonl. Each line is one call:
its run, step, time, model and parsed response; a call that returned nothing has
`response: null` and the last line it printed as `failure`.

atlas.page and atlas.prizes call `after_run` when they finish, and atlas.core.commit before it
commits, so each run brings the files of the breakthroughs and lists it touched up to date and
commits them with the records. A run with --no-commit leaves them for whoever commits the
record: commit atlas/responses/pages/<ID>.jsonl with atlas/core/<FIELD>/<ID>.json.
"""

import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PAGE = ROOT / 'data' / 'page'
CALLS = ROOT / 'data' / 'prizes' / 'calls'
OUT = ROOT / 'responses'
STAMP = re.compile(r'-(\d{8})T(\d{6})\d*Z$')
PAGE_RUN = re.compile(r'^([A-Z]{3}-\d+)(?:-([a-z][a-z-]*))?-\d{8}T\d+Z$')
FAILURE = 300


def stamp(name):
    """'MAS-30-results-20261203T015133449537Z' -> '2026-12-03T01:51:33Z'."""
    found = STAMP.search(name)
    if not found:
        return None
    day, time = found.groups()
    return f'{day[:4]}-{day[4:6]}-{day[6:]}T{time[:2]}:{time[2:4]}:{time[4:]}Z'


def read_json(path):
    try:
        return json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return None


def failure(folder):
    """The last thing a call printed when it returned no response: Claude's result line or
    Codex's failed-turn message, else the last line of stderr."""
    for line in reversed(_lines(folder / 'stdout.log')):
        if '"type":"result"' in line or '"type":"turn.failed"' in line:
            event = read_json_text(line) or {}
            result = event.get('result') or (event.get('error') or {}).get('message')
            if result:
                return result.strip()[:FAILURE]
    lines = [line for line in _lines(folder / 'stderr.log') if line.strip()]
    return lines[-1].strip()[:FAILURE] if lines else None


def read_json_text(text):
    try:
        return json.loads(text)
    except ValueError:
        return None


def _lines(path):
    try:
        return path.read_text(encoding='utf-8', errors='replace').splitlines()
    except OSError:
        return []


def calls_in(run):
    """Every call folder under one run folder (a folder holding model.json), in name order."""
    found = [p.parent for p in run.rglob('model.json')]
    return sorted(
        found, key=lambda p: [int(t) if t.isdigit() else t for t in re.split(r'(\d+)', str(p))]
    )


def line(run, folder, step, extra=None):
    model = read_json(folder / 'model.json') or {}
    response = read_json(folder / 'response.json')
    row = {'run': run.name, 'step': step, 'at': stamp(run.name)}
    row.update(extra or {})
    row['call'] = folder.relative_to(run).as_posix() if folder != run else '.'
    row.update({k: v for k, v in model.items() if k in ('provider', 'model', 'effort')})
    row['response'] = response
    if response is None:
        row['failure'] = failure(folder)
    return row


def list_names():
    """Each outside list's name as its prompts give it -> its key, longest name first."""
    from atlas import prizes

    names = {spec['name']: key for key, spec in prizes.LISTS.items() if spec.get('name')}
    return sorted(names.items(), key=lambda item: -len(item[0]))


def list_of(folder, names):
    text = _lines(folder / 'prompt.md')
    for n, line_ in enumerate(text):
        if line_.strip() == 'THE LIST' and n + 1 < len(text):
            for name, key in names:
                if text[n + 1].startswith(name):
                    return key
    return 'other'


def page_runs(page, identifiers=None, since=None):
    """(run folder, ID, step) for the page runs, only these IDs or only runs started since."""
    found = []
    for run in sorted(page.iterdir()) if page.exists() else []:
        match = PAGE_RUN.match(run.name)
        if not run.is_dir() or not match:
            continue
        if identifiers is not None and match.group(1) not in identifiers:
            continue
        if since is not None and (stamp(run.name) or '') < since:
            continue
        found.append((run, match.group(1), match.group(2) or 'run'))
    return found


def collect_pages(page=PAGE, identifiers=None):
    """{'pages/<ID>.jsonl': [rows]} for every ID, or only these."""
    out = {}
    for run, identifier, step in page_runs(page, identifiers):
        for folder in calls_in(run):
            out.setdefault(f'pages/{identifier}.jsonl', []).append(line(run, folder, step))
    return _ordered(out)


def collect_lists(calls=CALLS, names=None):
    """{'lists/<list>.jsonl': [rows]}, the list read from each call's prompt."""
    out = {}
    names = list_names() if names is None else names
    for run in sorted(calls.iterdir()) if calls.exists() else []:
        if not run.is_dir() or not stamp(run.name):
            continue
        key = STAMP.sub('', run.name)
        for folder in calls_in(run):
            row = line(run, folder, 'place', {'key': key})
            out.setdefault(f'lists/{list_of(folder, names)}.jsonl', []).append(row)
    return _ordered(out)


def _ordered(out):
    for rows in out.values():
        rows.sort(key=lambda row: (row['at'] or '', row['run']))
    return out


def collect(page=PAGE, calls=CALLS, names=None):
    """{'pages/<ID>.jsonl': [rows], 'lists/<list>.jsonl': [rows]}."""
    return {**collect_pages(page), **collect_lists(calls, names)}


def write(out, folder=OUT, prune=('pages', 'lists')):
    """Write every file; remove files no longer produced from the `prune` subfolders.
    Returns (files, calls, bytes)."""
    written, size = set(), 0
    for name, rows in out.items():
        path = folder / name
        path.parent.mkdir(parents=True, exist_ok=True)
        text = ''.join(json.dumps(row, ensure_ascii=False) + '\n' for row in rows)
        if not path.exists() or path.read_text(encoding='utf-8') != text:
            path.write_text(text, encoding='utf-8')
        written.add(path)
        size += len(text.encode('utf-8'))
    for sub in prune:
        for path in (folder / sub).glob('*.jsonl') if (folder / sub).exists() else []:
            if path not in written:
                path.unlink()
    return len(written), sum(len(rows) for rows in out.values()), size


def now():
    return datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


# When this process started: every call folder made since belongs to its runs.
STARTED = now()


def after_run(since=None, page=PAGE, calls=CALLS, out=OUT, names=None):
    """Bring atlas/responses up to date with the calls made since `since` (default: since this
    process started): the
    file of each breakthrough a page run touched, and the list files when placement calls were
    made. Called when atlas.page and atlas.prizes finish; never raises. Returns what it
    rewrote."""
    since = since or STARTED
    try:
        identifiers = {identifier for _, identifier, _ in page_runs(page, since=since)}
        done = sorted(f'pages/{i}.jsonl' for i in identifiers)
        if identifiers:
            write(collect_pages(page, identifiers), out, prune=())
        placed = calls.exists() and any(
            (stamp(run.name) or '') >= since for run in calls.iterdir() if run.is_dir()
        )
        if placed:
            lists = collect_lists(calls, names)
            write(lists, out, prune=('lists',))
            done += sorted(lists)
        return done
    except Exception as error:  # noqa: BLE001 - keeping responses must never fail a run
        print(f'atlas.calls: responses not updated: {type(error).__name__}: {error}', flush=True)
        return []


def main(argv=None):
    files, calls, size = write(collect())
    print(f'{calls} calls in {files} files, {size / 1e6:.1f} MB, in {OUT.relative_to(ROOT.parent)}')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
