#!/usr/bin/env python3
"""Verify published legal-policy promises and written checkout links."""
from pathlib import Path
root = Path(__file__).resolve().parents[1] / "public"
privacy = (root / "privacy.html").read_text(encoding="utf-8")
refunds = (root / "refunds.html").read_text(encoding="utf-8")
service = (root / "service-policy.html").read_text(encoding="utf-8")
intake = (root / "intake.html").read_text(encoding="utf-8")
home = (root / "index.html").read_text(encoding="utf-8")

assert 'mailto:privacy@astralbureau.com' in privacy, "Privacy email missing"
assert '12 months after the service is completed' in privacy, "12-month retention policy missing"
assert 'after 48 hours from submission' in privacy, "48-hour abandoned intake policy missing"
assert 'Personal reading records, including birth details, questions, and reports, are retained for no more than' in privacy
assert 'Cloudflare D1' not in privacy and 'Google Sheets' not in privacy
assert 'full refund at any time before delivery' in refunds
assert 'even if preparation has already begun' in refunds
assert 'full refund before the scheduled session begins' in refunds
assert 'rights or remedies that cannot legally be excluded' in refunds
assert 'Duplicate charges and orders we cannot fulfill will be refunded.' in refunds
assert '$53' not in refunds
for name, content in [("home", home),("intake", intake),("service", service)]:
    assert '/refunds.html' in content, f"{name}: refund policy is not linked"
assert 'href="/refunds.html"' in intake
assert 'id="checkout-button"' in intake and 'disabled aria-disabled="true"' in intake
assert 'noindex' in refunds and 'noindex' in privacy
print("PASS: concise privacy terms, retention limit, refund policy and checkout links")
