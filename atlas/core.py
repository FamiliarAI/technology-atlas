"""File-backed atlas records: python3 -m atlas.core {import,check}."""

import argparse
import json
import os
import subprocess
from datetime import datetime, timezone
from pathlib import Path

from . import store

ROOT = store.ROOT
CORE = ROOT / 'atlas/core'


class _Loaded(dict):
    """Keep file locations for checking, outside the persisted records."""


def replace_text(path, text):
    """Write text to path atomically, so a concurrent reader sees the old or the new file."""
    path = Path(path)
    temp = path.with_name(path.name + '.tmp')
    temp.write_text(text, encoding='utf-8')
    os.replace(temp, path)


def _json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    replace_text(path, json.dumps(value, indent=1, ensure_ascii=False) + '\n')


def _rows(path):
    return (
        [json.loads(line) for line in path.read_text(encoding='utf-8').splitlines() if line.strip()]
        if path.exists()
        else []
    )


def owner_locked(page):
    """True when the owner has set the page complete as an editorial decision
    (page.completed.by == 'owner'): no tool may change that page again."""
    return bool(page) and (page.get('completed') or {}).get('by') == 'owner'


def refuse_locked(identifier, old_page, new_page):
    if owner_locked(old_page) and new_page != old_page:
        raise ValueError(f'{identifier}: set complete by the owner; the page is not changed')


def write_breakthrough(item, core=CORE):
    prefix, identifier = item['field'], item['id']
    if any(
        not component or Path(component).name != component or component in ('.', '..')
        for component in (prefix, identifier)
    ):
        raise ValueError('Invalid field or breakthrough ID')
    path = Path(core) / prefix / (identifier + '.json')
    if path.exists():
        old = json.loads(path.read_text(encoding='utf-8'))
        refuse_locked(identifier, old.get('page'), item.get('page'))
    _json(path, item)


def write_sources(sources, core=CORE):
    core = Path(core)
    core.mkdir(parents=True, exist_ok=True)
    replace_text(
        core / 'sources.jsonl',
        ''.join(json.dumps(sources[url], ensure_ascii=False) + '\n' for url in sorted(sources)),
    )


def write_progress(rows, core=CORE):
    core = Path(core)
    core.mkdir(parents=True, exist_ok=True)
    replace_text(
        core / 'progress.jsonl', ''.join(json.dumps(row, ensure_ascii=False) + '\n' for row in rows)
    )


def commit(message):
    """Commit atlas/core and the model responses of this process's runs (atlas/responses), and
    nothing else; no change is not an error."""
    from atlas import calls

    calls.after_run()
    paths = ['atlas/core', 'atlas/responses']
    subprocess.run(['git', 'add', *paths], cwd=ROOT, check=True)
    if subprocess.run(['git', 'diff', '--cached', '--quiet', '--', *paths], cwd=ROOT).returncode:
        subprocess.run(['git', 'commit', '-m', message, '--', *paths], cwd=ROOT, check=True)


def load(core=CORE):
    core = Path(core)
    if not core.is_dir():
        raise ValueError('Core folder does not exist: ' + str(core))
    data = _Loaded(fields={}, breakthroughs={}, sources={}, progress=_rows(core / 'progress.jsonl'))
    data.folders = {}
    for path in sorted(core.glob('*/*.json')):
        value = json.loads(path.read_text(encoding='utf-8'))
        if path.name == 'field.json':
            data['fields'][path.parent.name] = value
        else:
            if path.stem in data['breakthroughs']:
                raise ValueError('Duplicate breakthrough file: ' + path.stem)
            data['breakthroughs'][path.stem] = value
            data.folders[path.stem] = path.parent.name
    for source in _rows(core / 'sources.jsonl'):
        if source['url'] in data['sources']:
            raise ValueError('Duplicate source URL: ' + source['url'])
        data['sources'][source['url']] = source
    return data


def _merge_source(sources, source):
    url = source['url']
    saved = sources.setdefault(
        url, {key: source.get(key, '') for key in ('url', 'title', 'status')}
    )
    copies = saved.setdefault('copies', [])
    known = {artifact['sha256'] for artifact in copies}
    for artifact in source.get('artifacts', []):
        if artifact['sha256'] not in known:
            copies.append(
                {
                    key: value
                    for key, value in artifact.items()
                    if key not in ('path', 'absolute_path')
                }
            )
            known.add(artifact['sha256'])


def next_color(prefix, core=CORE):
    """A colour no imported field uses. Existing fields are never recoloured.

    store.color steps round the hue circle by position; the new field takes the first
    position whose colour is still free, so the result does not depend on import order.
    """
    used = set()
    for path in Path(core).glob('*/field.json'):
        used.add(json.loads(path.read_text(encoding='utf-8')).get('color'))
    position = 0
    while store.color(prefix, position) in used and position < 1000:
        position += 1
    return store.color(prefix, position)


def import_field(folder, core=CORE, color=None):
    folder, core = Path(folder), Path(core)
    raw = (folder / 'final-innovations.json').read_bytes()
    value = json.loads(raw)
    prefix = value['field']['prefix']
    if prefix != folder.name:
        raise ValueError('Field ID mismatch')
    if (core / prefix).exists():
        raise FileExistsError('Field already imported: ' + prefix)
    items = value['innovations']
    ids = [identifier['id'] for identifier in items]
    if (
        not items
        or len(ids) != len(set(ids))
        or any(
            not identifier.startswith(prefix + '-') or Path(identifier).name != identifier
            for identifier in ids
        )
    ):
        raise ValueError('Invalid breakthrough IDs')
    for item in items:
        for key in [
            'concept',
            'significance',
            'missing_breakthrough',
            'current_state',
            'completion_criteria',
            'related_concepts',
        ]:
            if not isinstance(item.get(key), list) or not item[key]:
                raise ValueError('Missing final section: ' + key)
    sources = {source['url']: source for source in _rows(core / 'sources.jsonl')}
    for item in items:
        item.update(field=prefix, status='active')
        for criterion_number, criterion in enumerate(item['completion_criteria'], 1):
            text = criterion['text']
            opening = text.split(':', 1)[0].strip()
            criterion.update(
                id=f'm{criterion_number}',
                label=opening if len(opening) <= 80 else ' '.join(text.split()[:8]),
            )
        for source in item.get('sources', []):
            _merge_source(sources, source)
        item['sources'] = [source['url'] for source in item.get('sources', [])]
        item['provenance'] = {
            kind: os.path.relpath((ROOT / location).resolve(), ROOT)
            for kind, location in item.get('provenance', {}).items()
        }
    field = {
        'id': prefix,
        'name': value['field']['field'],
        'color': color if color is not None else next_color(prefix, core),
    }
    field.update(
        {
            key: metadata
            for key, metadata in value['field'].items()
            if key not in ('prefix', 'field')
        }
    )
    field.update(
        created_at=value.get('created_at'),
        imported_from={
            'run_hash': store.sha(raw),
            'imported_at': datetime.now(timezone.utc).isoformat(),
        },
        original_dispositions=value.get('original_dispositions', []),
        reconciliation_change_log=value.get('reconciliation_change_log', []),
        withheld=value.get('withheld', []),
    )
    _json(core / prefix / 'field.json', field)
    for item in items:
        write_breakthrough(item, core)
    write_sources(sources, core)
    if not (core / 'progress.jsonl').exists():
        write_progress([], core)


def _check_brief(identifier, item, sources):
    """The reader's version names the record's milestones in order and only known sources."""
    brief = item['brief']
    if not isinstance(brief, dict):
        return [f'Brief is not an object: {identifier}']
    problems = []
    milestones = [criterion.get('id') for criterion in item['completion_criteria']]
    if [milestone.get('id') for milestone in brief.get('milestones', [])] != milestones:
        problems.append(f'Brief milestones do not match the record: {identifier}')
    urls = [source.get('url') for source in brief.get('sources', [])]
    if len(urls) != len(set(urls)):
        problems.append(f'Duplicate brief source: {identifier}')
    for url in urls:
        if url not in sources:
            problems.append(f'Unknown brief source: {identifier}: {url}')
    return problems


def _check_page(identifier, item):
    """The breakthrough page entry passes atlas.page's structural check."""
    from .page import validate  # atlas.page imports this module

    page = item['page']
    if not isinstance(page, dict):
        return [f'Page is not an object: {identifier}']
    problems = [f'Page: {identifier}: {problem}' for problem in validate(page)]
    if page.get('id') != identifier:
        problems.append(f'Page id does not match the record: {identifier}')
    return problems


def check(data):
    problems = []
    fields = data['fields']
    items = data['breakthroughs']
    sources = data['sources']
    for prefix, field in fields.items():
        if field.get('id') != prefix:
            problems.append(f'Field ID does not match folder: {prefix}')
        # Field IDs are three capital letters (owner, November 14, 2026), so breakthrough IDs
        # read ABC-NN.
        if not (len(prefix) == 3 and prefix.isascii() and prefix.isalpha() and prefix.isupper()):
            problems.append(f'Field ID is not three capital letters: {prefix}')
    for identifier, item in items.items():
        if item.get('id') != identifier:
            problems.append(f'Breakthrough ID does not match file: {identifier}')
        prefix = item.get('field')
        if (
            prefix not in fields
            or not identifier.startswith(str(prefix) + '-')
            or getattr(data, 'folders', {}).get(identifier, prefix) != prefix
        ):
            problems.append(f'Breakthrough field mismatch: {identifier}')
        milestones = [criterion.get('id') for criterion in item['completion_criteria']]
        if None in milestones or len(milestones) != len(set(milestones)):
            problems.append(f'Missing or duplicate milestone ID: {identifier}')
        if 'merged_into' in item and item['merged_into'] not in items:
            problems.append(f'Unknown merged_into: {identifier} -> {item["merged_into"]}')
        for url in item.get('sources', []):
            if url not in sources:
                problems.append(f'Unknown source: {identifier}: {url}')
        if 'brief' in item:
            problems += _check_brief(identifier, item, sources)
        if 'page' in item:
            problems += _check_page(identifier, item)
        if 'review' in item:
            from .review import problems as review_problems  # atlas.review imports this module

            problems += review_problems(identifier, item['review'], items)
    for row_number, row in enumerate(data['progress'], 1):
        identifier = row.get('breakthrough')
        item = items.get(identifier)
        milestone = row.get('milestone')
        if item is None:
            problems.append(f'Unknown progress breakthrough: row {row_number}: {identifier}')
        elif 'milestone' not in row:
            problems.append(f'Missing progress milestone: row {row_number}')
        elif milestone is not None and milestone not in {
            criterion.get('id') for criterion in item['completion_criteria']
        }:
            problems.append(f'Unknown progress milestone: row {row_number}: {milestone}')
        if row.get('url') not in sources:
            problems.append(f'Unknown progress source: row {row_number}: {row.get("url")}')
        # milestone null: a step toward the breakthrough as a whole, which cannot meet it.
        verdicts = ('advances', 'contradicts')
        if milestone is not None:
            verdicts += ('meets',)
        if row.get('verdict') not in verdicts:
            problems.append(f'Invalid progress verdict: row {row_number}: {row.get("verdict")}')

    def paths(value, location):
        if isinstance(value, dict):
            for key, child in value.items():
                paths(child, location + '.' + key)
        elif isinstance(value, list):
            for row_number, child in enumerate(value):
                paths(child, location + f'[{row_number}]')
        elif isinstance(value, str) and value.startswith(('/Users/', '/private/')):
            problems.append('Absolute path: ' + location)

    paths(data, 'core')
    return problems


SECTION_KEYS = (
    'concept',
    'significance',
    'missing_breakthrough',
    'current_state',
    'completion_criteria',
    'related_concepts',
    'unresolved_issues',
)


def new_field(prefix, name, scope, reason, core=CORE):
    """Start an empty field, to hold breakthroughs placed from an outside list.

    The 66 imported fields come from the research pipeline (runbook). A field started here
    has no researched breakthroughs of its own (owner, 2 December 2026: Climate and
    Atmospheric Science and Ecology start with the Gap Map's entries); the pipeline can
    research it later. `imported_from` records who started it and why.
    """
    core = Path(core)
    if not (len(prefix) == 3 and prefix.isascii() and prefix.isalpha() and prefix.isupper()):
        raise ValueError(f'Field ID is not three capital letters: {prefix}')
    if (core / prefix).exists():
        raise FileExistsError('Field already exists: ' + prefix)
    name = ' '.join(name.split())
    if any(field['name'].lower() == name.lower() for field in load(core)['fields'].values()):
        raise ValueError(f'A field is already named {name}')
    now = datetime.now(timezone.utc)
    field = {
        'id': prefix,
        'name': name,
        'color': next_color(prefix, core),
        'as_of': now.date().isoformat(),
        'boundaries': ' '.join(scope.split()),
        'created_at': now.isoformat(),
        'imported_from': {
            'started_by_hand': ' '.join(reason.split()),
            'imported_at': now.isoformat(),
        },
        'original_dispositions': [],
        'reconciliation_change_log': [],
    }
    (core / prefix).mkdir(parents=True)
    _json(core / prefix / 'field.json', field)
    return prefix


def new_breakthrough(prefix, title, note='', sources=(), reason='', core=CORE):
    """Add one breakthrough to an existing field, with the next free ID, and return it.

    The record holds only what the person adding it knows: the title, and a note with the
    sources they point to as its concept. The research is done by the page pass
    (python3 -m atlas.page define ID), which searches for itself; the other sections stay
    empty. IDs are never reused, so the next ID follows the highest ever given in the field.
    """
    data = load(core)
    if prefix not in data['fields']:
        raise ValueError(f'No field {prefix}; see new_field, or the runbook for a researched one')
    title = ' '.join(title.split())
    if not title:
        raise ValueError('A title is needed')
    for identifier, item in data['breakthroughs'].items():
        if item['field'] == prefix and item['title'].lower() == title.lower():
            raise ValueError(f'{identifier} already has this title')
    numbers = [
        int(identifier.rsplit('-', 1)[1])
        for identifier in data['breakthroughs']
        if identifier.startswith(prefix + '-') and identifier.rsplit('-', 1)[1].isdigit()
    ]
    identifier = f'{prefix}-{max(numbers, default=0) + 1:02d}'
    text = ' '.join(note.split())
    if sources:
        text = (text + ' ' if text else '') + 'Sources given: ' + ' ; '.join(sources) + '.'
    item = {
        'id': identifier,
        'title': title,
        **{key: [] for key in SECTION_KEYS},
        'change_log': [
            {
                'change': f'Added by hand to {prefix} on '
                f'{datetime.now(timezone.utc).date().isoformat()}.',
                'reason': ' '.join(reason.split()) or 'Named by the owner.',
            }
        ],
        'models': {},
        'sources': [],
        'provenance': {},
        'field': prefix,
        'status': 'active',
    }
    if text:
        item['concept'] = [{'text': text, 'source_urls': list(sources)}]
    write_breakthrough(item, core)
    return identifier


def main(argv=None, core=CORE):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('command', choices=['import', 'check', 'new'])
    parser.add_argument('field', nargs='?', help='new: the field ID, such as MAT')
    parser.add_argument('title', nargs='?', help='new: the breakthrough title')
    parser.add_argument('--note', default='', help='new: what it is, in a sentence or two')
    parser.add_argument('--source', action='append', default=[], help='new: a URL (repeatable)')
    parser.add_argument('--reason', default='', help='new: why it is added')
    parser.add_argument('--no-commit', action='store_true')
    args = parser.parse_args(argv)
    if args.command == 'new':
        if not (args.field and args.title):
            parser.error('new needs FIELD and TITLE')
        try:
            identifier = new_breakthrough(
                args.field, args.title, args.note, args.source, args.reason, core
            )
        except ValueError as error:
            print(error)
            return 1
        problems = check(load(core))
        if problems:
            (Path(core) / args.field / f'{identifier}.json').unlink()
            print('Not added; the check failed:\n' + '\n'.join(problems))
            return 1
        if not args.no_commit:
            commit(
                f'Add {identifier}: {args.title}\n\n'
                'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>'
            )
        print(f'{identifier}: added. Next: python3 -m atlas.page define {identifier}')
        return 0
    try:
        if args.command == 'import':
            roots = store.completed_fields()
            imported = []
            for prefix in sorted(roots):
                if not (Path(core) / prefix).exists():
                    import_field(roots[prefix], core)
                    imported.append(prefix)
            print('Imported:', ', '.join(imported) or 'already current')
        else:
            problems = check(load(core))
            for problem in problems:
                print(problem)
            return int(bool(problems))
    except (OSError, ValueError) as error:
        print(error)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
