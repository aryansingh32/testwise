import json
import unittest
from PIL import Image
from build import OUTPUT, TIMINGS

class AssetContract(unittest.TestCase):
    def test_manifest_and_decoding(self):
        manifest = json.loads((OUTPUT / 'manifest.json').read_text())
        self.assertEqual(set(manifest['animations']), set(TIMINGS))
        for name, animation in manifest['animations'].items():
            self.assertEqual(len(animation['frames']), len(TIMINGS[name]))
            for frame in animation['frames']:
                self.assertGreater(frame['durationMs'], 0)
                for size, file in frame['assets'].items():
                    with Image.open(OUTPUT / file) as image:
                        image.load()
                        self.assertEqual(image.size, (int(size), int(size)))
                        self.assertEqual(image.mode, 'RGBA')
                        self.assertEqual(image.getchannel('A').getextrema(), (0, 255))
    def test_one_shots_do_not_loop(self):
        manifest = json.loads((OUTPUT / 'manifest.json').read_text())
        for name, animation in manifest['animations'].items():
            self.assertEqual(animation['loop'], name in ('Walking', 'Idle_and_Blinking'))

if __name__ == '__main__':
    unittest.main()
