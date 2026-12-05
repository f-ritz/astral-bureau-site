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
premium_slugs = ["single-system-report", "single-system-synastry", "comprehensive-report", "comprehensive-synastry", "report-consultation", "electional-one-year", "electional-extended"]
routes = ["/", "/intake.html?service=five-card", "/intake.html?service=outlook", "/intake.html?service=written", "/intake.html?service=live", *[f"/intake.html?service={slug}" for slug in premium_slugs], "/intake-complete.html", "/privacy.html", "/terms.html", "/service-policy.html"]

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
                response = page.goto(base + route, wait_until="domcontentloaded", timeout=20000)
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
                    assert page.locator(".nav a").count() == 8
                    cards = page.locator(".services-grid .service-card")
                    assert cards.count() == 11
                    assert "Five-Card Reading" in cards.nth(0).inner_text()
                    assert "$22" in cards.nth(0).inner_text()
                    assert "Five-Year Outlook" in cards.nth(1).inner_text()
                    assert "$28" in cards.nth(1).inner_text()
                    assert page.locator(".service-cta").count() == 11
                    expected = [
                        "/intake.html?service=five-card",
                        "/intake.html?service=outlook",
                        "/intake.html?service=written",
                        None,  # The coming-soon live service is intentionally not a link.
                    ]
                    assert [cards.nth(i).get_attribute("href") for i in range(4)] == expected
                    assert "COMING SOON" in cards.nth(3).inner_text()
                    for idx in range(3):
                        assert "EST. DELIVERY · 1 WEEK" in cards.nth(idx).inner_text()
                    expected_premium_prices = ["$125", "$188", "$280", "$440", "$791", "$1,340", "$2,240"]
                    for idx, price in enumerate(expected_premium_prices, start=4):
                        assert price in cards.nth(idx).inner_text()
                        assert f"EST. DELIVERY · {3 if idx >= 9 else 2} WEEKS" in cards.nth(idx).inner_text()
                        assert "COMING SOON" in cards.nth(idx).inner_text()
                        assert cards.nth(idx).get_attribute("href") is None
                    assert page.locator(".service-card a").count() == 0, "avoid nested clickable links"
                    faq = page.locator(".faq-items details").filter(has=page.locator("summary", has_text="How do I book or pay?"))
                    assert "Each product lists its estimated delivery time." in faq.text_content()
                if route != "/":
                    nav = page.locator(".legal-header .legal-nav a")
                    assert nav.count() == 8, (width, route, "inconsistent page navigation")
                if route.startswith("/intake.html?"):
                    assert page.locator('label[for="client-name"]').count() == 1
                    assert page.locator('label[for="client-email"]').count() == 1
                    assert page.locator("fieldset[disabled]").count() == 6
                    assert page.locator("form").count() == 1
                    assert page.locator(".intake-submit button").is_disabled()
                    assert page.locator('input[id="adult-confirmation"]').count() == 1
                    if route.endswith("live") or any(route.endswith(slug) for slug in premium_slugs):
                        assert "COMING SOON" in page.locator("#intake-notice-title").inner_text()
                    else:
                        assert page.locator("#intake-notice-title").inner_text() in {"Your reading request", "Ordering is temporarily unavailable"}
                    if route.endswith("five-card"):
                        assert "Five-Card Reading" in page.locator("#intake-order-heading").inner_text()
                        assert "$22" in page.locator("#service-price").inner_text()
                        assert "Within 1 week of complete intake and payment" in page.locator("#service-delivery").inner_text()
                        assert page.locator("#card-fields").is_visible()
                        assert not page.locator("#outlook-fields").is_visible()
                        assert not page.locator("#additional-questions").is_visible()
                    if route.endswith("outlook"):
                        assert "$28" in page.locator("#service-price").inner_text()
                        assert page.locator("#outlook-fields").is_visible()
                        assert not page.locator("#card-fields").is_visible()
                        assert "Within 1 week of complete intake and payment" in page.locator("#service-delivery").inner_text()
                    if route.endswith("written"):
                        assert "$35" in page.locator("#service-price").inner_text()
                        assert page.locator("#additional-questions").is_visible()
                        assert "Within 1 week of complete intake and payment" in page.locator("#service-delivery").inner_text()
                    if route.endswith("live"):
                        assert "$53" in page.locator("#service-price").inner_text()
                        assert not page.locator("#live-fields").is_visible()
                if any(route.endswith(slug) for slug in premium_slugs):
                    assert not page.locator("#contact-fields").is_visible()
                    assert not page.locator("#agreement-fields").is_visible()
            page.close()
            print(f"PASS: {width}px (all pages)")
        browser.close()
finally:
    server.shutdown()
