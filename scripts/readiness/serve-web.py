"""Local SPA preview of the existing Expo web export; never a production server.
Run from any directory: python3 scripts/readiness/serve-web.py [port] [host]
Requires apps/mobile/dist-readiness (expo export --platform web --output-dir dist-readiness).
"""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlsplit
import sys

ROOT = Path(__file__).resolve().parents[2] / 'apps/mobile/dist-readiness'

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def do_GET(self):
        target = Path(self.translate_path(urlsplit(self.path).path))
        if not target.is_file():
            # Missing assets must fail visibly rather than receiving HTML as JavaScript.
            if target.suffix:
                self.send_error(404)
                return
            self.path = '/index.html'
        super().do_GET()

if __name__ == '__main__':
    if not (ROOT / 'index.html').is_file():
        raise SystemExit('Export the learner web app before starting the preview.')
    host = sys.argv[2] if len(sys.argv) > 2 else '127.0.0.1'
    ThreadingHTTPServer((host, int(sys.argv[1]) if len(sys.argv) > 1 else 8081), Handler).serve_forever()
