# The Astral Bureau — paid-intake activation plan

**Current state: OPERATOR-REQUESTED WRITTEN-READING ACTIVATION.** `wrangler.jsonc` sets **`INTAKE_ENABLED=true`** for the $22/$28/$35 written services. The D1 binding is present in code; live Stripe/webhook configuration has been reported by the operator. Production secret values and checkout availability were not independently verified. The frontend fails closed if `/api/intake-status` is false. The $53 live consultation remains blocked. Never commit Stripe credentials, personal records or private keys.

## Customer flow

1. Every catalogue card links to `/intake.html?service=...`:
   - `five-card`: CARDS-22 — Five-Card Reading, **one** required focused question, $22.
   - `outlook`: OUTLOOK-28 — Five-Year Outlook, birth date required, $28 written 1–3-page PDF.
   - `written`: CARTOMANCY-35 — up to three questions (first required), $35 Multi-Question Card Reading.
   - `live`: LIVE-53 — a main topic, time zone, and optional scheduling preferences, $53 30-minute live consultation.
   - **Blocked premium products (catalogue and pricing staged; no checkout accepted):** REPORT-125 ($125 single-system personal), SYNASTRY-188 ($188 single-system compatibility), REPORT-280 ($280 three-system personal), SYNASTRY-440 ($440 three-system compatibility), REPORT-CALL-791 ($791 full report plus 30-minute call), ELECTIONAL-1340 ($1,340 one-year planning), and ELECTIONAL-2240 ($2,240 extended five-/ten-year planning). These names/prices are defined in the Worker and intake frontend but `available:false` rejects direct API requests. Completing full product-specific intake, delivery SLAs, tax terms and any required report fulfillment configuration needs a later explicitly authorized launch before opening payments.
2. The form asks for a required email and optional **Name**, which can be a nickname. No legal name requirement.
3. Once activated, `POST /api/start-checkout` validates intake and adult eligibility, temporarily stores it in **Cloudflare D1**, creates a **new Stripe Checkout Session** at the server-fixed product price, and redirects to Stripe.
4. **No intake is written to Google Sheets before payment.** A customer returning to `/intake-complete.html` alone is not proof of payment.
5. Only `POST /api/stripe-webhook`, with a valid Stripe signature, a `paid` Checkout Session, matching order ID, session ID, fixed pre-tax amount, and currency, sends the intake and order into **both** `Order Records` and `Intake Responses`. The existing `Orders` tab sorts newest payments first. The checkout-return page checks server-side order confirmation without exposing private details.
6. For all three written readings ($22, $28 and $35), `Intake complete at` uses the later of intake submission and confirmed payment. Each is due **one calendar week (seven consecutive days)** after that timestamp, with weekends and holidays included. The $53 live consultation remains Coming Soon and not bookable.
7. Verified synced D1 orders keep a minimal ID/status for idempotency, and the intake payload is cleared. Abandoned unpaid intakes are purged after 48 hours by an hourly scheduled trigger.

## Setup checklist (perform **only after** the service/legal/privacy details are approved)

1. **Finalize checkout and privacy operations.** The public privacy policy and full-refund-until-delivery cancellation policy are now published; the designated privacy contact is `privacy@astralbureau.com`. **Both `privacy@astralbureau.com` and `contactus@astralbureau.com` have been confirmed as active and incoming-mail tested.** The latter is the public support/refunds address and is also configured in Stripe. The public site identifies the business as a sole proprietorship operating under the trade name The Astral Bureau, without publishing an unverified personal legal name or home address. Before accepting orders, complete other legally required operator/location disclosures, resolve licensing and DBA requirements, finalize remaining scheduling terms, and follow the documented manual post-delivery reading-data deletion procedure. The optional 12-month automation is not currently enabled.
2. **D1 provisioned by operator**: `astral-bureau-intake` / `3f07b280-9ef9-42e6-b570-28cedea2d606`. The operator reports that `db/schema.sql` was applied through the Cloudflare Console and the D1 overview showed 1 table. Confirm `intake_orders` exists and the deployed Worker can query it before sandbox trials.
3. **Google service account.** Enable the Google Sheets API in a Google Cloud project, create a service-account key, and share **only** the existing private order register with the service account's `client_email` as an Editor. The document ID is already in `wrangler.checkout.example.jsonc`. This service account is for server-side Sheets access; the ChatGPT Google Drive connection does not automatically grant website access.
4. **Stripe sandbox.** Keep sandbox and live credentials separate. This implementation creates sessions with **server-side fixed prices** rather than using existing Payment Links; no Stripe Price IDs are needed. Configure the test webhook endpoint `https://astralbureau.com/api/stripe-webhook` for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, and `checkout.session.expired`. Store its `whsec_...` in a Worker secret.
5. **Secrets**, not environment `vars`: `STRIPE_SECRET_KEY` (test key initially), `STRIPE_WEBHOOK_SECRET`, `GOOGLE_SERVICE_ACCOUNT_JSON` (full private service-account JSON). Use `npx wrangler secret put <NAME>` after provisioning the Worker. Never paste them into a chat, commit, front-end JavaScript, or Google Sheet.
6. **Deployment config.** The existing `wrangler.jsonc` stages the Worker with `ASSETS`, the operator-created `INTAKE_DB` D1 binding, hourly cron, and `INTAKE_ENABLED="true"` (operator-requested activation). Check the Cloudflare deployment has picked up the main-branch change and shows the D1 binding. The flag can be reverted to `false` to pause checkout. Protect against bots and repeated checkout attempts using appropriate Cloudflare WAF / rate limiting before launch.
7. **Sandbox testing before activation.** With explicit permission, enable checkout only in a controlled sandbox environment, verify an unpaid/abandoned form creates **no** Sheet row; a successful payment creates **exactly one** row in each input tab; retrying the signed webhook doesn't duplicate rows; invalid signature and unpaid events create no records; and the written-reading deadline computes seven calendar days correctly.
8. **Go-live only when approved.** Change the Worker flag after the legal/privacy review and successful full sandbox tests. Replace test Stripe credentials with live ones only when intentionally opening sales and register the live webhook secret.

## Important operational notes

- This site stages a **module Worker** with static assets. It still fails closed until correctly bound and explicitly activated; adding D1 and secrets remains a deliberate production change.
- A verified failed or expired checkout clears its pending intake data without writing to Google Sheets.
- The Stripe webhook endpoint must return a non-2xx response if the Sheets write fails, so Stripe retries. A D1 processing lock plus existing Sheet order IDs limit duplicates.
- The Google Sheets integration is deliberately bounded to the existing first 100 template rows (row 2–101), where SLA/deadline formulas are already populated. Extend the template and backend range before exceeding that capacity; the webhook currently fails safely instead of corrupting data.
- Client-supplied strings are sent to Google Sheets with `valueInputOption: "RAW"` to avoid spreadsheet-formula injection.
- Do **not** store birth dates, questions, or other client PII in Stripe metadata; only the opaque paid-order ID and product code are used.
- Do not use the browser redirect as a payment verification signal.
- Prepayment client data **is** stored temporarily in D1 when the live flow is enabled. The privacy notice must explicitly disclose this; "not added to Google Sheets" does not mean "not collected anywhere."
- `/api/intake-status` returns `{ "intake_enabled": false }` until **all** bindings and secrets plus the explicit `INTAKE_ENABLED=true` flag are present. The front-end cannot submit intake when disabled.
- Existing sandbox Payment Links remain separate; checkout sessions in this implementation would be their own test transactions.

## Go-live verification

After this PR merges, inspect the Cloudflare Dashboard deployment of `astral-bureau-site`. GitHub CI verifies syntax and fail-closed behavior; it **cannot** confirm the Cloudflare build, the custom domain, or live payments.

After adding D1 and secrets, confirm that `GET /api/intake-status` remains false until the explicit enable flag is switched. Never enable publicly with Stripe sandbox credentials.

Use a separate controlled sandbox deployment to test the complete payment cycle. One successful sandbox payment must create exactly one order row in each of `Order Records` and `Intake Responses`. Unsigned, unpaid, failed, and duplicated webhook events must not create extra orders. Check the seven-calendar-day deadline formula for written readings. Once actual legal, tax, and client-policy requirements are resolved, use live Stripe credentials and a matching live webhook to open live sales.

Search discovery is **still intentionally disabled** by site-level `X-Robots-Tag: noindex, nofollow` and per-page noindex meta tags. Remove those only when public search indexing is intentional.

## Adopted client policies (November 29, 2026)

- Privacy: `https://astralbureau.com/privacy.html`; contact `privacy@astralbureau.com`.
- Customer support, order assistance and refunds: `contactus@astralbureau.com` (active, incoming-mail tested, shown on public pages and configured in Stripe).
- Refunds: `https://astralbureau.com/refunds.html`. **Full refund for written readings until successful delivery**, even after preparation starts; routine change-of-mind refunds end after successful delivery, subject to corrections, service failures and applicable consumer rights. **Live sessions: full refunds for cancellation before the agreed start**; provider cancellations or inability to schedule receive a full refund.
- **Order-cancellation timing:** requests received before successful email delivery qualify for written-reading refunds; retain transaction references and Stripe refund IDs without retaining unnecessary reading questions.
- **Retention of unpaid intake:** The hourly Cloudflare cron cleans pending D1 intakes after they become 48 hours old once D1 is configured; signed failure/expiry events can clear data earlier.
- **Retention of paid readings:** substantive client reading details, including questions, birth details and report files, have a maximum ordinary retention period of 12 months after successful report delivery or completion of the live session. The order register uses `Order Records!Q:Q` (`Delivered at`) as the completion timestamp; it must be populated accurately when work is delivered, including live consultations. `Order Records!A:G`, the Stripe transaction ID and essential accounting data can be retained separately as required.
- **Current retention method is manual after delivery.** Once a written reading is successfully delivered and no immediate correction or support issue requires the content, manually clear sensitive intake data from both Sheets tabs, delete the report from Drive, and remove controlled sent-email attachments/local copies where applicable, while preserving only essential financial records. The ordinary maximum retention limit for substantive reading content is 12 months. The optional Google Apps Script cleanup code in `scripts/retention-cleanup.gs` has **not** been activated. See [`docs/retention-setup.md`](retention-setup.md) only if future automation is desired; do not describe it as operational.
- Current public pages remain `noindex`; linking to the policy pages does not activate bookings or search indexing.

The production `wrangler.jsonc` includes `triggers.crons=["0 * * * *"]` and the D1 binding. Once Cloudflare deploys the updated Worker, it can purge abandoned `pending` intakes each hour if they are older than 48 hours. No live intake data is collected unless checkout is enabled in the deployed backend. The policy describes this as deletion **after** 48 hours, ordinarily at the next hourly sweep, not a strict deletion deadline at exactly 48 hours.

## Dated launch gate record (November 30, 2026)

The new public `/business.html` page describes the sole proprietorship, virtual service model and business contact addresses. It is **not a substitute for any required legal owner name, business address, license or DBA registration**. Refer to [`docs/launch-readiness.md`](launch-readiness.md) for unresolved launch requirements. Written-reading checkout is enabled in source, conditional on deployed secrets/bindings; the live consultation remains unavailable.
