# The Astral Bureau — launch-readiness ledger

Last reviewed: November 30, 2026. Source of truth for code configuration: `wrangler.jsonc` on `main`. Do not treat a checked box here as proof that a live service works.

## Customer-facing essentials
- **Implemented in the repository:** $22 Five-Card Reading (one question), $28 Five-Year Outlook, $35 Written Consultation (up to three questions); all written readings specify delivery within seven **calendar** days of complete intake and confirmed payment.
- **Implemented:** $53 Live Consultation is Coming Soon, unbookable; full refunds for written readings until successful delivery.
- **Implemented:** /business.html, privacy, terms, service policy, refunds and order support (`contactus@astralbureau.com`), privacy (`privacy@astralbureau.com`), written report delivery (`reports@astralbureau.com`).
- **Reported in prior setup, not reverified by an email delivery test this review:** support and privacy mailboxes receive incoming messages. Verify report delivery email before the site accepts orders.

## Technical
- **Confirmed in source:** `INTAKE_ENABLED="true"` in `wrangler.jsonc` as of December 1, 2026 at the owner’s direction; written intake unlocks only when deployed backend bindings and secrets are present. Signed payment confirmation remains mandatory for Sheets sync. The $53 live consultation stays disabled.
- **Operator-reported, runtime unverified:** D1 initialized; Sheets service credentials configured; live Stripe account/webhook configured. GitHub source cannot prove that deployed secrets and the integration work.
- **Unverified:** end-to-end authorized checkout, rejected payment, webhook retries, duplicate prevention, order insertions, refund reconciliation and seven-day delivery calculation.
- **Unverified:** production Cloudflare secrets, WAF/rate limits, and deployed behavior.
- **Disabled:** search indexing via per-page noindex and sitewide `X-Robots-Tag` header.

## Business and legal
- **Disclosed:** The Astral Bureau is an independently operated U.S. sole proprietorship using a trade name, with an online-only customer model and the published business contacts.
- **Pending:** Confirm the legally required seller/owner name and business-address disclosures for operating jurisdiction. Do not publish an inferred legal name or a home address.
- **Pending external reply:** Boston Licensing Board inquiry about online-only astrology, numerology and divination services conducted from Boston.
- **Pending where applicable:** Municipal business certificate/DBA when trading under a name other than the legal name; Boston's filing is public and requires a business address.
- **Pending determination:** Applicable tax registration and taxability of each personalized service.

## Retention
- **Code written, not confirmed operational:** `scripts/retention-cleanup.gs` purges substantive reading data after 12 calendar months from actual delivery and only deletes PDFs within a configured private folder.
- **Not verified:** Owner installation, dedicated report folder, authorized Google Drive API, script properties, dry run, synthetic purge and daily trigger. Do not claim automatic 12-month deletion is working.
- **Not covered by the script:** copies in Gmail Sent, local storage, backups and other folders.
- **Configured in source only:** separate hourly Cloudflare D1 purge for abandoned pending orders after 48 hours, subject to a real deployment check.

## Explicit gates before accepting paid orders
1. Resolve local licensing, DBA and seller disclosure requirements, and confirm tax treatment.
2. Implement and verify reading-data retention across actual storage locations, or adopt a documented legally appropriate alternative.
3. Verify live Stripe secrets/webhook, D1 database, and Google Sheets credentials on the deployed Worker without exposing secrets.
4. Perform an authorized controlled checkout test including failed/duplicate events, refunds, delivery and support.
5. Get explicit approval to switch `INTAKE_ENABLED=true`; independently decide later whether to enable search indexing.

The owner expressly requested written-reading checkout activation on December 1, 2026. Cloudflare production secrets and end-to-end order processing were not independently verified through accessible tools. Reverting `INTAKE_ENABLED=false` pauses checkout.
