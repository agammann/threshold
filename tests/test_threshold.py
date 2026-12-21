import json
import subprocess
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path
from threshold import compare, visit_notes
class Tests(unittest.TestCase):
 def test_example_summary(self):
  root = Path(__file__).resolve().parents[1]
  output = subprocess.check_output([sys.executable, 'threshold.py', 'examples/route.json', 'examples/criteria.json'], cwd=root, text=True)
  self.assertIn('1 within, 1 outside, 1 unknown, 0 no criterion', output)
  self.assertIn('Missing measurements: 1', output)
  self.assertIn('Is the minimum turning space at least 150 cm?', output)
  self.assertIn('not an access or safety guarantee', output)
  labels = [line.split(':')[0] for line in output.splitlines() if line.startswith('- ')]
  self.assertEqual(labels, ['- maximum step height', '- minimum turning space', '- minimum clear width'])
 def test_missing_measurements_count_independently_of_criteria(self):
  summary, lines = visit_notes({'width_cm': {'value': 90}}, {'step_cm': 0})
  self.assertIn('1 unknown, 2 no criterion. Missing measurements: 2', summary)
  self.assertIn('Is the maximum step height at most 0 cm?', lines[0])
  self.assertIn('unknown measurement', lines[2])
  self.assertNotIn(' cm?', lines[2])
 def test_directions_and_boundaries(self):
  card={k:{'value':v,'date':'2026-01-01','source':'photo'} for k,v in [('width_cm',90),('step_cm',2),('turn_cm',150)]}
  r=compare(card,{'width_cm':90,'step_cm':1,'turn_cm':150},date(2026,1,2))
  self.assertIn('within',r[0]); self.assertIn('outside',r[1]); self.assertIn('within',r[2])
 def test_missing_and_null_are_unknown(self):
  for card in [{},{'width_cm':None},{'width_cm':{}},{'width_cm':{'value':None}}]:
   with self.subTest(card=card): self.assertIn('unknown',compare(card,{'width_cm':80})[0])
  for criteria in [{},{'width_cm':None}]: self.assertIn('no criterion',compare({},criteria)[0])
 def test_zero_is_valid(self):
  self.assertIn('within',compare({'step_cm':{'value':0}},{'step_cm':0})[1])
 def test_provenance(self):
  r=compare({'width_cm':{'value':80,'date':'2099-01-01'},'step_cm':{'value':0}}, {'width_cm':80,'step_cm':0}, date(2026,1,1)); self.assertIn('future date',r[0]); self.assertIn('source unknown',r[0]); self.assertIn('date unknown',r[1])
 def test_stale_measurement_and_unknown_are_reported_without_criteria(self):
  result = compare({'width_cm': {'value': 90, 'date': '2020-01-15', 'source': 'Fictional tape'}}, {}, date(2026, 1, 1))
  for text in ('no criterion', '90 cm', 'over a year old', 'Fictional tape'):
   self.assertIn(text, result[0])
  self.assertNotIn('within', result[0])
  self.assertIn('unknown measurement', result[2])

 def test_non_calendar_date_or_non_text_source_is_unconfirmed(self):
  for raw_date in ('20260101', '2026-02-30', '0000-01-01', 20260101):
   with self.subTest(raw_date=raw_date):
    result = compare({'width_cm': {'value': 90, 'date': raw_date, 'source': '  '}}, {'width_cm': 80}, date(2026, 1, 1))
    self.assertIn('date unknown or invalid', result[0])
    self.assertIn('source unknown', result[0])

 def test_invalid_measurements_even_without_criterion(self):
  for v in [-1,True,'90',float('nan'),float('inf'),float('-inf')]:
   with self.subTest(v=v):
    with self.assertRaisesRegex(ValueError,'invalid measurement'): compare({'width_cm':{'value':v}}, {})
 def test_invalid_criteria(self):
  for v in [-1,True,'90',float('nan'),float('inf'),float('-inf')]:
   with self.subTest(v=v):
    with self.assertRaisesRegex(ValueError,'invalid criterion'): compare({}, {'width_cm':v})
 def test_invalid_measurement_object(self):
  for v in [False,0,'x',[]]:
   with self.subTest(v=v):
    with self.assertRaisesRegex(ValueError,'invalid measurement object'): compare({'width_cm':v},{})
 def test_cli_route_names(self):
  with tempfile.TemporaryDirectory() as temp:
   route = Path(temp) / 'route.json'
   def run(card):
    route.write_text(json.dumps(card), encoding='utf-8')
    return subprocess.run([sys.executable, 'threshold.py', route, 'examples/criteria.json'],
                          capture_output=True, text=True)

   for name in (0, 1.5, False, [], {}):
    with self.subTest(name=name):
     result = run({'route': name, 'width_cm': {'value': 90}})
     self.assertEqual(result.returncode, 2)
     self.assertEqual(result.stdout, '')
     self.assertRegex(result.stderr, r'Error: .*route name.*text')
     self.assertNotIn('Traceback', result.stderr)

   for name in (None, '', '  '):
    self.assertIn('Route: unnamed\n', run({'route': name}).stdout)

   for card in ({'width_cm': None}, {'route': None}, {'route': ''}, {'route': 'West entry'}):
    with self.subTest(card=card):
     result = run(card)
     self.assertEqual(result.returncode, 0, result.stderr)
     self.assertIn('VISIT NOTES', result.stdout)
     if card.get('route'):
      self.assertIn('Route: West entry', result.stdout)

 def test_cli_rejects_nonfinite_json_and_overflow(self):
  for number in ['NaN','Infinity','-Infinity','1e999']:
   with self.subTest(number=number), tempfile.TemporaryDirectory(dir=".") as temp:
    route=Path(temp)/'route.json'; criteria=Path(temp)/'criteria.json'
    route.write_text('{"width_cm":{"value":'+number+'}}'); criteria.write_text('{}')
    p=subprocess.run([sys.executable,'threshold.py',str(route),str(criteria)],capture_output=True,text=True)
    self.assertEqual(p.returncode,2); self.assertNotIn('VISIT NOTES',p.stdout); self.assertIn('Error:',p.stderr)
