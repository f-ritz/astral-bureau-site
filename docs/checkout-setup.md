# The Astral Bureau — paid-intake activation plan

**Current state: SAFE PREVIEW ONLY.** Production `wrangler.jsonc` still deploys the original static-assets website. The checkout Worker in `src/intake-worker.js` is intentionally **not wired into the active deployment**. Public intake fields and checkout are disabled. No Stripe credentials, personal records, or keys belong in GitHub.

## Customer flow

1. Every catalogue card links to `/intake.html?service=...`:
   - `five-card`: CARDS-22 — Five-Card Reading, **one** required focused question, $22.
   - `outlook`: OUTLOOK-28 — Five-Year Outlook, birth date required, $28 written 1–3-page PDF.
   - `written`: CARTOMANCY-35 — up to three questions (first required), $35 written consultation.
   - `live`: LIVE-53 — a main topic, time zone, and optional scheduling preferences, $53 30-minute live consultation.
2. The form asks for a required email and optional **Name**, which can be a nickname. No legal name requirement.
3. Once activated, `POST /api/start-checkout` validates intake and adult eligibility, temporarily stores it in **Cloudflare D1**, creates a **new Stripe Checkout Session** at the server-fixed product price, and redirects to Stripe.
4. **No intake is written to Google Sheets before payment.** A customer returning to `/intake-complete.html` alone is not proof of payment.
5. Only `POST /api/stripe-webhook`, with a valid Stripe signature, a `paid` Checkout Session, matching order ID, session ID, amount, and currency, sends the intake and order into **both** `Order Records` and `Intake Responses`. The existing `Orders` tab sorts newest payments first.
6. For the $28 written outlook, `Intake complete at` uses the later of intake submission and confirmed payment, and the existing Sheet calculates the deadline using **WORKDAY(..., 5, Holidays)**. The other three services have **no automatic SLA yet**; do not invent one.
7. Verified synced D1 orders keep a minimal ID/status for idempotency, and the intake payload is cleared. Abandoned unpaid intakes are purged after 48 hours by a daily scheduled trigger.

## Setup checklist (perform **only after** the service/legal/privacy details are approved)

1. **Finalize policies.** Publish an accurate client privacy notice (operator/contact, purposes, temporary D1 + Google Sheets storage, Cloudflare + Stripe + Google processors, retention/deletion/contact), final cancellation/refund policy, delivery format/timing for the $22/$35/$53 readings, and live consultation scheduling rules. Do not set `INTAKE_ENABLED=true` before these are adopted.
2. **Create a Cloudflare D1 database**, for example `npx wrangler d1 create astral-bureau-intake`. Record the database ID. Apply `db/schema.sql` to the **correct** environment, for example `npx wrangler d1 execute astral-bureau-intake --remote --file=db/schema.sql`.
3. **Google service account.** Enable the Google Sheets API in a Google Cloud project, create a service-account key, and share **only** the existing private order register with the service account's `client_email` as an Editor. The document ID is already in `wrangler.checkout.example.jsonc`. This service account is for server-side Sheets access; the ChatGPT Google Drive connection does not automatically grant website access.
4. **Stripe sandbox.** Keep sandbox and live credentials separate. This implementation creates sessions with **server-side fixed prices** rather than using existing Payment Links; no Stripe Price IDs are needed. Configure the test webhook endpoint `https://astralbureau.com/api/stripe-webhook` for `checkout.session.completed` and `checkout.session.async_payment_succeeded`. Store its `whsec_...` in a Worker secret.
5. **Secrets**, not environment `vars`: `STRIPE_SECRET_KEY` (test key initially), `STRIPE_WEBHOOK_SECRET`, `GOOGLE_SERVICE_ACCOUNT_JSON` (full private service-account JSON). Use `npx wrangler secret put <NAME>` after provisioning the Worker. Never paste them into a chat, commit, front-end JavaScript, or Google Sheet.
6. **Deployment config.** Adapt `wrangler.checkout.example.jsonc` to `wrangler.jsonc`, set the correct D1 database ID, and keep `INTAKE_ENABLED` as `"false"` initially. The example is **not** automatically activated. Protect against bots and repeated checkout attempts using appropriate Cloudflare WAF / rate limiting before launch.
7. **Sandbox testing before activation.** With explicit permission, enable checkout only in a controlled sandbox environment, verify an unpaid/abandoned form creates **no** Sheet row; a successful payment creates **exactly one** row in each input tab; retrying the signed webhook doesn't duplicate rows; invalid signature and unpaid events create no records; and the $28 deadline computes five business days correctly.
8. **Go-live only when approved.** Change the Worker flag after the legal/privacy review and successful full sandbox tests. Replace test Stripe credentials with live ones only when intentionally opening sales and register the live webhook secret.

## Important operational notes

- This site is currently a **static** Cloudflare Worker deployment. The sample checkout configuration changes it to a module Worker; that is a deliberate infrastructure migration, not a routine HTML edit.
- The Stripe webhook endpoint must return a non-2xx response if the Sheets write fails, so Stripe retries. A D1 processing lock plus existing Sheet order IDs limit duplicates.
- The Google Sheets integration is deliberately bounded to the existing first 100 template rows (row 2–101), where SLA/deadline formulas are already populated. Extend the template and backend range before exceeding that capacity; the webhook currently fails safely instead of corrupting data.
- Client-supplied strings are sent to Google Sheets with `valueInputOption: "RAW"` to avoid spreadsheet-formula injection.
- Do **not** store birth dates, questions, or other client PII in Stripe metadata; only the opaque paid-order ID and product code are used.
- Do not use the browser redirect as a payment verification signal.
- Prepayment client data **is** stored temporarily in D1 when the live flow is enabled. The privacy notice must explicitly disclose this; "not added to Google Sheets" does not mean "not collected anywhere."
- `/api/intake-status` returns `{ "intake_enabled": false }` until **all** bindings, keys and the explicit `INTAKE_ENABLED=true` flag are present. The front-end cannot submit intake when disabled.
- Existing sandbox Payment Links remain separate; checkout sessions in this implementation would be their own test transactions.
