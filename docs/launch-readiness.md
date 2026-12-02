# The Astral Bureau — launch-readiness ledger

Last reviewed: November 30, 2026. Source of truth for code configuration: `wrangler.jsonc` on `main`. Do not treat a checked box here as proof that a live service works.

## Customer-facing essentials
- **Implemented in the repository:** $22 Five-Card Reading (one question), $28 Five-Year Outlook, $35 Multi-Question Card Reading (up to three questions); all written readings specify delivery within seven **calendar** days of complete intake and confirmed payment.
- **Implemented:** $53 Live Consultation is Coming Soon, unbookable; full refunds for written readings until successful delivery.
- **Catalogued, explicitly blocked:** seven planned premium services at $125, $188, $280, $440, $791, $1,340 and $2,240. The $791 bundle includes a comprehensive three-system report and a 30-minute consultation; $188 is single-system synastry, $440 is comprehensive three-system synastry. All seven are Coming Soon, not accepting intake or payment. Server product registry contains fixed prices and an explicit `available:false` guard; finish premium service-specific intake and fulfillment requirements before any future activation.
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
- **Adopted operating procedure:** remove substantive client reading details manually after successful delivery when no longer needed for immediate corrections, with 12 months after completion as the ordinary maximum. Include the register, PDF reports and any sent attachments or local copies controlled by the Bureau; keep essential financial records separately.
- **Optional future enhancement, not a launch prerequisite under the current manual policy:** `scripts/retention-cleanup.gs` is written but not installed/verified and is not running. Never claim that automatic 12-month deletion is active. If automation is adopted, separately configure the private reports folder and verify its scope.
- **Manual closeout check:** record actual delivery time, handle unresolved refund/correction requests, then delete birth data, client questions and associated reading files from private Sheets, Drive and sent email/local copies when appropriate; retain minimal order/payment references for accounting. Provider logs and legally preserved records may remain subject to their own schedules.
- **Configured in source only:** separate hourly Cloudflare D1 purge for abandoned pending orders after 48 hours, subject to a real deployment check.

## Explicit gates before accepting paid orders
1. Resolve local licensing, DBA and seller disclosure requirements, and confirm tax treatment.
2. Carry out the documented manual post-delivery deletion process across actual storage locations; automated cleanup may be added later.
3. Verify live Stripe secrets/webhook, D1 database, and Google Sheets credentials on the deployed Worker without exposing secrets.
4. Perform an authorized controlled checkout test including failed/duplicate events, refunds, delivery and support.
5. Get explicit approval to switch `INTAKE_ENABLED=true`; independently decide later whether to enable search indexing.

The owner expressly requested written-reading checkout activation on December 1, 2026. Cloudflare production secrets and end-to-end order processing were not independently verified through accessible tools. Reverting `INTAKE_ENABLED=false` pauses checkout.
