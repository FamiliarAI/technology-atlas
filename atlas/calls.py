"""Keep the models' answers in the repository: what each page writer, judge and placement call
returned, without the prompts (those hold the full text of the sources read).

    python3 -m atlas.calls

Reads the call folders the runs leave in atlas/data/page/ (one per page step) and
atlas/data/prizes/calls/ (one per placement or confirm call), and rewrites
atlas/responses/pages/<ID>.jsonl and atlas/responses/lists/<list>.jsonl. Each line is one call:
its run, step, time, model and parsed response; a call that returned nothing has
`response: null` and the last line it printed as `failure`.
"""

import json
import re
import sys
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


def collect(page=PAGE, calls=CALLS, names=None):
    """{'pages/<ID>.jsonl': [rows], 'lists/<list>.jsonl': [rows]}."""
    out = {}
    for run in sorted(page.iterdir()) if page.exists() else []:
        found = PAGE_RUN.match(run.name)
        if not run.is_dir() or not found:
            continue
        identifier, step = found.groups()
        for folder in calls_in(run):
            out.setdefault(f'pages/{identifier}.jsonl', []).append(line(run, folder, step or 'run'))
    names = list_names() if names is None else names
    for run in sorted(calls.iterdir()) if calls.exists() else []:
        if not run.is_dir() or not stamp(run.name):
            continue
        key = STAMP.sub('', run.name)
        for folder in calls_in(run):
            row = line(run, folder, 'place', {'key': key})
            out.setdefault(f'lists/{list_of(folder, names)}.jsonl', []).append(row)
    for rows in out.values():
        rows.sort(key=lambda row: (row['at'] or '', row['run']))
    return out


def write(out, folder=OUT):
    """Write every file and remove the ones no longer produced. Returns (files, calls, bytes)."""
    written, size = set(), 0
    for name, rows in out.items():
        path = folder / name
        path.parent.mkdir(parents=True, exist_ok=True)
        text = ''.join(json.dumps(row, ensure_ascii=False) + '\n' for row in rows)
        if not path.exists() or path.read_text(encoding='utf-8') != text:
            path.write_text(text, encoding='utf-8')
        written.add(path)
        size += len(text.encode('utf-8'))
    for path in folder.rglob('*.jsonl') if folder.exists() else []:
        if path not in written:
            path.unlink()
    return len(written), sum(len(rows) for rows in out.values()), size


def main(argv=None):
    files, calls, size = write(collect())
    print(f'{calls} calls in {files} files, {size / 1e6:.1f} MB, in {OUT.relative_to(ROOT.parent)}')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
