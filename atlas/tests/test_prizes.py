"""Worklists of outside lists: reading each kind of index, and writing and counting them."""

import json
import re
import tempfile
import unittest
from pathlib import Path

from atlas import prizes

NOBEL = {
    'nobelPrizes': [
        {
            'awardYear': '2011',
            'laureates': [
                {'knownName': {'en': 'A One'}, 'motivation': {'en': 'for the  discovery of X'}},
                {'knownName': {'en': 'B Two'}, 'motivation': {'en': 'for the discovery of X'}},
            ],
        },
        {
            'awardYear': '1909',
            'laureates': [
                {'knownName': {'en': 'C Three'}, 'motivation': {'en': 'for Y'}},
                {'orgName': {'en': 'The D Group'}, 'motivation': {'en': 'for Z'}},
            ],
        },
        {'awardYear': '1916'},
    ]
}

GAP_MAP = {
    'metadata': {'version': '1.0.0', 'exportDate': '2026-07-29T19:28:52.429Z'},
    'resources': [{'id': 'r1', 'title': 'A roadmap', 'url': 'https://example.org/r', 'types': []}],
    'gaps': [
        {
            'name': 'Things are done by hand',
            'slug': 'by-hand',
            'description': 'Too slow.',
            'field': {'name': 'Chemistry'},
            'foundationalCapabilities': ['c1'],
            'tags': [],
        }
    ],
    'capabilities': [
        {'id': 'c1', 'name': 'A robot lab', 'slug': 'robot-lab', 'resources': ['r1', 'gone']},
        {'id': 'c2', 'name': 'An orphan', 'slug': 'orphan', 'description': 'D.', 'resources': []},
    ],
}

TABLE = """
<h2>Laureates</h2>
<table>
<tr><th>Year</th><th colspan="2">Laureate</th><th>Citation</th></tr>
<tr><th>2001</th><td><img></td><td>A One<sup class="reference">[1]</sup></td>
    <td rowspan="2">"for <span style="display:none">sort</span>the first thing"</td></tr>
<tr><th>2001</th><td></td><td>B Two</td></tr>
<tr><th>2002</th><td colspan="3">No award</td></tr>
<tr><th>2003</th><td></td><td>C Three</td><td>for the third thing</td></tr>
</table>
<h2>Other</h2>
<table><tr><th>Year</th><th>Laureate</th><th>Citation</th></tr>
<tr><td>1999</td><td>Z</td><td>for something else</td></tr></table>
"""

ITEMS = """
<h2>Recipients</h2>
<ul><li>1911 – A One, for the hydro-aeroplane.</li><li>1912–1913 – B Two, for a seaplane.</li>
<li>not dated</li></ul>
<h2>Past winners</h2><ul><li>1948 not awarded</li><li>1949 A One, B Two and C Three</li></ul>
<h2>Past contests</h2><h4>2004–2010 The First Prize</h4><h4>Second Prize</h4>
<h2>References</h2><h4>Not a prize</h4>
"""


class ReadingTests(unittest.TestCase):
    def test_nobel_laureates_who_share_a_citation_are_one_entry(self):
        rows = prizes.nobel_entries(NOBEL, 'phy')
        self.assertEqual([row['key'] for row in rows], ['1909/1', '1909/2', '2011/1'])
        self.assertEqual(rows[2]['people'], ['A One', 'B Two'])
        self.assertEqual(rows[2]['title'], 'for the discovery of X')
        self.assertEqual(rows[1]['people'], ['The D Group'])
        self.assertEqual(rows[0]['url'], 'https://www.nobelprize.org/prizes/physics/1909/summary/')

    def test_gap_map_entry_is_the_capability_with_its_gap_and_resources(self):
        first, orphan = prizes.gap_map_entries(GAP_MAP)
        self.assertEqual(first['key'], 'robot-lab')
        self.assertEqual(first['edition'], '1.0.0 (2026-07-29)')
        self.assertEqual(first['extra']['gaps'][0]['field'], 'Chemistry')
        self.assertEqual([r['url'] for r in first['extra']['resources']], ['https://example.org/r'])
        self.assertEqual(first['text'], '')
        self.assertEqual(orphan['extra']['gaps'], [])

    def test_table_cells_that_span_rows_and_columns_are_repeated(self):
        table = prizes.tables(TABLE)[0]
        self.assertEqual(table['heading'], 'Laureates')
        self.assertEqual(table['header'], ['Year', 'Laureate', 'Laureate', 'Citation'])
        self.assertEqual(table['rows'][1]['cells'][3], '"for the first thing"')
        self.assertEqual(table['rows'][0]['cells'][2], 'A One')

    def test_table_rows_with_one_citation_merge_and_no_award_is_dropped(self):
        columns = {'year': 'Year', 'title': 'Citation', 'people': 'Laureate'}
        rows = prizes.table_entries(TABLE, below=['Laureates'], **columns)
        self.assertEqual(
            [(row['key'], row['people']) for row in rows],
            [
                ('2001/1', ['A One', 'B Two']),
                ('2003/1', ['C Three']),
            ],
        )
        self.assertEqual(rows[0]['title'], 'for the first thing')
        self.assertEqual(len(prizes.table_entries(TABLE, **columns)), 3)

    def test_table_without_a_citation_column_gives_names_by_year(self):
        rows = prizes.table_entries(TABLE, year='Year', people='Laureate', label='The Prize')
        self.assertEqual(rows[0]['title'], 'The Prize 2001')
        self.assertEqual(rows[0]['people'], ['A One', 'B Two'])
        self.assertTrue(rows[0]['extra']['citation_missing'])

    def test_column_takes_the_last_match_or_a_position(self):
        header = ['Year', 'Laureate', 'Laureate', '']
        self.assertEqual(prizes.column(header, 'laureate'), 2)
        self.assertEqual(prizes.column(header, -1), 3)
        self.assertIsNone(prizes.column(header, 'Citation'))

    def test_list_items_under_a_heading(self):
        rows = prizes.item_entries(ITEMS, below=['Recipients'])
        self.assertEqual(
            [(row['year'], row['title']) for row in rows],
            [
                (1911, 'A One, for the hydro-aeroplane.'),
                (1912, 'B Two, for a seaplane.'),
            ],
        )
        names = prizes.item_entries(ITEMS, below=['Past winners'], pattern=prizes.NAMES, label='P')
        self.assertEqual(len(names), 1)
        self.assertEqual(names[0]['title'], 'P 1949')
        self.assertEqual(names[0]['people'], ['A One', 'B Two', 'C Three'])

    def test_headings_under_a_heading(self):
        rows = prizes.heading_entries(ITEMS, below=['contests'], pattern=prizes.YEARS)
        self.assertEqual(
            [(row['year'], row['title']) for row in rows],
            [
                (2004, 'The First Prize'),
                (None, 'Second Prize'),
            ],
        )
        self.assertTrue(prizes.under('2004', [re.compile(r'^\d{4}$')]))

    def test_erdos_keeps_only_problems_with_a_prize(self):
        text = (
            '- number: "1"\n  prize: "$500"\n  status:\n    state: "open"\n\n'
            '- number: "2"\n  prize: "no"\n  status:\n    state: "proved"\n'
        )
        rows = prizes.erdos_entries(text)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['extra'], {'prize': '$500', 'state': 'open'})
        self.assertEqual(rows[0]['url'], 'https://www.erdosproblems.com/1')

    def test_agency_programmes(self):
        fields = {
            'title': 'ADEPT',
            'acronym': 'Agile Delivery',
            'alias': 'adept',
            'urls': ['/programs/adept'],
            'funding_year': 2010,
            'body': '<p>Power &amp; conversion.</p>',
            'status': 'Alumni',
            'program_type': [{'name': 'Focused'}],
        }
        row = prizes.arpa_e_entries([{'data': [{'attributes': {'fields': fields}}]}])[0]
        self.assertEqual((row['key'], row['year']), ('adept', 2010))
        self.assertEqual(row['title'], 'ADEPT: Agile Delivery')
        self.assertEqual(row['text'], 'Power & conversion.')
        node = {'view_node': '/research/programs/x-y', 'title': 'XY', 'summary': '<b>S</b>'}
        row = prizes.darpa_entries([node])[0]
        self.assertEqual((row['key'], row['text']), ('x-y', 'S'))
        card = (
            '<article class="program-teaser"><a href="/explore-funding/programs/one">'
            '<h3><span>ONE</span></h3><p class="program-short">What if?</p>'
            '<p class="news-acronym">Only New Example</p></a></article>'
        )
        row = prizes.arpa_h_entries(card)[0]
        self.assertEqual(row['title'], 'ONE: Only New Example')
        self.assertEqual(row['url'], 'https://arpa-h.gov/explore-funding/programs/one')

    def test_who_profiles(self):
        record = {
            'Id': 'abc',
            'DocumentTitle': 'TPP for a test',
            'Indication': 'Malaria',
            'IntendedUse': '<p>Diagnosis</p>',
            'PublicationDate': '2021-03-01T00:00:00Z',
            'URL': 'https://example.org/tpp',
            'WHO': True,
        }
        row = prizes.who_tpp_entries([{'value': [record]}])[0]
        self.assertEqual((row['key'], row['year'], row['title']), ('abc', 2021, 'TPP for a test'))
        self.assertEqual(row['text'], 'Malaria. Diagnosis')
        self.assertTrue(row['extra']['by_who'])

    def test_links_are_titled_by_their_own_text(self):
        page = (
            '<a href="/c/first-one">Learn more</a><a href="/c/first-one/">The First</a>'
            '<a href="https://x.org/c/second-one">Learn more</a><a href="/other">No</a>'
        )
        rows = prizes.link_entries(page, 'https://x.org', '/c/')
        self.assertEqual([row['title'] for row in rows], ['The First', 'second one'])


class WorklistTests(unittest.TestCase):
    LISTS = {
        'one': {'wave': 2, 'kind': 'honour', 'name': 'One', 'index': 'https://x.org/one'},
        'two': {'wave': 1, 'kind': 'honour', 'name': 'Two', 'index': 'https://x.org/two'},
    }

    def test_write_read_and_sizes(self):
        with tempfile.TemporaryDirectory() as out:
            rows = [prizes.entry('a', 'First', year=1990), prizes.entry('b', 'Second', year=2001)]
            self.assertEqual(prizes.write('one', rows, out, self.LISTS), 2)
            saved = prizes.read('one', out)
            self.assertEqual(saved[0]['list'], 'one')
            self.assertEqual(saved[0]['index'], 'https://x.org/one')
            table = prizes.sizes(out, self.LISTS)
            self.assertEqual([row['list'] for row in table], ['two', 'one'])
            self.assertIsNone(table[0]['entries'])
            self.assertEqual((table[1]['entries'], table[1]['years']), (2, '1990 to 2001'))

    def test_write_refuses_an_empty_list_or_a_repeated_key(self):
        with tempfile.TemporaryDirectory() as out:
            with self.assertRaises(ValueError):
                prizes.write('one', [], out, self.LISTS)
            twice = [prizes.entry('a', 'First'), prizes.entry('a', 'Again')]
            with self.assertRaises(ValueError):
                prizes.write('one', twice, out, self.LISTS)

    def test_every_list_is_described(self):
        for name, spec in prizes.LISTS.items():
            self.assertRegex(name, r'^[a-z0-9-]+$')
            self.assertIn(
                spec['kind'], ('honour', 'challenge', 'programme', 'published_target', 'goal_list')
            )
            self.assertTrue(spec['index'].startswith('https://'))
            self.assertTrue(callable(spec['read']))
            self.assertIn(spec['wave'], range(1, 17))


def goal(key, title, field='Space Engineering'):
    gap = {'name': 'A gap', 'description': 'Why it matters.', 'field': field}
    gap['url'] = 'https://example.org/gap'
    return prizes.entry(key, title, text=title + ' described.', extra={'gaps': [gap]})


def answer(outcome, **given):
    return {**{key: None for key in prizes.PLACEMENT['required']}, 'outcome': outcome, **given}


class PlacementTests(unittest.TestCase):
    def setUp(self):
        self.out = tempfile.TemporaryDirectory()
        self.addCleanup(self.out.cleanup)
        rows = [
            goal('a', 'Air-breathing launch'),
            goal('b', 'Domes'),
            goal('c', 'Other', 'Physics'),
        ]
        prizes.write('gap-map', rows, self.out.name)

    def place(self, call, **how):
        return prizes.place('gap-map', call=call, workers=1, out=self.out.name, **how)

    def test_chosen_by_key_or_by_the_lists_own_field(self):
        rows = prizes.read('gap-map', self.out.name)
        self.assertEqual(
            [row['key'] for row in prizes.chosen(rows, field='space engineering')], ['a', 'b']
        )
        self.assertEqual([row['key'] for row in prizes.chosen(rows, keys=['c'])], ['c'])
        with self.assertRaises(ValueError):
            prizes.chosen(rows, keys=['z'])
        with self.assertRaises(ValueError):
            prizes.chosen(rows, field='Botany')

    def test_the_prompt_shows_the_batch_and_every_published_title(self):
        seen = []

        def call(text):
            seen.append(text)
            return answer('not_added', reason='No end state.')

        done, failed = self.place(call, field='Space Engineering')
        self.assertEqual((len(done), failed), (2, {}))
        first, second = sorted(seen, key=lambda text: 'Key: b' in text)
        self.assertIn('ENTRIES OF THIS LIST PLACED BEFORE THIS ONE\nNone.', first)
        self.assertIn('- a: Air-breathing launch. Air-breathing launch described.', second)
        self.assertIn('Gap it would close: A gap. Why it matters.', first)
        self.assertIn('ROC. Rocketry', first)
        self.assertNotIn('Key: c', first + second)

    def test_the_questions_are_answered_before_the_outcome_and_kept(self):
        self.assertEqual(list(prizes.PLACEMENT['properties'])[:2], ['answers', 'outcome'])
        asked = prizes.PLACEMENT['properties']['answers']
        self.assertEqual(asked['required'], list(prizes.PLACE_QUESTIONS))
        given = {key: None for key in prizes.PLACE_QUESTIONS}
        given['end_state'] = ' A dome  holds pressure. '
        new = answer('new', title='T', field='AER', reason='r', answers=given)
        seen = []

        def call(text):
            seen.append(text)
            return new

        done, failed = self.place(call, keys=['b'])
        self.assertIn('ANSWER FIRST', seen[0])
        self.assertEqual(done[0]['answers']['end_state'], 'A dome holds pressure.')
        self.assertIsNone(done[0]['answers']['earlier_same'])
        lines = '\n'.join(prizes.placement_lines(done))
        self.assertIn('end state: A dome holds pressure.', lines)

    def test_new_covered_and_same_as_are_checked(self):
        new = answer('new', title='Pressurised surface habitat', field='AER', reason='Distinct.')
        done, failed = self.place(lambda text: new, keys=['b'])
        self.assertEqual(
            (done[0]['title'], done[0]['field'], failed), ('Pressurised surface habitat', 'AER', {})
        )
        saved = prizes.placements('gap-map', self.out.name)
        self.assertEqual(saved['b']['outcome'], 'new')
        self.assertIn(
            'new in AER: Pressurised surface habitat', '\n'.join(prizes.placement_lines(done))
        )
        for wrong in (
            answer('new', title='T', field='XXX', reason='r'),
            answer('new', title='T', field='none', reason='r'),
            answer('new', title='', field='AER', reason='r'),
            answer('covered', breakthrough='ZZZ-99', reason='r'),
            answer('same_as', same_as='c', reason='r'),
            answer('not_added', reason=''),
        ):
            done, failed = self.place(lambda text, wrong=wrong: wrong, keys=['b'])
            self.assertEqual((done, list(failed)), ([], ['b']))
        self.assertEqual(prizes.placements('gap-map', self.out.name)['b']['outcome'], 'new')
        same = answer('same_as', same_as='a', reason='One goal.')
        done, failed = self.place(lambda text: same, keys=['a', 'b'])
        self.assertEqual(list(failed), ['a'])
        self.assertEqual(done[0]['same_as'], 'a')

    def test_a_page_named_from_its_title_is_shown_in_full_and_asked_again(self):
        asked = []

        def call(text):
            asked.append(text)
            return answer('covered', breakthrough='ACT-07', reason='Its test would be met.')

        done, failed = self.place(call, keys=['a'])
        self.assertEqual(failed, {})
        self.assertEqual(done[0]['breakthrough'], 'ACT-07')
        self.assertEqual(len(asked), 2)
        self.assertIn('  ACT-07. ', asked[0])
        self.assertIn('\nACT-07. ', asked[1])
        self.assertNotIn('  ACT-07. ', asked[1])

    def test_a_list_kind_without_a_rule_is_refused(self):
        prizes.write('abel', [prizes.entry('2003/1', 'For a theorem')], self.out.name)
        done, failed = prizes.place('abel', call=lambda text: {}, workers=1, out=self.out.name)
        self.assertEqual(done, [])
        self.assertIn('no placement rule', failed['2003/1'])


class ProgrammeTests(unittest.TestCase):
    def test_ended_programmes_are_never_chosen_and_offices_select(self):
        rows = [
            prizes.entry('a', 'A', extra={'status': 'Current', 'office': 'Biological Office'}),
            prizes.entry('b', 'B', extra={'status': 'Completed', 'office': 'Biological Office'}),
            prizes.entry('c', 'C', extra={'status': 'Alumni'}),
            prizes.entry('d', 'D', extra={'status': 'Active'}),
        ]
        self.assertEqual([row['key'] for row in prizes.chosen(rows)], ['a', 'd'])
        picked = prizes.chosen(rows, field='biological office')
        self.assertEqual([row['key'] for row in picked], ['a'])
        with self.assertRaises(ValueError):
            prizes.chosen(rows, keys=['b'])

    def test_a_programme_shows_its_own_page_cut_to_the_limit(self):
        row = prizes.entry('a', 'A', text='Summary.', extra={'need': 'Need.', 'body': 'x' * 7000})
        text = prizes.details(row)
        self.assertTrue(text.startswith('What its own page says:\nNeed.\nxxx'))
        self.assertTrue(text.endswith(' [cut]'))
        self.assertEqual(prizes.details(prizes.entry('b', 'B')), '')


class ApplyTests(unittest.TestCase):
    def setUp(self):
        self.out = tempfile.TemporaryDirectory()
        self.addCleanup(self.out.cleanup)
        self.core = Path(self.out.name) / 'core'
        real = Path(prizes.records.CORE)
        (self.core / 'AER').mkdir(parents=True)
        field = json.loads((real / 'AER' / 'field.json').read_text())
        field['original_dispositions'] = []
        (self.core / 'AER' / 'field.json').write_text(json.dumps(field))
        (self.core / 'AER' / 'AER-02.json').write_text((real / 'AER' / 'AER-02.json').read_text())
        rows = [goal('a', 'Probes'), goal('b', 'Domes'), goal('c', 'Bubbles')]
        for row in rows:
            row['url'] = 'https://example.org/' + row['key']
            row['edition'] = '1.0'
        rows[1]['extra']['resources'] = [
            {'title': 'R', 'url': 'https://example.org/r', 'types': []}
        ]
        prizes.write('gap-map', rows, self.out.name)
        answers = {
            'a': answer('covered', breakthrough='AER-02', reason='Its test would be met.'),
            'b': answer('new', title='Pressurised habitats', field='AER', reason='Distinct.'),
            'c': answer('same_as', same_as='b', reason='One end state.'),
        }
        prizes.place(
            'gap-map',
            call=lambda text: next(a for k, a in answers.items() if f'Key: {k}\n' in text),
            workers=1,
            out=self.out.name,
            core=self.core,
        )

    def test_apply_creates_the_record_and_one_ledger_row_per_entry(self):
        how = {'out': self.out.name, 'core': self.core}
        self.assertEqual(len(prizes.unplaced('gap-map', **how)), 3)
        lines = prizes.apply('gap-map', **how)
        self.assertEqual(len(lines), 3)
        data = prizes.records.load(self.core)
        # The copied page's own sources are not in this small core; the new record adds none.
        self.assertEqual([p for p in prizes.records.check(data) if 'AER-03' in p], [])
        new = data['breakthroughs']['AER-03']
        self.assertEqual(new['title'], 'Pressurised habitats')
        self.assertIn('takes in the entry "Bubbles"', new['concept'][0]['text'])
        self.assertIn('https://example.org/r', new['concept'][0]['source_urls'])
        ledger = data['fields']['AER']['original_dispositions']
        self.assertEqual(
            [(row['status'], row['concept_ids']) for row in ledger],
            [
                ('covered', ['AER-02']),
                ('added', ['AER-03']),
                ('covered', ['AER-03']),
            ],
        )
        self.assertEqual(ledger[0]['original_title'], 'Gap Map 1.0: Probes')
        self.assertEqual(ledger[2]['url'], 'https://example.org/c')
        self.assertEqual(prizes.unplaced('gap-map', **how), [])
        again = prizes.apply('gap-map', **how)
        self.assertTrue(all('already in the ledger' in line for line in again))
        self.assertEqual(len(prizes.records.load(self.core)['breakthroughs']), 2)

    def test_state_goals_proposes_one_statement_per_covering_page(self):
        class Pages:
            STATEMENTS = 8
            applied = []
            page = {'id': 'AER-02', 'version': 3, 'references': [{'id': 1, 'url': 'https://x.org'}]}
            page['goal'] = {'statements': [{}, {}]}

            def load(self, identifier):
                return self.page

            def apply(self, identifier, path):
                self.applied.append(json.loads(Path(path).read_text()))
                return f'{identifier}: applied'

        pages = Pages()
        how = {'out': self.out.name, 'pages': pages, 'core': self.core}
        prizes.apply('gap-map', out=self.out.name, core=self.core)
        lines = prizes.state_goals('gap-map', **how)
        self.assertEqual(lines, ['AER-02: applied', 'AER-03: no page yet; write it first'])
        proposal = pages.applied[0]
        self.assertEqual((proposal['id'], proposal['version']), ('AER-02', 3))
        self.assertEqual(proposal['new_references'][0]['url'], 'https://example.org/gap')
        self.assertEqual(proposal['new_references'][0]['title'], 'A gap')
        statement = proposal['operations'][0]['statement']
        self.assertEqual((statement['quote'], statement['ref']), ('Probes described.', 2))
        self.assertIn('“Probes”', statement['context'])
        pages.page['goal']['statements'] = [{}] * 8
        lines = prizes.state_goals('gap-map', **how)
        self.assertIn('has 8 goal statements', lines[0])
        pages.page['goal']['statements'] = [{'quote': 'Probes described.'}, {}]
        lines = prizes.state_goals('gap-map', **how)
        self.assertIn('already states the passage', lines[0])
        # Once confirm finds the page no longer covers the entry, nothing is added, unless the
        # owner kept it there.
        pages.page['goal']['statements'] = [{}, {}]
        confirmed = {'key': 'a', 'recorded_on': 'AER-02', 'holds': False}
        folder = Path(self.out.name) / 'placements'
        (folder / 'gap-map.confirm.jsonl').write_text(json.dumps(confirmed) + '\n')
        lines = prizes.state_goals('gap-map', **how)
        self.assertIn('AER-02: the page no longer covers a; none added', lines)
        placed = prizes.placements('gap-map', self.out.name)
        placed['a']['review'] = {'kept': True}
        text = ''.join(json.dumps(line) + '\n' for line in placed.values())
        (folder / 'gap-map.jsonl').write_text(text)
        lines = prizes.state_goals('gap-map', **how)
        self.assertEqual(lines[0], 'AER-02: applied')

    def test_confirm_asks_again_with_the_recorded_page_shown_in_full(self):
        how = {'out': self.out.name, 'core': self.core}
        prizes.apply('gap-map', **how)
        asked = []

        def call(text):
            asked.append(text)
            if 'Key: a\n' in text:
                return answer('covered', breakthrough='AER-02', reason='Still its test.')
            return answer('new', title='T', field='AER', reason='Narrower now.')

        lines, failed = prizes.confirm('gap-map', call=call, workers=1, **how)
        self.assertEqual(failed, {})
        # b and c sit on AER-03, which has no page yet, so only a is asked about.
        self.assertEqual([(line['key'], line['holds']) for line in lines], [('a', True)])
        self.assertIn('\nAER-02. ', asked[0])
        self.assertIn('ENTRIES OF THIS LIST PLACED BEFORE THIS ONE\nNone.', asked[0])
        self.assertNotIn('Key: b', asked[0])
        saved = prizes.confirmations('gap-map', self.out.name)
        self.assertEqual(saved['a']['recorded_on'], 'AER-02')

    def test_an_entry_not_added_is_recorded_on_its_home_field(self):
        how = {'out': self.out.name, 'core': self.core}
        left = answer('not_added', reason='A dataset, with no end state.')
        prizes.place('gap-map', keys=['a'], call=lambda text: left, workers=1, **how)
        with self.assertRaises(ValueError):
            prizes.apply('gap-map', keys=['a'], **how)
        placed = prizes.placements('gap-map', self.out.name)
        placed['a']['home'] = 'AER'
        text = ''.join(json.dumps(line) + '\n' for line in placed.values())
        (Path(self.out.name) / 'placements' / 'gap-map.jsonl').write_text(text)
        self.assertEqual(
            prizes.apply('gap-map', keys=['a'], **how), ['a: not added, recorded on AER']
        )
        ledger = prizes.records.load(self.core)['fields']['AER']['original_dispositions']
        self.assertEqual([(r['status'], r['concept_ids']) for r in ledger], [('not_added', [])])
        again = prizes.apply('gap-map', keys=['a'], **how)
        self.assertEqual(again, ['a: already in the ledger (None)'])

    def test_a_new_field_starts_empty_and_takes_new_records(self):
        prizes.records.new_field('ECL', 'Ecology', 'Ecosystems.', 'Gap Map entries.', self.core)
        data = prizes.records.load(self.core)
        self.assertEqual(data['fields']['ECL']['boundaries'], 'Ecosystems.')
        self.assertNotEqual(data['fields']['ECL']['color'], data['fields']['AER']['color'])
        # The copied AER-02 cites sources this small core lacks; nothing else is wrong.
        self.assertEqual([p for p in prizes.records.check(data) if 'AER-02' not in p], [])
        identifier = prizes.records.new_breakthrough(
            'ECL', 'Tipping-point forecasts', core=self.core
        )
        self.assertEqual(identifier, 'ECL-01')
        with self.assertRaises(FileExistsError):
            prizes.records.new_field('ECL', 'Other', 's', 'r', self.core)
        with self.assertRaises(ValueError):
            prizes.records.new_field('ECX', 'ecology', 's', 'r', self.core)

    def test_apply_refuses_what_is_not_decided(self):
        how = {'out': self.out.name, 'core': self.core}
        with self.assertRaises(ValueError):
            prizes.apply('gap-map', keys=['c'], **how)
        none = answer('new', title='T', field='none', new_field='Ecology', reason='r')
        prizes.place('gap-map', keys=['b'], call=lambda text: none, workers=1, **how)
        with self.assertRaises(ValueError):
            prizes.apply('gap-map', keys=['b'], **how)


if __name__ == '__main__':
    unittest.main()
