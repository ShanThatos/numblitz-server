"""A tiny stand-in for the Supabase REST API that serves the test tricks."""

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from tricks import TRICKS


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        url = urlparse(self.path)
        name = parse_qs(url.query).get("name", [""])[0].removeprefix("eq.")
        found = TRICKS.get(name) if url.path == "/rest/v1/mathgen_models" else None
        if found:
            status, body = 200, found
        else:
            status, body = 406, {
                "code": "PGRST116",
                "details": "The result contains 0 rows",
                "hint": None,
                "message": "JSON object requested, multiple (or no) rows returned",
            }
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


def start_fake_supabase():
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server
