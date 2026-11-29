#!/usr/bin/env python3
"""Browser-based smoke tests: ensure mobile pages stay usable without sideways scrolling."""
from functools import partial
from shutil import which
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1] / "public"
class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

server = ThreadingHTTPServer(
    ("127.0.0.1", 0),
    partial(QuietHandler, directory=str(ROOT)),
)
thread = Thread(target=server.serve_forever, daemon=True)
thread.start()
base = f"http://127.0.0.1:{server.server_port}"
sizes = [320, 360, 390, 430, 600, 768, 1024]
routes = ["/", "/intake.html", "/privacy.html", "/terms.html", "/service-policy.html"]

try:
    with sync_playwright() as playwright:
        chrome = which("google-chrome") or which("google-chrome-stable")
        assert chrome, "GitHub runner must provide system Chrome"
        browser = playwright.chromium.launch(executable_path=chrome, headless=True, args=["--no-sandbox"])
        for width in sizes:
            page = browser.new_page(
                viewport={"width": width, "height": 850},
                is_mobile=width <= 600,
                has_touch=width <= 600,
            )
            for route in routes:
                response = page.goto(base + route, wait_until="networkidle")
                assert response and response.status == 200, (width, route, "not served")
                assert page.locator('link[rel="icon"][href="/favicon.svg"]').count() == 1, (width, route, "favicon missing")
                dimensions = page.evaluate("""() => ({
                    scroll: document.documentElement.scrollWidth,
                    visible: document.documentElement.clientWidth,
                    body: document.body.scrollWidth
                })""")
                assert dimensions["scroll"] <= dimensions["visible"] + 1, (width, route, dimensions)
                assert dimensions["body"] <= dimensions["visible"] + 1, (width, route, dimensions)
                assert page.locator("h1").is_visible(), (width, route, "heading hidden")
                if route == "/":
                    assert page.get_by_text("$17", exact=True).count() == 0
                    assert page.get_by_text("$28", exact=True).is_visible()
                    assert page.locator(".nav a").count() == 4
                if route == "/intake.html":
                    assert page.locator('label[for="client-name"]').count() == 1
                    assert page.locator("fieldset[disabled]").count() == 3
                    assert page.locator("form").count() == 0, "preview must not submit data"
                    assert page.locator(".intake-submit button").is_disabled()
                    assert page.locator(".intake-order-meta").get_by_text("5 business days after complete intake").is_visible()
            page.close()
            print(f"PASS: {width}px (all pages)")
        browser.close()
finally:
    server.shutdown()
