import json
import tempfile
import unittest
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


if __name__ == '__main__':
    unittest.main()
