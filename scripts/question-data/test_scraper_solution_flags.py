"""Regression cases for real placeholder and answer-only card layouts. Offline only."""
import importlib.util
from pathlib import Path
import unittest
ROOT=Path(__file__).resolve().parents[2]

def script(name):
    spec=importlib.util.spec_from_file_location('test_'+name,ROOT/f'pyqbox_scraper_{name}.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module

def card(solution):
    body='' if solution is None else '<div class="soln">'+solution+'</div>'
    return '''<article data-q="REGRESSION-1" data-year="2026" data-type="single" data-key="A">
<div class="q-head"><span class="q-paper">Regression paper</span></div>
<h2 class="qtitle">What is the sum of two and two?</h2>
<ul class="opts"><li><button class="opt"><span class="opt-key">A</span><div>4</div></button></li><li><button class="opt"><span class="opt-key">B</span><div>5</div></button></li></ul>
<details class="reveal"><summary>Show answer</summary><p class="answer">Correct option: A</p>'''+body+'</details></article>'

class ScraperSolutionFlags(unittest.TestCase):
    def test_real_card_layouts(self):
        cases=[
            ('answer key only',None,False),
            ('coming soon','_Solution coming soon._',False),
            ('formatted coming soon','<p><em>Solution coming soon.</em></p>',False),
            ('explicit missing','<p>No Solution Available</p>',False),
            ('unavailable','Solution unavailable.',False),
            ('worked explanation','<p>Adding two to two gives four: 2 + 2 = 4.</p>',True),
            ('image explanation','<img src="https://example.com/worked-solution.png">',True),
            ('phrase within real reasoning','<p>No solution available in the original key; adding 2 and 2 gives 4.</p>',True),
        ]
        for name in ['v4','turbo']:
            module=script(name)
            for label,solution,expected in cases:
                with self.subTest(scraper=name,case=label):
                    if name=='v4':record,error,_=module.parse_question_card(card(solution),'/test/subject/chapter/')
                    else:record,error,_=module.parse_card_worker((card(solution),'/test/subject/chapter/'))
                    self.assertIsNotNone(record,error)
                    self.assertEqual(record['has_solution'],'TRUE' if expected else 'FALSE')
                    self.assertEqual(record['correct_answer'],'A')
                    if expected:self.assertTrue(record['solution_text'] or record['solution_images']!='[]')
if __name__=='__main__':unittest.main()
