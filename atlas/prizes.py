"""Worklists of the outside lists the atlas is checked against: python3 -m atlas.prizes STEP.

  fetch [LIST ...]   read each list from where it is published and write its worklist
  sizes              print how many entries each worklist holds
  shortlist LIST     for each entry, the existing pages that share most of its wording
  place LIST         one model call per entry: which page covers it, or that it is new
  placements LIST    print the placements made so far
  apply LIST         act on reviewed placements: new records and the ledger
  confirm LIST       ask the placement call again once the pages are written; a proposal
  state LIST         add the list's passage to the goal statements of each covering page
  check LIST         print the entries of a list that the ledger does not yet account for

The lists are prizes, challenges, funded programmes, published targets and goal lists (see
docs/plans/2026-11-27-prize-coverage-plan.md). A worklist has one JSON line per entry:

  list      the list's ID here, such as nobel-physics
  key       the entry's own key within the list; with `list` it never changes
  year      the year of the award, challenge or programme, or null
  title     the entry in the body's words: a citation, a problem, a programme, a capability
  text      a longer statement by the body, or ''
  people    who was honoured, for an honour; otherwise []
  url       the body's own page for the entry, or null when only the index is known
  index     the page or data file the entry was read from
  edition   the version or date of that index, when it states one
  extra     anything else the list gives (the gap a capability closes, its resource links)

Worklists, shortlists and placements are working data in atlas/data/prizes/ and are not in
git. Only `place` calls a model, and a placement is a proposal for the owner to review. Only
`apply` writes to atlas/core/, after that review: it creates a record for each new entry (the
page is then written by python3 -m atlas.page define ID) and adds one row per entry to the
ledger, the `original_dispositions` of the home field, with the entry's own page as `url`.
"""

import argparse
import fcntl
import html as markup
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone
from html.parser import HTMLParser
from pathlib import Path

from ingestion.providers import Models

from . import calls as responses
from . import core as records
from . import similar
from .store import CONFIG

OUT = Path(__file__).parent / 'data' / 'prizes'
UA = 'technology-atlas-worklist/1.0 (python-urllib)'
VOID = frozenset('area base br col embed hr img input link meta source track wbr'.split())


def squeeze(text):
    return ' '.join((text or '').split())


def get(url, tries=3):
    """The body of a URL as text."""
    request = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': '*/*'})
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return response.read().decode('utf-8', 'replace')
        except OSError as error:
            if attempt == tries - 1:
                raise
            # 429 is a rate limit: wait as long as the site asks, or half a minute.
            busy = getattr(error, 'code', None) == 429
            asked = error.headers.get('Retry-After', '') if busy else ''
            time.sleep(
                min(int(asked), 120) if asked.isdigit() else 30 if busy else 2 * (attempt + 1)
            )


def plain(text):
    """Marked-up text as plain text."""
    return squeeze(markup.unescape(re.sub(r'<[^>]+>', ' ', text or '')))


def entry(key, title, **more):
    row = {
        'key': str(key),
        'year': None,
        'title': squeeze(title),
        'text': '',
        'people': [],
        'url': None,
        'edition': None,
        'extra': {},
    }
    row.update(more)
    return row


# The Nobel Prize API.

NOBEL = 'https://api.nobelprize.org/2.1/nobelPrizes?limit=1000&nobelPrizeCategory='
NOBEL_PAGE = {
    'phy': 'physics',
    'che': 'chemistry',
    'med': 'medicine',
    'eco': 'economic-sciences',
}


def nobel_entries(data, category):
    """One entry per distinct citation: laureates who share a citation are one entry, and a
    prize divided between different work is one entry for each."""
    rows = []
    for prize in sorted(data['nobelPrizes'], key=lambda prize: prize['awardYear']):
        year = int(prize['awardYear'])
        cited = {}
        for laureate in prize.get('laureates', []):
            citation = squeeze(laureate.get('motivation', {}).get('en'))
            name = laureate.get('knownName') or laureate.get('orgName') or {}
            cited.setdefault(citation, []).append(squeeze(name.get('en')))
        for number, (citation, people) in enumerate(cited.items(), 1):
            rows.append(
                entry(
                    f'{year}/{number}',
                    citation,
                    year=year,
                    people=people,
                    text=squeeze(prize.get('topMotivation', {}).get('en')),
                    url=f'https://www.nobelprize.org/prizes/{NOBEL_PAGE[category]}/{year}/summary/',
                )
            )
    return rows


def nobel(category):
    return nobel_entries(json.loads(get(NOBEL + category)), category)


# Convergent Research's Gap Map. The entry is the foundational capability (decision 13).

GAP_MAP = 'https://www.gap-map.org/data/gapmap-data.json'


def gap_map_entries(data):
    resources = {resource['id']: resource for resource in data['resources']}
    gaps_of = {}
    for gap in data['gaps']:
        for capability in gap['foundationalCapabilities']:
            gaps_of.setdefault(capability, []).append(gap)
    meta = data.get('metadata', {})
    edition = f'{meta.get("version")} ({str(meta.get("exportDate"))[:10]})'
    rows = []
    for capability in data['capabilities']:
        rows.append(
            entry(
                capability['slug'],
                capability['name'],
                text=squeeze(capability.get('description')),
                url='https://www.gap-map.org/capabilities/' + capability['slug'],
                edition=edition,
                extra={
                    'gaps': [
                        {
                            'name': squeeze(gap['name']),
                            'field': gap['field']['name'],
                            'description': squeeze(gap.get('description')),
                            'url': 'https://www.gap-map.org/gaps/' + gap['slug'],
                            'tags': gap.get('tags', []),
                        }
                        for gap in gaps_of.get(capability['id'], [])
                    ],
                    'tags': capability.get('tags', []),
                    'resources': [
                        {
                            'title': squeeze(resources[key]['title']),
                            'url': resources[key]['url'],
                            'types': resources[key]['types'],
                        }
                        for key in capability['resources']
                        if key in resources
                    ],
                },
            )
        )
    return rows


def gap_map():
    return gap_map_entries(json.loads(get(GAP_MAP)))


# Tables in a web page, for lists published as a table.


class Tables(HTMLParser):
    """Every table of a page that is not inside another table, as rows of cell texts. A cell
    that spans rows or columns is repeated in each place it covers. Footnote marks and hidden
    sort keys are left out."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.tables = []
        self.depth = 0
        self.hidden = 0
        self.heading = ''
        self.in_heading = False
        self.in_caption = False
        self.cells = None
        self.cell = None
        self.spans = {}

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if self.hidden:
            self.hidden += tag not in VOID
            return
        style = (attrs.get('style') or '').replace(' ', '')
        classes = (attrs.get('class') or '').split()
        if tag == 'style' or 'display:none' in style or 'reference' in classes:
            self.hidden = 1
        elif tag == 'table':
            self.depth += 1
            if self.depth == 1:
                self.tables.append(
                    {'heading': self.heading, 'caption': '', 'header': [], 'rows': []}
                )
                self.spans = {}
        elif tag in ('h2', 'h3', 'h4') and not self.depth:
            self.heading = ''
            self.in_heading = True
        elif self.depth != 1:
            if self.cell is not None and tag in ('br', 'li', 'p', 'div'):
                self.cell['text'].append(' ')
        elif tag == 'caption':
            self.in_caption = True
        elif tag == 'tr':
            self.close_row()
            self.cells = []
        elif tag in ('td', 'th'):
            self.close_cell()
            if self.cells is None:
                self.cells = []
            self.cell = {
                'text': [],
                'links': [],
                'head': tag == 'th',
                'rows': span(attrs.get('rowspan')),
                'columns': span(attrs.get('colspan')),
            }
        elif self.cell is not None:
            if tag in ('br', 'li', 'p', 'div'):
                self.cell['text'].append(' ')
            if tag == 'a' and attrs.get('href'):
                self.cell['links'].append(attrs['href'])

    def handle_endtag(self, tag):
        if self.hidden:
            self.hidden -= 1
        elif tag in ('h2', 'h3', 'h4'):
            self.in_heading = False
        elif tag == 'table' and self.depth:
            if self.depth == 1:
                self.close_row()
            self.depth -= 1
        elif self.depth != 1:
            return
        elif tag == 'caption':
            self.in_caption = False
        elif tag in ('td', 'th'):
            self.close_cell()
        elif tag == 'tr':
            self.close_row()

    def handle_data(self, data):
        if self.hidden:
            return
        if self.in_heading:
            self.heading = squeeze(self.heading + data)
        elif self.in_caption and self.depth == 1:
            self.tables[-1]['caption'] = squeeze(self.tables[-1]['caption'] + data)
        elif self.cell is not None and self.depth:
            self.cell['text'].append(data)

    def close_cell(self):
        if self.cell is not None:
            self.cell['text'] = squeeze(''.join(self.cell['text']))
            self.cells.append(self.cell)
            self.cell = None

    def close_row(self):
        self.close_cell()
        if self.cells is None:
            return
        cells, self.cells = self.cells, None
        if not cells:
            return
        row, links, column = [], [], 0
        waiting = list(cells)
        while waiting or column in self.spans:
            if column in self.spans:
                left, text, link = self.spans[column]
                row.append(text)
                links.append(link)
                if left == 1:
                    del self.spans[column]
                else:
                    self.spans[column] = (left - 1, text, link)
                column += 1
                continue
            cell = waiting.pop(0)
            for _ in range(cell['columns']):
                row.append(cell['text'])
                links.append(cell['links'])
                if cell['rows'] > 1:
                    self.spans[column] = (cell['rows'] - 1, cell['text'], cell['links'])
                column += 1
        table = self.tables[-1]
        if all(cell['head'] for cell in cells):
            if not table['header'] and not table['rows']:
                table['header'] = row
        else:
            table['rows'].append({'cells': row, 'links': links})


def span(value):
    digits = re.match(r'\d+', value or '')
    return max(1, min(int(digits.group()), 500)) if digits else 1


def tables(html):
    parser = Tables()
    parser.feed(html)
    parser.close()
    return parser.tables


class Items(HTMLParser):
    """Every list item of a page that is outside a table, with the heading it stands under and
    the links in it. An item that holds a further list is given without that list's text."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.items = []
        self.headings = []
        self.hidden = 0
        self.tables = 0
        self.heading = ''
        self.in_heading = False
        self.open = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if self.hidden:
            self.hidden += tag not in VOID
            return
        style = (attrs.get('style') or '').replace(' ', '')
        classes = (attrs.get('class') or '').split()
        if tag == 'style' or 'display:none' in style or 'reference' in classes:
            self.hidden = 1
        elif tag == 'table':
            self.tables += 1
        elif self.tables:
            return
        elif tag in ('h2', 'h3', 'h4'):
            self.heading = ''
            self.in_heading = True
        elif tag == 'li':
            self.open.append({'heading': self.heading, 'text': [], 'links': []})
        elif self.open:
            if tag == 'br':
                self.open[-1]['text'].append(' ')
            if tag == 'a' and attrs.get('href'):
                self.open[-1]['links'].append(attrs['href'])

    def handle_endtag(self, tag):
        if self.hidden:
            self.hidden -= 1
        elif tag == 'table' and self.tables:
            self.tables -= 1
        elif self.tables:
            return
        elif tag in ('h2', 'h3', 'h4'):
            self.in_heading = False
            self.headings.append((int(tag[1]), self.heading))
        elif tag == 'li' and self.open:
            item = self.open.pop()
            item['text'] = squeeze(''.join(item['text']))
            if item['text']:
                self.items.append(item)

    def handle_data(self, data):
        if self.hidden or self.tables:
            return
        if self.in_heading:
            self.heading = squeeze(self.heading + data)
        elif self.open:
            self.open[-1]['text'].append(data)


def items(html):
    parser = Items()
    parser.feed(html)
    parser.close()
    return parser.items


def headings(html):
    """Each heading of a page as (level, text, the headings above it)."""
    parser = Items()
    parser.feed(html)
    parser.close()
    above, found = {}, []
    for level, text in parser.headings:
        above = {depth: name for depth, name in above.items() if depth < level}
        found.append((level, text, list(above.values())))
        above[level] = text
    return found


def column(header, name):
    """The position of the last column whose heading contains `name`, ignoring case; a
    heading that spans two columns names the second, which holds the text and not the
    portrait. A number is a position, counted from the end when negative."""
    if isinstance(name, int):
        return name % len(header) if header and -len(header) <= name < len(header) else None
    for position in range(len(header) - 1, -1, -1):
        if name.lower() in header[position].lower():
            return position
    return None


WIKIPEDIA = (
    'https://en.wikipedia.org/w/api.php?action=parse&prop=text&format=json&formatversion=2'
    '&redirects=1&page='
)

# Wikipedia refuses a burst of requests from one reader, so each one waits first.
WIKIPEDIA_PAUSE = 6
# Set by `fetch --saved`: read the copy kept from the last fetch instead of asking again.
SAVED = False


def wikipedia(page, out=None):
    """The rendered text of an English Wikipedia article. Wikipedia is used only as an index of
    a list whose body publishes no table of its own; the entry's `url` stays null until the
    body's own page is found at placement. The text is kept beside the worklists, and read
    from there instead when SAVED is set."""
    copy = Path(out or OUT) / 'raw' / (page.replace(' ', '_').replace('/', '_') + '.html')
    if SAVED and copy.exists():
        return copy.read_text(encoding='utf-8')
    time.sleep(WIKIPEDIA_PAUSE)
    address = WIKIPEDIA + urllib.parse.quote(page.replace(' ', '_'))
    text = json.loads(get(address))['parse']['text']
    copy.parent.mkdir(parents=True, exist_ok=True)
    copy.write_text(text, encoding='utf-8')
    return text


YEAR = re.compile(r'\b(1[5-9]\d\d|20\d\d)\b')
DATED = re.compile(r'^(?P<year>\d{4})(?:\s?[–-]\s?\d{2,4})?\s*[–:-]\s*(?P<title>.+)$')
PLAIN = re.compile(r'^(?P<title>.+)$')
NONE = re.compile(r'^(no award|not awarded|none)\b', re.I)
NAMES = re.compile(r'^(?P<year>\d{4})\s+(?P<people>.+)$')


def under(heading, wanted):
    """Whether a heading is one of those wanted: a text it contains, or a pattern it matches."""
    if not wanted:
        return True
    return any(
        test.search(heading) if isinstance(test, re.Pattern) else test.lower() in heading.lower()
        for test in wanted
    )


def numbered(rows):
    """Give each entry without a key one made of its year and its place within that year."""
    seen = {}
    for row in rows:
        if not row['key']:
            stem = str(row['year'] or 'undated')
            seen[stem] = seen.get(stem, 0) + 1
            row['key'] = f'{stem}/{seen[stem]}'
    return rows


def table_entries(
    html, title=None, year=None, people=None, text=None, key=None, below=None, label=None
):
    """Entries from every table of a page whose header has the named columns and, when
    `below` is given, that stands under one of those headings. Rows that share a year and
    title (one award to several people), or a key, become one entry. With no title column
    the table gives names without a citation: the title is `label` and the year, and the
    citation is found on the body's own page at placement."""
    found = {}
    for table in tables(html):
        header = table['header']
        if not under(table['heading'], below):
            continue
        named = (('title', title), ('year', year), ('people', people), ('text', text), ('key', key))
        places = {role: column(header, name) for role, name in named if name is not None}
        if any(place is None for place in places.values()):
            continue
        for row in table['rows']:
            cells = row['cells']
            if len(cells) < len(header) or len(set(cells)) == 1:
                continue
            got = {role: cells[place] for role, place in places.items()}
            digits = YEAR.search(got.get('year', ''))
            when = int(digits.group()) if digits else None
            name = got['title'].strip('"“”') if title is not None else f'{label} {when}'
            if not name or name == '—' or NONE.match(name) or NONE.match(got.get('people', '')):
                continue
            mark = got.get('key') or (when, name.lower())
            item = found.setdefault(
                mark,
                entry(
                    got.get('key', ''),
                    name,
                    year=when,
                    text=got.get('text', ''),
                    extra={} if title is not None else {'citation_missing': True},
                ),
            )
            person = got.get('people', '')
            if person and person not in item['people']:
                item['people'].append(person)
    return numbered(list(found.values()))


def item_entries(html, below=None, pattern=DATED, label=None):
    """Entries from the list items of a page that stand under one of the `below` headings and
    match the pattern. Its `year` and `title` groups fill the entry. With a `people` group
    and no title, the list gives names without a citation: the title is `label` and the
    year, and the citation is found on the body's own page at placement."""
    rows = []
    for item in items(html):
        match = pattern.match(item['text'])
        if not match or not under(item['heading'], below):
            continue
        got = match.groupdict()
        if NONE.match(got.get('people') or got.get('title') or ''):
            continue
        when = int(got['year']) if got.get('year') else None
        people = [
            squeeze(name)
            for name in re.split(r',\s*(?:and\s+)?|\s+and\s+', got.get('people') or '')
        ]
        rows.append(
            entry(
                '',
                got.get('title') or f'{label} {when}',
                year=when,
                people=[name for name in people if name],
                extra={'section': item['heading'], 'citation_missing': True}
                if 'title' not in got
                else {'section': item['heading']},
            )
        )
    return numbered(rows)


def heading_entries(html, below, pattern=PLAIN):
    """Entries from the headings that stand directly under one of the `below` headings."""
    rows = []
    for _, text, above in headings(html):
        match = pattern.match(text)
        if match and above and under(above[-1], below):
            got = match.groupdict()
            when = int(got['year']) if got.get('year') else None
            rows.append(entry('', got['title'], year=when, extra={'section': above[-1]}))
    return numbered(rows)


def wiki_table(page, **columns):
    return lambda: table_entries(wikipedia(page), **columns)


def wiki_items(page, **how):
    return lambda: item_entries(wikipedia(page), **how)


def wiki_headings(page, **how):
    return lambda: heading_entries(wikipedia(page), **how)


def wiki(wave, kind, name, page, read):
    return {
        'wave': wave,
        'kind': kind,
        'name': name,
        'index': 'https://en.wikipedia.org/wiki/' + page.replace(' ', '_'),
        'read': read,
    }


# Erdős problems that carry a cash prize (decision 9), from the problem database kept by
# Thomas Bloom's erdosproblems.com community.

ERDOS = 'https://raw.githubusercontent.com/teorth/erdosproblems/main/data/problems.yaml'


def erdos_entries(text):
    rows = []
    for block in re.split(r'\n(?=- )', text):
        fields = dict(re.findall(r'^[- ] ?\s*(\w+):\s*"?([^"\n]*)"?\s*$', block, flags=re.M))
        state = re.search(r'status:\s*\n\s+state:\s*"?([^"\n]+)"?', block)
        prize = fields.get('prize', 'no').strip()
        number = fields.get('number', '').strip()
        if not number or prize.lower() in ('no', ''):
            continue
        rows.append(
            entry(
                number,
                f'Erdős problem #{number}',
                url=f'https://www.erdosproblems.com/{number}',
                extra={'prize': prize, 'state': state.group(1).strip() if state else None},
            )
        )
    return rows


def erdos():
    return erdos_entries(get(ERDOS))


# The lists. `wave` is the wave in the plan; `read` returns the entries.

LISTS = {
    'gap-map': {
        'wave': 16,
        'kind': 'goal_list',
        'label': 'Gap Map',
        # Who states the goal, for a covering page's goal statements. The year is the one
        # the Gap Map gives in its own citation line.
        'body': 'Convergent Research, Gap Map',
        'authors': 'Convergent Research',
        'container': 'Gap Map',
        'year': '2025',
        'name': "Convergent Research's Gap Map: foundational capabilities",
        'index': GAP_MAP,
        'read': gap_map,
    },
    'nobel-physics': {
        'wave': 1,
        'kind': 'honour',
        'name': 'Nobel Prize in Physics',
        'index': NOBEL + 'phy',
        'read': lambda: nobel('phy'),
    },
    'nobel-chemistry': {
        'wave': 1,
        'kind': 'honour',
        'name': 'Nobel Prize in Chemistry',
        'index': NOBEL + 'che',
        'read': lambda: nobel('che'),
    },
    'nobel-medicine': {
        'wave': 1,
        'kind': 'honour',
        'name': 'Nobel Prize in Physiology or Medicine',
        'index': NOBEL + 'med',
        'read': lambda: nobel('med'),
    },
    'nobel-economics': {
        'wave': 1,
        'kind': 'honour',
        'name': 'Sveriges Riksbank Prize in Economic Sciences',
        'index': NOBEL + 'eco',
        'read': lambda: nobel('eco'),
    },
}

# The research agencies. The entry is the programme, not the project (decision 7).

ARPA_E = 'https://arpa-e.energy.gov/jsonapi/custom/index/program'
DARPA = 'https://www.darpa.mil/json/program.json'
ARPA_H = 'https://arpa-h.gov/explore-funding/programs'


def arpa_e_entries(pages):
    rows = []
    for page in pages:
        for node in page['data']:
            fields = node['attributes']['fields']
            name = squeeze(fields['title'])
            full = squeeze(fields.get('acronym'))
            year = YEAR.search(str(fields.get('funding_year') or fields.get('release_date') or ''))
            rows.append(
                entry(
                    fields['alias'],
                    f'{name}: {full}' if full and full != name else name,
                    year=int(year.group()) if year else None,
                    text=plain(fields.get('body'))
                    or plain(fields.get('summary'))
                    or plain(fields.get('innovation_need')),
                    url='https://arpa-e.energy.gov' + fields['urls'][0],
                    extra={
                        'status': fields.get('status'),
                        'type': [kind['name'] for kind in fields.get('program_type') or []],
                        'projects': fields.get('project_count'),
                        'need': plain(fields.get('innovation_need')),
                    },
                )
            )
    return rows


def arpa_e():
    pages = [json.loads(get(ARPA_E + '?page%5Boffset%5D=0&page%5Blimit%5D=50'))]
    total = pages[0]['meta']['count']['count']
    for offset in range(50, total, 50):
        pages.append(json.loads(get(f'{ARPA_E}?page%5Boffset%5D={offset}&page%5Blimit%5D=50')))
    return arpa_e_entries(pages)


def darpa_entries(data):
    return [
        entry(
            node['view_node'].rsplit('/', 1)[-1],
            node['title'],
            text=plain(node.get('summary')) or plain(node.get('body')),
            url='https://www.darpa.mil' + node['view_node'],
            extra={
                'status': node.get('field_program_status'),
                'office': node.get('field_taxonomy_office'),
                'topics': [
                    topic for topic in (node.get('field_research_topics') or '').split('|') if topic
                ],
                'body': plain(node.get('body')),
            },
        )
        for node in data
    ]


def darpa():
    return darpa_entries(json.loads(get(DARPA)))


ARPA_H_CARD = re.compile(
    r'<article[^>]*program-teaser.*?href="(?P<link>/explore-funding/programs/[^"#?]+)"'
    r'.*?<h3[^>]*>(?P<name>.*?)</h3>(?P<rest>.*?)</article>',
    re.S,
)


def arpa_h_entries(page):
    rows = []
    for card in ARPA_H_CARD.finditer(page):
        short = re.search(r'class="program-short">(.*?)</p>', card['rest'], re.S)
        full = re.search(r'class="news-acronym">(.*?)</p>', card['rest'], re.S)
        name = plain(card['name'])
        long_name = plain(full.group(1)) if full else ''
        rows.append(
            entry(
                card['link'].rsplit('/', 1)[-1],
                f'{name}: {long_name}' if long_name and long_name != name else name,
                text=plain(short.group(1)) if short else '',
                url='https://arpa-h.gov' + card['link'],
            )
        )
    return rows


def arpa_h_body(page):
    """The text of a programme's own page: its main content, without the site's navigation."""
    main = re.search(r'<main[^>]*>(.*?)</main>', page, re.S)
    return plain(main.group(1) if main else page)


def arpa_h():
    rows = arpa_h_entries(get(ARPA_H))
    for row in rows:
        try:
            row['extra']['body'] = arpa_h_body(get(row['url']))
        except OSError:
            row['extra']['body'] = None
    return rows


LISTS.update(
    {
        'arpa-e': {
            'wave': 5,
            'kind': 'programme',
            'label': 'ARPA-E programme',
            'name': 'ARPA-E programmes',
            'index': ARPA_E,
            'read': arpa_e,
        },
        'arpa-h': {
            'wave': 5,
            'kind': 'programme',
            'label': 'ARPA-H programme',
            'name': 'ARPA-H programmes',
            'index': ARPA_H,
            'read': arpa_h,
        },
        'darpa': {
            'wave': 6,
            'kind': 'programme',
            'label': 'DARPA programme',
            'name': 'DARPA programmes, current and completed',
            'index': DARPA,
            'read': darpa,
        },
    }
)

# The WHO directory of target product profiles and preferred product characteristics, by WHO
# and by others. The table on the page is filled from this data service, 100 records a call.

WHO_TPP = 'https://www.who.int/tools/target-product-profile-database'
WHO_TPP_DATA = (
    'https://www.who.int/api/hubs/productprofiles?sf_provider=OpenAccessProvider&sf_culture=en'
    '&$count=true&$top=100&$skip='
)


def who_tpp_entries(pages):
    rows = []
    for page in pages:
        for record in page['value']:
            year = YEAR.search(str(record.get('PublicationDate') or ''))
            parts = [record.get('Indication'), record.get('IntendedUse')]
            rows.append(
                entry(
                    record['Id'],
                    record.get('DocumentTitle') or record.get('Indication') or record['Id'],
                    year=int(year.group()) if year else None,
                    text=squeeze('. '.join(plain(part) for part in parts if part)),
                    url=record.get('URL') or None,
                    extra={
                        'by_who': record.get('WHO'),
                        'population': plain(record.get('TargetPopulation')),
                        'performance': plain(record.get('Performance')),
                        'efficacy': plain(record.get('Efficacy')),
                    },
                )
            )
    return rows


def who_tpp():
    pages = [json.loads(get(WHO_TPP_DATA + '0'))]
    for skip in range(100, pages[0]['@odata.count'], 100):
        pages.append(json.loads(get(WHO_TPP_DATA + str(skip))))
    return who_tpp_entries(pages)


LISTS['who-tpp'] = {
    'wave': 9,
    'kind': 'published_target',
    'name': 'WHO directory of target product profiles',
    'index': WHO_TPP,
    'read': who_tpp,
}

# Challenges that a body lists on a page of links: the entry is the linked page.

XPRIZE = 'https://www.xprize.org/competitions'
DARPA_CHALLENGES = 'https://www.darpa.mil/research/challenges'


def link_entries(page, site, path):
    """One entry per distinct link of a page whose address starts with `path`, titled by the
    first text the page gives the link that is not a bare "Learn more"; failing that, by the
    words of its address."""
    names = {}
    link = re.compile(
        r'<a[^>]+href="(?:%s)?(%s[^"#?]+)"[^>]*>(.*?)</a>' % (re.escape(site), path), re.S
    )
    for address, text in link.findall(page):
        names.setdefault(address.rstrip('/'), []).append(plain(text))
    rows = []
    for address, texts in names.items():
        slug = address.rsplit('/', 1)[-1]
        named = [
            text for text in texts if text and not re.match(r'(learn|read|see) more', text, re.I)
        ]
        rows.append(entry(slug, named[0] if named else slug.replace('-', ' '), url=site + address))
    return rows


LISTS.update(
    {
        'xprize-current': {
            'wave': 4,
            'kind': 'challenge',
            'name': 'XPRIZE competitions listed on xprize.org',
            'index': XPRIZE,
            'read': lambda: link_entries(get(XPRIZE), 'https://www.xprize.org', '/competitions/'),
        },
        'darpa-challenges': {
            'wave': 4,
            'kind': 'challenge',
            'name': 'DARPA challenges listed on darpa.mil',
            'index': DARPA_CHALLENGES,
            'read': lambda: link_entries(
                get(DARPA_CHALLENGES), 'https://www.darpa.mil', '/research/challenges/'
            ),
        },
    }
)

HONOUR = {'year': 'Year', 'title': 'Citation', 'people': 'Recipient'}
LAUREATE = {'year': 'Year', 'title': 'Citation', 'people': 'Laureate'}
NAMED = {'year': 'Year', 'title': 'Citation', 'people': 'Name'}
RATIONALE = {'year': 'Year', 'title': 'Rationale', 'people': 'Laureate'}
PROBLEM = {'key': 'Problem', 'title': 'Brief explanation', 'text': 'Status'}
YEARS = re.compile(r'^(?:(?P<year>\d{4})(?:\s?[–-]\s?\d{2,4})?\s+)?(?P<title>.+)$')

for name, wave, kind, label, page, read in (
    ('abel', 2, 'honour', 'Abel Prize', 'Abel Prize', wiki_table('Abel Prize', **HONOUR)),
    (
        'fields',
        2,
        'honour',
        'Fields Medal',
        'Fields Medal',
        wiki_table('Fields Medal', year='Year', title='Reasons', people='Medalists'),
    ),
    (
        'turing',
        2,
        'honour',
        'ACM Turing Award',
        'Turing Award',
        wiki_table('Turing Award', **HONOUR),
    ),
    (
        'draper',
        3,
        'honour',
        'Charles Stark Draper Prize',
        'Charles Stark Draper Prize',
        wiki_table('Charles Stark Draper Prize', **HONOUR),
    ),
    (
        'qeprize',
        3,
        'honour',
        'Queen Elizabeth Prize for Engineering',
        'Queen Elizabeth Prize for Engineering',
        wiki_table(
            'Queen Elizabeth Prize for Engineering',
            year='Year',
            title='Invention',
            people='Recipient',
            text='Notes',
        ),
    ),
    (
        'millennium-technology',
        3,
        'honour',
        'Millennium Technology Prize',
        'Millennium Technology Prize',
        wiki_table(
            'Millennium Technology Prize',
            year='Year',
            title='Invention',
            people='Inventor',
            text='Notes',
        ),
    ),
    (
        'crafoord',
        3,
        'honour',
        'Crafoord Prize',
        'Crafoord Prize',
        wiki_table('Crafoord Prize', text='Category', **RATIONALE),
    ),
    (
        'lasker-clinical',
        3,
        'honour',
        'Lasker-DeBakey Clinical Medical Research Award (names only)',
        'Lasker-DeBakey Clinical Medical Research Award',
        wiki_items(
            'Lasker-DeBakey Clinical Medical Research Award',
            below=['List of past winners'],
            pattern=NAMES,
            label='Lasker-DeBakey Clinical Medical Research Award',
        ),
    ),
    (
        'hilbert',
        4,
        'challenge',
        "Hilbert's problems",
        "Hilbert's problems",
        wiki_table("Hilbert's problems", **PROBLEM),
    ),
    (
        'smale',
        4,
        'challenge',
        "Smale's problems",
        "Smale's problems",
        wiki_table("Smale's problems", **PROBLEM),
    ),
    (
        'xprize',
        4,
        'challenge',
        'XPRIZE competitions',
        'XPRIZE',
        wiki_headings('XPRIZE', below=['contests'], pattern=YEARS),
    ),
    (
        'nasa-centennial',
        4,
        'challenge',
        'NASA Centennial Challenges',
        'Centennial Challenges',
        wiki_headings(
            'Centennial Challenges', below=['Current challenges', 'Completed challenges']
        ),
    ),
    (
        'inducement-prizes',
        4,
        'challenge',
        'Single inducement prizes (Longitude, Orteig, Kremer, Feynman, Netflix and others)',
        'Inducement prize contest',
        wiki_items('Inducement prize contest', below=['List of IPCs'], pattern=PLAIN),
    ),
    (
        'breakthrough-physics',
        7,
        'honour',
        'Breakthrough Prize in Fundamental Physics',
        'Breakthrough Prize in Fundamental Physics',
        wiki_table(
            'Breakthrough Prize in Fundamental Physics',
            below=['Laureates'],
            year='Year of award',
            title='Awarded for',
            people='Fundamental Physics Pr',
        ),
    ),
    (
        'breakthrough-life-sciences',
        7,
        'honour',
        'Breakthrough Prize in Life Sciences',
        'Breakthrough Prize in Life Sciences',
        wiki_table('Breakthrough Prize in Life Sciences', **RATIONALE),
    ),
    (
        'breakthrough-mathematics',
        7,
        'honour',
        'Breakthrough Prize in Mathematics',
        'Breakthrough Prize in Mathematics',
        wiki_table('Breakthrough Prize in Mathematics', **RATIONALE),
    ),
    ('kavli', 7, 'honour', 'Kavli Prize', 'Kavli Prize', wiki_table('Kavli Prize', **LAUREATE)),
    (
        'wolf-physics',
        7,
        'honour',
        'Wolf Prize in Physics',
        'Wolf Prize in Physics',
        wiki_table('Wolf Prize in Physics', **LAUREATE),
    ),
    (
        'wolf-chemistry',
        7,
        'honour',
        'Wolf Prize in Chemistry',
        'Wolf Prize in Chemistry',
        wiki_table('Wolf Prize in Chemistry', **NAMED),
    ),
    (
        'wolf-medicine',
        7,
        'honour',
        'Wolf Prize in Medicine',
        'Wolf Prize in Medicine',
        wiki_table('Wolf Prize in Medicine', **NAMED),
    ),
    (
        'wolf-mathematics',
        7,
        'honour',
        'Wolf Prize in Mathematics',
        'Wolf Prize in Mathematics',
        wiki_table('Wolf Prize in Mathematics', **NAMED),
    ),
    (
        'wolf-agriculture',
        7,
        'honour',
        'Wolf Prize in Agriculture',
        'Wolf Prize in Agriculture',
        wiki_table('Wolf Prize in Agriculture', **NAMED),
    ),
    ('shaw', 7, 'honour', 'Shaw Prize', 'Shaw Prize', wiki_table('Shaw Prize', **RATIONALE)),
    ('japan', 7, 'honour', 'Japan Prize', 'Japan Prize', wiki_table('Japan Prize', **NAMED)),
    (
        'kyoto-advanced-technology',
        7,
        'honour',
        'Kyoto Prize in Advanced Technology',
        'Kyoto Prize in Advanced Technology',
        wiki_table('Kyoto Prize in Advanced Technology', **LAUREATE),
    ),
    (
        'kyoto-basic-sciences',
        7,
        'honour',
        'Kyoto Prize in Basic Sciences',
        'Kyoto Prize in Basic Sciences',
        wiki_table('Kyoto Prize in Basic Sciences', year='Year', title=-1, people='Laureate'),
    ),
    (
        'lasker-basic',
        7,
        'honour',
        'Albert Lasker Basic Medical Research Award (names only)',
        'Albert Lasker Award for Basic Medical Research',
        wiki_table(
            'Albert Lasker Award for Basic Medical Research',
            year='Year',
            people='Recipient',
            label='Albert Lasker Basic Medical Research Award',
        ),
    ),
    (
        'gairdner',
        7,
        'honour',
        'Canada Gairdner International Award (names only)',
        'Canada Gairdner International Award',
        wiki_items(
            'Canada Gairdner International Award',
            below=['Past winners'],
            pattern=NAMES,
            label='Canada Gairdner International Award',
        ),
    ),
    (
        'ieee-milestones',
        14,
        'honour',
        'IEEE Milestones',
        'List of IEEE Milestones',
        wiki_items('List of IEEE Milestones'),
    ),
    (
        'asme-landmarks',
        14,
        'honour',
        'ASME Historic Mechanical Engineering Landmarks',
        'List of Historic Mechanical Engineering Landmarks',
        wiki_table(
            'List of Historic Mechanical Engineering Landmarks',
            key='Ref#',
            year='Date',
            title='Name',
            text='Notes',
        ),
    ),
    (
        'acs-landmarks',
        14,
        'honour',
        'ACS National Historic Chemical Landmarks',
        'National Historic Chemical Landmarks',
        wiki_items(
            'National Historic Chemical Landmarks',
            below=[re.compile(r'^\d{4}$')],
            pattern=PLAIN,
        ),
    ),
    (
        'science-breakthrough-of-the-year',
        14,
        'honour',
        "Science's Breakthrough of the Year",
        'Breakthrough of the Year',
        wiki_items('Breakthrough of the Year', below=['Breakthrough of the Year']),
    ),
    (
        'collier',
        14,
        'honour',
        'Robert J. Collier Trophy',
        'Collier Trophy',
        wiki_items('Collier Trophy', below=['Recipients']),
    ),
):
    LISTS[name] = wiki(wave, kind, label, page, read)

LISTS['erdos-prize-problems'] = {
    'wave': 13,
    'kind': 'challenge',
    'name': 'Erdős problems with a cash prize',
    'index': ERDOS,
    'read': erdos,
}


def path_of(name, out=OUT):
    return Path(out) / f'{name}.jsonl'


def write(name, rows, out=OUT, lists=None):
    """Write one worklist; refuse an empty one or one with a repeated key."""
    spec = (lists or LISTS)[name]
    if not rows:
        raise ValueError(f'{name}: no entries were read')
    keys = [row['key'] for row in rows]
    if len(set(keys)) != len(keys):
        raise ValueError(f'{name}: an entry key is repeated')
    Path(out).mkdir(parents=True, exist_ok=True)
    today = date.today().isoformat()
    lines = [
        json.dumps(
            {'list': name, **row, 'index': row.get('index') or spec['index'], 'read_on': today},
            ensure_ascii=False,
        )
        for row in rows
    ]
    path_of(name, out).write_text('\n'.join(lines) + '\n', encoding='utf-8')
    return len(rows)


def read(name, out=OUT):
    path = path_of(name, out)
    if not path.exists():
        return None
    return [json.loads(line) for line in path.read_text(encoding='utf-8').splitlines() if line]


def sizes(out=OUT, lists=None):
    """One row per list: wave, list, kind, entries (None when not fetched), years, read on."""
    table = []
    for name, spec in sorted((lists or LISTS).items(), key=lambda item: (item[1]['wave'], item[0])):
        rows = read(name, out)
        years = sorted(row['year'] for row in rows or [] if row['year'])
        table.append(
            {
                'wave': spec['wave'],
                'list': name,
                'kind': spec['kind'],
                'name': spec['name'],
                'entries': len(rows) if rows is not None else None,
                'years': f'{years[0]} to {years[-1]}' if years else '',
                'read_on': rows[0].get('read_on', '') if rows else '',
            }
        )
    return table


def wording(row):
    """The text that stands for one entry when it is compared with the atlas's pages."""
    gaps = [gap['name'] + '. ' + gap['description'] for gap in row['extra'].get('gaps', [])]
    return '\n'.join([row['title'], row['text'], *gaps])


def shortlist(name, k=5, out=OUT, core=records.CORE):
    """For each entry of a worklist, the k active breakthroughs closest in wording, written to
    shortlists/NAME.jsonl. No model is used: this narrows what the placement call is shown,
    and a low score does not show that no page covers the entry."""
    rows = read(name, out)
    if rows is None:
        raise ValueError(f'{name}: fetch the list first')
    index = similar.Index(records.load(core))
    lines = []
    for row in rows:
        query = index.embedder.embed(wording(row))
        scores = sorted(
            (
                (similar.cosine(query, vector), identifier)
                for identifier, vector in index.vectors.items()
            ),
            reverse=True,
        )[:k]
        row = {
            'list': name,
            'key': row['key'],
            'title': row['title'],
            'closest': [
                {
                    'id': identifier,
                    'title': (index.items[identifier].get('page') or {}).get('title')
                    or index.items[identifier]['title'],
                    'score': round(score, 3),
                }
                for score, identifier in scores
                if score > 0
            ],
        }
        lines.append(row)
    folder = Path(out) / 'shortlists'
    folder.mkdir(parents=True, exist_ok=True)
    text = '\n'.join(json.dumps(line, ensure_ascii=False) for line in lines) + '\n'
    (folder / f'{name}.jsonl').write_text(text, encoding='utf-8')
    return lines


# Placement: one model call per entry decides where it belongs (decision 4). It is shown the
# existing pages closest in wording in full, every other published page by title, and the
# other entries placed with it, so that two entries naming one goal are caught in the same
# pass. When it points at a page it saw by title only, it is asked once more with that page
# in full, so no placement rests on a title.

PLACER = {'provider': 'codex', 'model': 'gpt-6.2-sol', 'effort': 'high'}
SHOWN = 12
TITLE_LIMIT = 90
REASON_LIMIT = 500

# What the list is, by kind. Goal lists and programmes are written so far; the other kinds are
# added when their first list is placed.
RULES = {
    'programme': (
        'It lists funded research programmes of a government agency. Each programme pursues a '
        'technical goal, usually stated on its page or in its solicitation, often with a '
        'target metric for each phase. The entry is the programme, not its projects. Place it '
        'by the end state its targets describe, not by its name or its mission area. Whether '
        'the programme will succeed does not matter. An open call, a scale-up or '
        'commercialisation round, a programme that names only a mission area, and one whose '
        'page states no technical goal have no end state of their own.'
    ),
    'goal_list': (
        'It lists goals without stating tests. Each entry is a capability its authors think '
        'should be built, grouped under the gap it would close. The wording is brief and '
        'informal, so read each entry together with its gap and the work it links to. The '
        'list is the source of the goal only: the Atlas does its own research afterwards to '
        'find the test, so an entry need not state its end state.'
    ),
}

NULLABLE = {'type': ['string', 'null']}
# The questions a placement is decided from, one schema property per question with the
# question as its description. The model answers them before it chooses an outcome.
PLACE_QUESTIONS = {
    'end_state': 'What could be done, or would exist or be known, once the work this entry '
    'points to has succeeded? One sentence, read from the entry, its gap and its links, and '
    'stated without the route: not how it is built, bought, organised, led or funded. null '
    'when no end state can be read from them.',
    'route': 'Which route to that end state does the entry name: a method, an architecture, or '
    'a way of organising, leading, funding or sourcing the work? null when it names none.',
    'nearest_test': 'Which breakthrough shown is nearest to that end state, and what does its '
    'completion test ask for? Give its ID and the test in the words of its page; for a page '
    'seen by title only, its ID and title. null when none is near.',
    'difference': 'What does the end state include that this test would not show, and what '
    'does the test demand that the entry does not aim at? Leave the route out unless the test '
    'itself names a route. null when there is no nearest page.',
    'earlier_same': 'Does an entry placed before this one have the same end state once both '
    'routes are set aside? If so, give its key and say whether one completion test, stated '
    'for the end state, would be met by success along either route. null when none has.',
    'beyond_route': 'If the route is set aside, what is left that no page shown and no '
    'earlier entry already states: a new end state, a stricter or different threshold, or '
    'nothing?',
}
PLACEMENT = {
    'type': 'object',
    'additionalProperties': False,
    'required': [
        'answers',
        'outcome',
        'breakthrough',
        'uncovered',
        'same_as',
        'title',
        'field',
        'new_field',
        'nearest',
        'reason',
    ],
    'properties': {
        'answers': {
            'type': 'object',
            'description': 'Answer every question before choosing the outcome; the '
            'outcome follows from the answers.',
            'additionalProperties': False,
            'required': list(PLACE_QUESTIONS),
            'properties': {
                key: {**NULLABLE, 'description': question}
                for key, question in PLACE_QUESTIONS.items()
            },
        },
        'outcome': {'type': 'string', 'enum': ['covered', 'same_as', 'new', 'not_added']},
        'breakthrough': NULLABLE,
        'uncovered': NULLABLE,
        'same_as': NULLABLE,
        'title': NULLABLE,
        'field': NULLABLE,
        'new_field': NULLABLE,
        'nearest': NULLABLE,
        'reason': {'type': 'string'},
    },
}

PLACE_PROMPT = """\
You are placing one entry from an outside list against the Technology Atlas.

The Atlas is a map of breakthroughs. A breakthrough is one future capability worth working
towards, stated so that a single completion test can show it has been achieved. Its readers are
experts in the field.

Decide where the entry belongs. You write no page and do no research. Use only what is given
below, and do not assume anything about pages you are not shown.

THE LIST
{list_name}. {rule}

THE ENTRY
Key: {key}
Title: {title}
Description: {text}
{gaps}
What the list links to for it:
{resources}

ENTRIES OF THIS LIST PLACED BEFORE THIS ONE
{earlier}

ENTRIES OF THIS LIST PLACED AFTER THIS ONE (for context only)
{later}

EXISTING BREAKTHROUGHS CLOSEST IN WORDING
Closest first. The order comes from word overlap alone, so the right page may rank low.
{candidates}

EVERY OTHER BREAKTHROUGH, BY FIELD (titles only)
{others}

ANSWER FIRST
The schema's `answers` object holds the questions a placement is decided from; each
property is a question. Answer each from what is given above, in one or two sentences,
before you choose an outcome. The outcome must follow from the answers: covered when the
nearest test would be met and nothing decisive differs, same_as when an earlier entry has
the same end state and one test serves both, new when there is an end state that no test
shown would show, not_added when there is no end state or nothing is left once the route is
set aside.

OUTCOMES
Choose the first that applies.

1. covered. One breakthrough shown above is this entry's goal: building what the entry describes
   would meet that breakthrough's completion test, or that test asks for the same capability
   stated more exactly. A shared topic is not enough. Give its ID in `breakthrough`. If it is
   one you see by title only and the title suggests it covers the entry, name it all the same:
   you will be shown its completion test and asked again. If the entry also names a capability
   that the breakthrough leaves out and that could stand as a breakthrough of its own, say what
   it is in `uncovered`; otherwise leave `uncovered` null.

2. same_as. An entry placed before this one names the same capability, so that one breakthrough
   with one completion test would serve both. Two routes to one end state are the same
   capability only when a test of the first would be met by success along the second; when
   the earlier entry names a route that this one excludes (non-biological and biological, say),
   or the end states differ, they are separate. Give that entry's key in `same_as`.

3. new. The entry, read with its gap and links, points to a capability that no breakthrough
   shown covers and that has an end state: something a demonstration, a measurement or a
   working system could show. The entry need not state that end state or a threshold. Give:
   - `title`: the capability as a noun phrase in the style of the existing titles, at most
     {title_limit} characters, exact enough that an expert knows what would count. Do not reuse
     the entry's title when it names an activity, an investment or a field of study. Name the
     end state, not one route to it, unless the route itself is the capability; if an entry
     placed after this one is another route to the same end state, the title must cover both.
     No relative term that has no measure, such as "rapid", "low-cost" or "scalable".
   - `field`: the ID of the Atlas field where an expert would look for it. If no field fits,
     write "none" and name the missing field in `new_field`.
   - `nearest`: the ID of the breakthrough closest to it, whether shown in full or by title,
     or null when none is near.

4. not_added. No capability with an end state can be read from the entry, its gap and its
   links: it is only a call to fund or organise work, a business or policy approach, or too
   vague for any test. The same holds when the entry names only a route (who leads the work,
   how it is paid for, where its parts are bought) and nothing is left once the route is set
   aside. An entry phrased as "invest in" or "directed work on" is not rejected
   for its phrasing when the work it points to has a recognisable end state; then it is new,
   titled by that end state.

Leave every field that your outcome does not use null. In `reason`, say in at most 400
characters what decided it: the completion test the entry would meet, how it differs from the
nearest breakthrough, or the end state it lacks.
"""


# A programme that has ended is out of scope: only current programmes are placed (owner,
# 2 December 2026). DARPA marks them Completed, ARPA-E Alumni.
ENDED = {'Completed', 'Alumni'}


def chosen(rows, keys=None, field=None):
    """The entries of a worklist to place: those with the keys given, or those filed under a
    field of the list's own (a goal list's entries carry the field of their gap, a DARPA
    programme its office), or all. Ended programmes are never chosen."""
    rows = [row for row in rows if row['extra'].get('status') not in ENDED]
    if keys:
        known = {row['key'] for row in rows}
        missing = [key for key in keys if key not in known]
        if missing:
            raise ValueError('no entry with key: ' + ', '.join(missing))
        return [row for row in rows if row['key'] in keys]
    if field:
        picked = [
            row
            for row in rows
            if any(gap['field'].lower() == field.lower() for gap in row['extra'].get('gaps', []))
            or (row['extra'].get('office') or '').lower() == field.lower()
        ]
        if not picked:
            raise ValueError(f'no entry is filed under {field}')
        return picked
    return rows


def page_line(identifier, item):
    page = item.get('page') or {}
    return (
        f'{identifier}. {page.get("title") or item["title"]}\n'
        f'  What it is: {squeeze(page.get("definition"))}\n'
        f'  Completion test: {squeeze((page.get("completion") or {}).get("title"))}'
    )


def shown_pages(row, index, also=()):
    """(the pages shown in full: the closest in wording, then any named in `also`; every other
    page). A page is any active breakthrough not merged into another, published or not, so a
    record created by an earlier batch is seen by the next."""
    query = index.embedder.embed(wording(row))
    public = {
        identifier
        for identifier, item in index.items.items()
        if (item.get('review') or {}).get('state') != 'merge'
    }
    ranked = sorted(
        public, key=lambda identifier: -similar.cosine(query, index.vectors[identifier])
    )
    full = ranked[:SHOWN] + [identifier for identifier in also if identifier in public]
    full = list(dict.fromkeys(full))
    return full, sorted(public - set(full))


def name_of(item):
    return (item.get('page') or {}).get('title') or item['title']


DETAIL_LIMIT = 6000


def details(row):
    """What a programme's own page says beyond its summary: its stated need, then its body,
    cut at DETAIL_LIMIT characters."""
    parts = [row['extra'].get('need'), row['extra'].get('body')]
    text = '\n'.join(part for part in parts if part and part != row['text'])
    if not text:
        return ''
    cut = text[:DETAIL_LIMIT] + (' [cut]' if len(text) > DETAIL_LIMIT else '')
    return f'What its own page says:\n{cut}'


def place_prompt(name, row, batch, index, fields, also=(), lists=None):
    """(the prompt, what an answer may name)."""
    spec = (lists or LISTS)[name]
    if spec['kind'] not in RULES:
        raise ValueError(f'{name}: no placement rule is written yet for a {spec["kind"]} list')
    position = [other['key'] for other in batch].index(row['key'])
    full, rest = shown_pages(row, index, also)

    def brief(other):
        return f'- {other["key"]}: {other["title"]}. {other["text"]}'

    gaps = '\n'.join(
        f'Gap it would close: {gap["name"]}. {gap["description"]}'
        for gap in row['extra'].get('gaps', [])
    )
    by_field = []
    for identifier, field in sorted(fields.items()):
        by_field.append(f'{identifier}. {field["name"]}')
        by_field += [
            f'  {other}. {name_of(index.items[other])}'
            for other in rest
            if index.items[other]['field'] == identifier
        ]
    text = PLACE_PROMPT.format(
        list_name=spec['name'],
        rule=RULES[spec['kind']],
        key=row['key'],
        title=row['title'],
        text=row['text'] or '(none given)',
        gaps=gaps + details(row),
        resources='\n'.join(
            f'- {resource["title"]} ({", ".join(resource["types"]) or "link"})'
            for resource in row['extra'].get('resources', [])
        )
        or 'Nothing.',
        earlier='\n'.join(brief(other) for other in batch[:position]) or 'None.',
        later='\n'.join(brief(other) for other in batch[position + 1 :]) or 'None.',
        candidates='\n'.join(page_line(identifier, index.items[identifier]) for identifier in full),
        others='\n'.join(by_field),
        title_limit=TITLE_LIMIT,
    )
    return text, {
        'full': set(full),
        'shown': set(full) | set(rest),
        'earlier': {other['key'] for other in batch[:position]},
        'fields': set(fields),
    }


def checked(answer, allowed):
    """The answer with unused fields emptied; ValueError when it breaks the rules it was given."""
    if not isinstance(answer, dict) or set(answer) != set(PLACEMENT['required']):
        raise ValueError('the answer does not match the schema')
    outcome = answer['outcome']
    reason = squeeze(answer['reason'])
    if not reason or len(reason) > REASON_LIMIT:
        raise ValueError(f'reason must be 1 to {REASON_LIMIT} characters')
    kept = {key: None for key in PLACEMENT['required']}
    given = answer['answers'] or {}
    answers = {key: squeeze(given.get(key)) or None for key in PLACE_QUESTIONS}
    kept.update(answers=answers, outcome=outcome, reason=reason)
    if outcome == 'covered':
        if answer['breakthrough'] not in allowed['shown']:
            raise ValueError(f'covered by {answer["breakthrough"]}, which was not shown')
        kept.update(
            breakthrough=answer['breakthrough'], uncovered=squeeze(answer['uncovered']) or None
        )
    elif outcome == 'same_as':
        if answer['same_as'] not in allowed['earlier']:
            raise ValueError(f'same as {answer["same_as"]}, which is not an earlier entry')
        kept.update(same_as=answer['same_as'])
    elif outcome == 'new':
        title = squeeze(answer['title'])
        if not title or len(title) > TITLE_LIMIT:
            raise ValueError(f'title must be 1 to {TITLE_LIMIT} characters')
        field = answer['field']
        if field == 'none':
            if not squeeze(answer['new_field']):
                raise ValueError('no field fits, but no missing field is named')
        elif field not in allowed['fields']:
            raise ValueError(f'{field} is not an Atlas field')
        nearest = answer['nearest'] if answer['nearest'] in allowed['shown'] else None
        kept.update(
            title=title,
            field=field,
            new_field=squeeze(answer['new_field']) or None if field == 'none' else None,
            nearest=nearest,
        )
    elif outcome != 'not_added':
        raise ValueError(f'unknown outcome {outcome}')
    return kept


def model_call(key, entry=None, out=OUT):
    config = json.loads(CONFIG.read_text(encoding='utf-8'))
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    slug = re.sub(r'[^a-z0-9-]+', '-', key.lower())[:60]
    folder = (Path(out) / 'calls' / f'{slug}-{stamp}').resolve()
    folder.mkdir(parents=True)
    entry = entry or PLACER
    return lambda text: Models(config).call('format', text, PLACEMENT, folder, entry=entry)


def placements(name, out=OUT):
    path = Path(out) / 'placements' / f'{name}.jsonl'
    if not path.exists():
        return {}
    lines = [json.loads(line) for line in path.read_text(encoding='utf-8').splitlines() if line]
    return {line['key']: line for line in lines}


def place(name, keys=None, field=None, call=None, entry=None, workers=3, out=OUT, core=None):
    """Place entries of a worklist and add the results to placements/NAME.jsonl, replacing an
    earlier placement of the same entry. Returns (placed rows, {key: error})."""
    rows = read(name, out)
    if rows is None:
        raise ValueError(f'{name}: fetch the list first')
    batch = chosen(rows, keys, field)
    data = records.load(core or records.CORE)
    index = similar.Index(data)
    entry = entry or PLACER

    def one(row):
        text, allowed = place_prompt(name, row, batch, index, data['fields'])
        answer = checked((call or model_call(row['key'], entry, out))(text), allowed)
        named = answer['breakthrough'] or answer['nearest']
        if named and named not in allowed['full']:
            # It pointed at a page it saw by title only: ask again with that page in full.
            text, allowed = place_prompt(name, row, batch, index, data['fields'], [named])
            answer = checked((call or model_call(row['key'], entry, out))(text), allowed)
            named = answer['breakthrough'] or answer['nearest']
            if answer['outcome'] == 'covered' and named not in allowed['full']:
                raise ValueError(f'covered by {named} on its title alone, twice')
        return answer

    with ThreadPoolExecutor(max_workers=workers) as pool:
        jobs = [(row, pool.submit(one, row)) for row in batch]
    done, failed = [], {}
    for row, job in jobs:
        try:
            answer = job.result()
        except (OSError, ValueError, RuntimeError) as error:
            failed[row['key']] = str(error)
            continue
        done.append(
            {
                'list': name,
                'key': row['key'],
                'entry': row['title'],
                **answer,
                'model': f'{entry["model"]} ({entry.get("effort", "default")})',
                'placed_on': date.today().isoformat(),
            }
        )
    if done:
        folder = Path(out) / 'placements'
        folder.mkdir(parents=True, exist_ok=True)
        # Several placement runs of one list may finish together: re-read under a lock.
        with open(folder / f'.{name}.lock', 'w') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            kept = placements(name, out)
            kept.update({line['key']: line for line in done})
            text = '\n'.join(json.dumps(line, ensure_ascii=False) for line in kept.values())
            (folder / f'{name}.jsonl').write_text(text + '\n', encoding='utf-8')
    return done, failed


# Applying reviewed placements. The ledger is each field's `original_dispositions` (decision
# 3): one row per entry, with the entry's own page as `url`, which is also how an entry already
# applied is recognised.


def ledger_title(name, row, lists=None):
    spec = (lists or LISTS)[name]
    label = spec.get('label') or spec['name']
    when = f' {row["year"]}' if row.get('year') else ''
    edition = f' {row["edition"]}' if row.get('edition') else ''
    return f'{label}{edition}{when}: {row["title"]}'


def ledger(data):
    """{url: (field, row)} for every ledger row that carries a url."""
    return {
        row['url']: (prefix, row)
        for prefix, field in data['fields'].items()
        for row in field.get('original_dispositions', [])
        if row.get('url')
    }


def draft(row, folded):
    """(note, sources) for the record of a new entry: what the list says, in its words."""
    parts = [row['text']]
    for gap in row['extra'].get('gaps', []):
        parts.append(f'The list files it under the gap "{gap["name"]}": {gap["description"]}')
    for other in folded:
        parts.append(f'The same record takes in the entry "{other["title"]}": {other["text"]}')
    sources = [row['url']] + [other['url'] for other in folded]
    for entry_row in [row, *folded]:
        sources += [resource['url'] for resource in entry_row['extra'].get('resources', [])]
    return ' '.join(part for part in parts if part), list(dict.fromkeys(filter(None, sources)))


def apply(name, keys=None, field=None, out=OUT, core=None, lists=None):
    """Act on the stored placements of the chosen entries; returns one line per entry.

    A new entry becomes a record in its field, with the entries placed as the same folded
    into its note. Every entry gets a ledger row: `added` for a new one, `covered` for one an
    existing or new record covers, `not_added` for one left out, recorded on the field the
    review names as its `home` (the nearest Atlas field). An entry whose page is already in
    the ledger is left alone. Nothing is committed here."""
    core = Path(core or records.CORE)
    rows = read(name, out)
    if rows is None:
        raise ValueError(f'{name}: fetch the list first')
    batch = chosen(rows, keys, field)
    placed = placements(name, out)
    missing = [row['key'] for row in batch if row['key'] not in placed]
    if missing:
        raise ValueError('not placed yet: ' + ', '.join(missing))
    data = records.load(core)
    done = ledger(data)
    if any(not row['url'] for row in batch):
        raise ValueError(f'{name}: an entry has no page of its own to record in the ledger')
    by_key = {row['key']: row for row in rows}
    for row in batch:
        answer = placed[row['key']]
        if answer['outcome'] == 'not_added' and answer.get('home') not in data['fields']:
            raise ValueError(f'{row["key"]}: no home field is decided yet for entries not added')
        if answer['outcome'] == 'new' and answer['field'] == 'none':
            raise ValueError(f'{row["key"]}: needs the new field "{answer["new_field"]}" first')
        repeats = placed.get(answer['same_as'] or '', {}).get('outcome')
        if answer['outcome'] == 'same_as' and repeats not in ('new', 'covered'):
            raise ValueError(f'{row["key"]}: the entry it repeats is not placed on a record')
        if answer['outcome'] == 'covered' and answer['breakthrough'] not in data['breakthroughs']:
            raise ValueError(f'{row["key"]}: {answer["breakthrough"]} does not exist')
    stamp = date.today().isoformat()
    added, lines, record_of = {}, [], {}

    def record(row, status, identifier, reason, home=None):
        line = {
            'original_title': ledger_title(name, row, lists),
            'status': status,
            'concept_ids': [identifier] if identifier else [],
            'reason': reason,
            'url': row['url'],
        }
        added.setdefault(home or identifier.rsplit('-', 1)[0], []).append(line)

    for row in batch:
        answer = placed[row['key']]
        if row['url'] in done:
            record_of[row['key']] = (done[row['url']][1]['concept_ids'] or [None])[0]
            lines.append(f'{row["key"]}: already in the ledger ({record_of[row["key"]]})')
            continue
        if answer['outcome'] == 'covered':
            identifier = answer['breakthrough']
            record(row, 'covered', identifier, answer['reason'])
            lines.append(f'{row["key"]}: covered by {identifier}')
        elif answer['outcome'] == 'new':
            folded = [
                by_key[other['key']]
                for other in batch
                if placed[other['key']]['outcome'] == 'same_as'
                and placed[other['key']]['same_as'] == row['key']
            ]
            note, sources = draft(row, folded)
            identifier = records.new_breakthrough(
                answer['field'],
                answer['title'],
                note,
                sources,
                f'Placed from {ledger_title(name, row, lists)} on {stamp}. {answer["reason"]}',
                core,
            )
            record(row, 'added', identifier, answer['reason'])
            lines.append(f'{row["key"]}: new record {identifier}, {answer["title"]}')
        elif answer['outcome'] == 'not_added':
            record(row, 'not_added', None, answer['reason'], answer['home'])
            lines.append(f'{row["key"]}: not added, recorded on {answer["home"]}')
            continue
        else:
            continue
        record_of[row['key']] = identifier
    for row in batch:
        answer = placed[row['key']]
        if answer['outcome'] != 'same_as' or row['url'] in done:
            continue
        identifier = record_of.get(answer['same_as'])
        if not identifier:
            target = by_key[answer['same_as']]
            if target['url'] not in done:
                raise ValueError(f'{row["key"]}: apply {answer["same_as"]} with it or before it')
            identifier = done[target['url']][1]['concept_ids'][0]
        record(row, 'covered', identifier, answer['reason'])
        lines.append(f'{row["key"]}: same as {answer["same_as"]}, recorded on {identifier}')
    for prefix, new_rows in added.items():
        path = core / prefix / 'field.json'
        value = json.loads(path.read_text(encoding='utf-8'))
        value.setdefault('original_dispositions', []).extend(new_rows)
        records._json(path, value)
    return lines


def confirmations(name, out=OUT):
    path = Path(out) / 'placements' / f'{name}.confirm.jsonl'
    if not path.exists():
        return {}
    lines = [json.loads(line) for line in path.read_text(encoding='utf-8').splitlines() if line]
    return {line['key']: line for line in lines}


def confirm(name, keys=None, field=None, call=None, entry=None, workers=3, out=OUT, core=None):
    """Ask the placement call again about each chosen entry that the ledger records on a page,
    showing that page in full and no other entry of the list. A page written after placement
    can be narrower than the working title it was placed under, so an entry recorded on it,
    above all one folded in as the same, may no longer be covered. `holds` is true when the
    answer is again that page. Writes placements/NAME.confirm.jsonl and nothing in the core;
    an entry that no longer holds is for the owner to place again."""
    rows = read(name, out)
    if rows is None:
        raise ValueError(f'{name}: fetch the list first')
    data = records.load(core or records.CORE)
    index = similar.Index(data)
    done = ledger(data)
    entry = entry or PLACER
    jobs = []

    def one(row, identifier):
        text, allowed = place_prompt(name, row, [row], index, data['fields'], [identifier])
        return checked((call or model_call(row['key'], entry, out))(text), allowed)

    with ThreadPoolExecutor(max_workers=workers) as pool:
        for row in chosen(rows, keys, field):
            if row['url'] not in done:
                continue
            identifier = done[row['url']][1]['concept_ids'][0]
            if not data['breakthroughs'][identifier].get('page'):
                continue
            jobs.append((row, identifier, pool.submit(one, row, identifier)))
    lines, failed = [], {}
    for row, identifier, job in jobs:
        try:
            answer = job.result()
        except (OSError, ValueError, RuntimeError) as error:
            failed[row['key']] = str(error)
            continue
        lines.append(
            {
                'list': name,
                'key': row['key'],
                'entry': row['title'],
                'recorded_on': identifier,
                'holds': answer['outcome'] == 'covered' and answer['breakthrough'] == identifier,
                **answer,
                'confirmed_on': date.today().isoformat(),
            }
        )
    if lines:
        kept = confirmations(name, out)
        kept.update({line['key']: line for line in lines})
        folder = Path(out) / 'placements'
        folder.mkdir(parents=True, exist_ok=True)
        text = '\n'.join(json.dumps(line, ensure_ascii=False) for line in kept.values()) + '\n'
        (folder / f'{name}.confirm.jsonl').write_text(text, encoding='utf-8')
    return lines, failed


def statement_proposal(name, row, page, reason, lists=None):
    """A stored proposal, in the form python3 -m atlas.page revise --apply takes, that adds the
    entry's own passage to a page's goal statements. The reference is the page of the entry's
    gap, which states the gap and repeats the passage: a capability's own page is too short
    for the atlas to accept as a readable saved copy, so its passage could not be checked."""
    spec = (lists or LISTS)[name]
    number = len(page['references']) + 1
    gaps = row['extra'].get('gaps', [])
    cited = (
        {'url': gaps[0]['url'], 'title': gaps[0]['name']}
        if gaps
        else {'url': row['url'], 'title': row['title']}
    )
    blank = {
        'id': None,
        'ids': [],
        'after': None,
        'milestone': None,
        'into': [],
        'fields': None,
        'order': [],
        'structure': None,
        'index': None,
        'field': None,
        'value': None,
        'refs': None,
        'rename_from': None,
        'rename_to': None,
    }
    return {
        'id': page['id'],
        'version': page['version'],
        'note': f'Add the goal statement of {ledger_title(name, row, lists)}.',
        'model': 'atlas.prizes',
        'effort': None,
        'proposed_on': date.today().isoformat(),
        'answers': None,
        'new_references': [
            {
                'id': number,
                'kind': 'web',
                'url': cited['url'],
                'doi': None,
                'title': cited['title'],
                'authors': spec['authors'],
                'container': spec['container'],
                'year': spec['year'],
            }
        ],
        'operations': [
            {
                'op': 'add_statement',
                'reason': reason,
                **blank,
                'statement': {
                    'body': spec['body'],
                    'year': spec['year'],
                    'quote': row['text'],
                    'context': f'The capability “{row["title"]}”, listed under this gap.'
                    if gaps
                    else None,
                    'ref': number,
                },
            }
        ],
    }


def state_goals(name, keys=None, field=None, out=OUT, pages=None, core=None):
    """For each chosen entry that a page covers or that became a record of its own, add the
    entry's passage to that page's goal statements, through the same checks as any revision
    (the passage is checked against a saved copy). A page holds at most pages.STATEMENTS
    statements; a full one is reported and left alone, as is a new record whose page is not
    yet written, and an entry that `confirm` found no longer fits the page, unless the owner
    kept it there (`review.kept`). Nothing is committed here."""
    if pages is None:
        from . import page as pages
    spec = LISTS[name]
    if 'body' not in spec:
        raise ValueError(f'{name}: who states the goal is not set for this list')
    rows = read(name, out)
    if rows is None:
        raise ValueError(f'{name}: fetch the list first')
    placed = placements(name, out)
    data = records.load(core or records.CORE)
    done = ledger(data)
    lines = []
    for row in chosen(rows, keys, field):
        answer = placed.get(row['key']) or {}
        if answer.get('outcome') == 'covered':
            identifier = answer['breakthrough']
        elif answer.get('outcome') == 'new' and row['url'] in done:
            identifier = done[row['url']][1]['concept_ids'][0]
        else:
            continue
        if not data['breakthroughs'][identifier].get('page'):
            lines.append(f'{identifier}: no page yet; write it first')
            continue
        if answer['outcome'] == 'new':
            # Its page was written after it was placed: the passage goes on only once the
            # placement has been confirmed against the page.
            again = confirmations(name, out).get(row['key'])
            if not again or again['recorded_on'] != identifier:
                lines.append(f'{identifier}: confirm {row["key"]} against the page first')
                continue
            if not again['holds']:
                lines.append(f'{identifier}: the page no longer covers {row["key"]}; none added')
                continue
        again = confirmations(name, out).get(row['key'])
        kept = (answer.get('review') or {}).get('kept')
        if again and again['recorded_on'] == identifier and not again['holds'] and not kept:
            lines.append(f'{identifier}: the page no longer covers {row["key"]}; none added')
            continue
        page = pages.load(identifier)
        if any(statement.get('quote') == row['text'] for statement in page['goal']['statements']):
            lines.append(f'{identifier}: already states the passage of {row["key"]}')
            continue
        if len(page['goal']['statements']) >= pages.STATEMENTS:
            full = f'has {pages.STATEMENTS} goal statements'
            lines.append(f'{identifier}: {full}; none added for {row["key"]}')
            continue
        if not row['text']:
            lines.append(f'{identifier}: {row["key"]} has no passage to quote')
            continue
        folder = Path(out) / 'proposals'
        folder.mkdir(parents=True, exist_ok=True)
        path = folder / f'{identifier}-{re.sub(r"[^a-z0-9-]+", "-", row["key"].lower())[:60]}.json'
        proposal = statement_proposal(name, row, page, answer['reason'])
        path.write_text(json.dumps(proposal, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
        lines.append(pages.apply(identifier, path))
    return lines


def unplaced(name, keys=None, field=None, out=OUT, core=None):
    """The chosen entries of a list that no ledger row accounts for."""
    rows = read(name, out)
    if rows is None:
        raise ValueError(f'{name}: fetch the list first')
    done = ledger(records.load(core or records.CORE))
    return [row for row in chosen(rows, keys, field) if row['url'] not in done]


def placement_lines(rows):
    lines = []
    for row in rows:
        home = row['field']
        if home == 'none':
            home = f'a new field: {row["new_field"]}'
        where = {
            'covered': f'covered by {row["breakthrough"]}',
            'same_as': f'same as entry {row["same_as"]}',
            'new': f'new in {home}: {row["title"]}',
            'not_added': 'not added',
        }[row['outcome']]
        lines.append(f'{row["entry"]}\n  {where}')
        if (row.get('answers') or {}).get('end_state'):
            lines.append(f'  end state: {row["answers"]["end_state"]}')
        if row.get('uncovered'):
            lines.append(f'  not covered there: {row["uncovered"]}')
        if row.get('nearest'):
            lines.append(f'  nearest page: {row["nearest"]}')
        lines.append(f'  {row["reason"]}')
    return lines


def main(argv=None):
    """Run one step, then bring atlas/responses up to date with the calls it made."""
    try:
        return run_step(argv)
    finally:
        responses.after_run()


def run_step(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    steps = parser.add_subparsers(dest='step', required=True)
    fetch = steps.add_parser('fetch', help='read lists from their publishers')
    fetch.add_argument('lists', nargs='*', metavar='LIST', help='default: every list')
    fetch.add_argument('--wave', type=int, action='append', default=[], help='only this wave')
    fetch.add_argument('--saved', action='store_true', help='reuse saved Wikipedia copies')
    steps.add_parser('sizes', help='print the size of each worklist')
    short = steps.add_parser('shortlist', help='closest existing pages for each entry')
    short.add_argument('list', metavar='LIST')
    short.add_argument('-k', type=int, default=5)
    placer = steps.add_parser('place', help='one model call per entry; a proposal only')
    placer.add_argument('list', metavar='LIST')
    placer.add_argument('--keys', nargs='+', metavar='KEY', help='only these entries')
    placer.add_argument('--field', help="only entries under this field of the list's own")
    placer.add_argument('--model', default=PLACER['model'])
    placer.add_argument('--effort', default=PLACER['effort'])
    placer.add_argument('--workers', type=int, default=3)
    again = steps.add_parser('confirm', help='re-ask placement against the written pages')
    again.add_argument('list', metavar='LIST')
    again.add_argument('--keys', nargs='+', metavar='KEY', help='only these entries')
    again.add_argument('--field', help="only entries under this field of the list's own")
    again.add_argument('--workers', type=int, default=3)
    table = steps.add_parser('placements', help='print the placements made so far')
    table.add_argument('list', metavar='LIST')
    for step, text in (
        ('apply', 'act on reviewed placements: new records and ledger rows; no commit'),
        ('state', 'add the passage to the goal statements of covering pages; no commit'),
        ('check', 'entries the ledger does not yet account for'),
    ):
        sub = steps.add_parser(step, help=text)
        sub.add_argument('list', metavar='LIST')
        sub.add_argument('--keys', nargs='+', metavar='KEY', help='only these entries')
        sub.add_argument('--field', help="only entries under this field of the list's own")
    args = parser.parse_args(argv)
    if args.step == 'fetch':
        global SAVED
        SAVED = args.saved
        unknown = [name for name in args.lists if name not in LISTS]
        if unknown:
            parser.error('unknown list: ' + ', '.join(unknown))
        names = args.lists or [
            name for name, spec in LISTS.items() if not args.wave or spec['wave'] in args.wave
        ]
        failed = []
        for name in names:
            try:
                print(f'{name}: {write(name, LISTS[name]["read"]())} entries')
            except (OSError, ValueError, KeyError) as error:
                failed.append(name)
                print(f'{name}: FAILED: {error}', file=sys.stderr)
        return 1 if failed else 0
    if args.step == 'confirm':
        if args.list not in LISTS:
            parser.error('unknown list: ' + args.list)
        try:
            lines, failed = confirm(args.list, args.keys, args.field, workers=args.workers)
        except ValueError as error:
            parser.error(str(error))
        for line in lines:
            verdict = 'holds' if line['holds'] else 'NO LONGER FITS'
            print(f'{line["entry"]}\n  on {line["recorded_on"]}: {verdict}\n  {line["reason"]}')
        for key, error in failed.items():
            print(f'{key}: FAILED: {error}', file=sys.stderr)
        return 1 if failed or not all(line['holds'] for line in lines) else 0
    if args.step == 'state':
        if args.list not in LISTS:
            parser.error('unknown list: ' + args.list)
        try:
            print('\n'.join(state_goals(args.list, args.keys, args.field)) or 'nothing to add')
        except ValueError as error:
            parser.error(str(error))
        return 0
    if args.step in ('apply', 'check'):
        if args.list not in LISTS:
            parser.error('unknown list: ' + args.list)
        try:
            if args.step == 'apply':
                print('\n'.join(apply(args.list, args.keys, args.field)))
                problems = records.check(records.load())
                print('\n'.join(problems) or 'Core check passed. Nothing is committed.')
                return int(bool(problems))
            left = unplaced(args.list, args.keys, args.field)
        except ValueError as error:
            parser.error(str(error))
        print('\n'.join(f'{row["key"]}: {row["title"]}' for row in left))
        print(f'{len(left)} not in the ledger')
        return int(bool(left))
    if args.step in ('place', 'placements') and args.list not in LISTS:
        parser.error('unknown list: ' + args.list)
    if args.step == 'placements':
        print('\n'.join(placement_lines(placements(args.list).values())) or 'none yet')
        return 0
    if args.step == 'place':
        entry = {**PLACER, 'model': args.model, 'effort': args.effort}
        try:
            done, failed = place(
                args.list, args.keys, args.field, entry=entry, workers=args.workers
            )
        except ValueError as error:
            parser.error(str(error))
        print('\n'.join(placement_lines(done)))
        for key, error in failed.items():
            print(f'{key}: FAILED: {error}', file=sys.stderr)
        return 1 if failed else 0
    if args.step == 'shortlist':
        if args.list not in LISTS:
            parser.error('unknown list: ' + args.list)
        lines = shortlist(args.list, args.k)
        best = [line['closest'][0]['score'] if line['closest'] else 0 for line in lines]
        likely = sum(score >= similar.LIKELY for score in best)
        print(
            f'{args.list}: {len(lines)} entries; {likely} have a page that shares much of'
            f' their wording (score {similar.LIKELY} or more)'
        )
        return 0
    total = 0
    for row in sizes():
        count = '-' if row['entries'] is None else str(row['entries'])
        total += row['entries'] or 0
        print(f'{row["wave"]:>4}  {row["list"]:<34}{count:>6}  {row["years"]:<13} {row["name"]}')
    print(f'      {"total":<34}{total:>6}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
