#!/usr/bin/env python3
"""Zero-dependency local HTTP server for the D:\\legacy Modernization Portal.

Usage:
    py serve.py
    py serve.py --port 8080 --open
"""

from __future__ import annotations

import argparse
import functools
import http.server
import json
import mimetypes
import socketserver
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent


class LegacyPortalHandler(http.server.SimpleHTTPRequestHandler):
    """Static handler with clean modern MIME types and no-cache dev headers."""

    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".mjs": "application/javascript; charset=utf-8",
        ".js": "application/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".md": "text/markdown; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".svg": "image/svg+xml",
        ".gif": "image/gif",
        ".au": "audio/basic",
        ".map": "text/plain; charset=utf-8",
        ".test": "text/plain; charset=utf-8",
    }

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, must-revalidate")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        super().end_headers()


class ThreadingHTTPServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def main() -> None:
    parser = argparse.ArgumentParser(description="Serve the Legacy Modernization Portal locally.")
    parser.add_argument("--host", default="127.0.0.1", help="Bind address (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8000, help="Port number (default: 8000)")
    parser.add_argument("--open", action="store_true", help="Open the portal in the default web browser")
    args = parser.parse_args()

    catalog_path = ROOT / "projects.json"
    count = 0
    if catalog_path.exists():
        try:
            count = len(json.loads(catalog_path.read_text(encoding="utf-8")).get("projects", []))
        except Exception:
            count = 0

    handler = functools.partial(LegacyPortalHandler, directory=str(ROOT))
    url = f"http://{args.host}:{args.port}/index.html"

    with ThreadingHTTPServer((args.host, args.port), handler) as httpd:
        print(f"Legacy Modernization Portal ({count} projects)")
        print(f"Serving {ROOT}")
        print(f"Open:   {url}")
        print("Press Ctrl+C to stop.")
        if args.open:
            webbrowser.open(url)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nServer stopped.")


if __name__ == "__main__":
    main()
