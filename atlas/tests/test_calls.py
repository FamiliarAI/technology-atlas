import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path

from atlas import calls


def call(folder, model, response=None, stdout='', stderr=''):
    folder.mkdir(parents=True)
    (folder / 'model.json').write_text(json.dumps(model))
    (folder / 'prompt.md').write_text('THE LIST\nDARPA programmes, current.\n\nTHE ENTRY\n')
    (folder / 'stdout.log').write_text(stdout)
    (folder / 'stderr.log').write_text(stderr)
    if response is not None:
        (folder / 'response.json').write_text(json.dumps(response))


class CallsTests(unittest.TestCase):
    def test_responses_are_kept_without_prompts_and_failures_say_why(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            page, lists, out = tmp / 'page', tmp / 'calls', tmp / 'out'
            run = page / 'MAS-30-results-20261203T015133449537Z'
            call(run / 'judge-2', {'provider': 'codex', 'model': 'gpt-6-astra'}, {'verdict': 'met'})
            call(run / 'judge-10', {'provider': 'codex', 'model': 'gpt-6-astra'}, {'verdict': 'no'})
            refused = '{"type":"turn.failed","error":{"message":"limited access"}}\n'
            call(run / 'find', {'provider': 'codex', 'model': 'gpt-6-astra'}, stdout=refused)
            call(
                page / 'MNE-15-define-20261203T015042488931Z' / 'attempt-1',
                {'provider': 'claude', 'model': 'opus', 'effort': 'high'},
                stdout='{"type":"result","result":"API Error: flagged"}\n',
            )
            (page / 'notes.log').write_text('not a run')
            call(
                lists / 'amped-20261202T211846300610Z', {'model': 'gpt-6.2-sol'}, {'outcome': 'new'}
            )
            names = [('DARPA programmes', 'darpa')]
            files, count, _ = calls.write(calls.collect(page, lists, names), out)
            self.assertEqual((files, count), (3, 5))
            rows = [
                json.loads(x) for x in (out / 'pages' / 'MAS-30.jsonl').read_text().splitlines()
            ]
            self.assertEqual([r['call'] for r in rows], ['find', 'judge-2', 'judge-10'])
            self.assertEqual(rows[0]['failure'], 'limited access')
            self.assertEqual(rows[1]['at'], '2026-12-03T01:51:33Z')
            self.assertEqual(rows[1]['step'], 'results')
            self.assertNotIn('prompt', rows[1])
            mne = json.loads((out / 'pages' / 'MNE-15.jsonl').read_text())
            self.assertEqual((mne['model'], mne['failure']), ('opus', 'API Error: flagged'))
            placed = json.loads((out / 'lists' / 'darpa.jsonl').read_text())
            self.assertEqual((placed['key'], placed['response']), ('amped', {'outcome': 'new'}))
            (out / 'pages' / 'OLD-01.jsonl').write_text('{}\n')
            calls.write(calls.collect(page, lists, names), out)
            self.assertFalse((out / 'pages' / 'OLD-01.jsonl').exists())

    def test_after_a_run_only_the_touched_files_are_rewritten(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            page, lists, out = tmp / 'page', tmp / 'calls', tmp / 'out'
            model = {'provider': 'codex', 'model': 'gpt-6.2-sol'}
            call(page / 'AER-01-define-20261101T000000Z' / 'attempt-1', model, {'n': 1})
            call(page / 'AER-02-define-20261101T000000Z' / 'attempt-1', model, {'n': 2})
            call(page / 'AER-02-results-20261203T020000Z' / 'judge-1', model, {'n': 3})
            call(lists / 'amped-20261101T000000Z', model, {'outcome': 'new'})
            (out / 'pages').mkdir(parents=True)
            (out / 'pages' / 'AER-01.jsonl').write_text('kept\n')
            names = [('DARPA programmes', 'darpa')]
            done = calls.after_run('2026-12-03T01:00:00Z', page, lists, out, names)
            self.assertEqual(done, ['pages/AER-02.jsonl'])
            self.assertEqual((out / 'pages' / 'AER-01.jsonl').read_text(), 'kept\n')
            rows = (out / 'pages' / 'AER-02.jsonl').read_text().splitlines()
            self.assertEqual([json.loads(r)['response']['n'] for r in rows], [2, 3])
            self.assertFalse((out / 'lists').exists())
            call(lists / 'amped-20261203T020500Z', model, {'outcome': 'covered'})
            done = calls.after_run('2026-12-03T02:01:00Z', page, lists, out, names)
            self.assertEqual(done, ['lists/darpa.jsonl'])
            self.assertEqual(len((out / 'lists' / 'darpa.jsonl').read_text().splitlines()), 2)

    def test_a_failure_to_keep_responses_never_fails_the_run(self):
        with tempfile.TemporaryDirectory() as tmp:
            page = Path(tmp) / 'page'
            call(page / 'AER-01-define-20261203T020000Z' / 'attempt-1', {'model': 'x'}, {})
            out = Path(tmp) / 'file'
            out.write_text('not a folder')
            with redirect_stdout(io.StringIO()) as said:
                self.assertEqual(calls.after_run('2026-12-03T00:00:00Z', page, page, out, []), [])
            self.assertIn('responses not updated', said.getvalue())


if __name__ == '__main__':
    unittest.main()
