"""Build transparent pet frames without altering masters. Requires Pillow."""
import json
import re
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'Testwise_Animations_Pack'
OUTPUT = ROOT / 'apps/mobile/assets/pet'
REPORT = ROOT / 'docs/pet'
SIZES = (128, 256, 512)
TIMINGS = {
    'Greetings': [180, 110, 100, 130, 110, 130, 110, 130, 180, 260],
    'Idle_and_Blinking': [2800, 100, 80, 100, 140, 1800],
    'Jump_and_Landing': [160, 100, 100, 140, 120, 100, 130, 240],
    'Pointing_Left': [150, 120, 120, 140, 180, 900],
    'Pointing_Right': [150, 120, 120, 140, 180, 900],
    'Walking': [110] * 8,
    'Corner_Peeking': [140, 120, 120, 160, 160, 180, 160, 800],
    'Corner_Hiding': [180, 140, 140, 120, 120, 180],
    'Celebration': [140, 110, 110, 150, 160, 120, 120, 160, 160, 300],
    'Thinking': [200, 220, 400, 600, 180, 280],
}

def build():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    REPORT.mkdir(parents=True, exist_ok=True)
    manifest = {'version': 1, 'format': 'lossless-webp', 'sizes': SIZES, 'animations': {}}
    inventory = []
    sheet = Image.new('RGB', (1280, 10 * 154), '#e5e7eb')
    draw = ImageDraw.Draw(sheet)
    for row, name in enumerate(TIMINGS):
        files = sorted((SOURCE / name).glob('*.png'), key=lambda p: int(re.search(r'Frame_(\d+)', p.name)[1]))
        numbers = [int(re.search(r'Frame_(\d+)', p.name)[1]) for p in files]
        assert numbers == list(range(1, len(TIMINGS[name]) + 1)), f'Unexpected sequence: {name}'
        frames = []
        for index, path in enumerate(files):
            with Image.open(path) as source:
                assert source.mode == 'RGBA', f'Missing alpha: {path}'
                assert source.getchannel('A').getextrema() == (0, 255), f'Invalid transparency: {path}'
                # Preserve authored relative placement: per-frame tight crops would
                # erase jump displacement and produce changing apparent body sizes.
                inventory.append({'file': str(path.relative_to(ROOT)), 'dimensions': source.size,
                                  'alphaBounds': source.getchannel('A').getbbox(), 'bytes': path.stat().st_size})
                variants = {}
                for size in SIZES:
                    canvas = Image.new('RGBA', (size, size))
                    image = source.copy()
                    image.thumbnail((size, size), Image.Resampling.LANCZOS)
                    canvas.alpha_composite(image, ((size-image.width)//2, size-image.height))
                    target = OUTPUT / str(size) / name / f'{index + 1:02}.webp'
                    target.parent.mkdir(parents=True, exist_ok=True)
                    canvas.save(target, 'WEBP', lossless=True, method=6)
                    variants[str(size)] = str(target.relative_to(OUTPUT))
                    if size == 128:
                        sheet.paste(canvas, (index * 128, row * 154 + 24), canvas)
                frames.append({'durationMs': TIMINGS[name][index], 'assets': variants})
        draw.text((4, row * 154 + 4), name, fill='#111827')
        manifest['animations'][name] = {'frames': frames, 'loop': name in ('Walking', 'Idle_and_Blinking'),
            'anchor': [0.5, 1], 'canvas': 'square', 'next': 'Idle_and_Blinking',
            'thinkingHoldFrames': [1, 2, 3] if name == 'Thinking' else None}
    (OUTPUT / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    (REPORT / 'asset-inventory.json').write_text(json.dumps(inventory, indent=2) + '\n')
    sheet.save(REPORT / 'contact-sheet.jpg', quality=93)
    sizes = {str(size): sum(p.stat().st_size for p in (OUTPUT / str(size)).rglob('*.webp')) for size in SIZES}
    print(json.dumps({'frames': len(inventory), 'masterBytes': sum(f['bytes'] for f in inventory), 'productionBytes': sizes}))

if __name__ == '__main__':
    build()
