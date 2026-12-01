# The Astral Bureau — website infrastructure

Public site: https://astralbureau.com
Deployment: Cloudflare Workers Static Assets connected to GitHub, branch `main`.

## Layout
- `public/` — **the only public asset directory**. Contains HTML, CSS, and Worker asset headers. All four service-specific intake pages are previewable. `/business.html` discloses the sole-proprietor trade-name structure and business contacts without exposing a private address.
- `wrangler.jsonc` — Worker entry point, static-assets binding, and an explicit `INTAKE_ENABLED=false` kill switch.
- `scripts/check_site.py` — validates required pages, internal links, noindex, and separation of public/private files.
- `.github/workflows/validate-site.yml` — runs checks on pull requests and main pushes.

## Workflow
1. Edit files inside `public/`, not the repository root.
2. Make a feature branch and open a pull request to `main`.
3. Wait for the GitHub validation action to pass; optionally check Cloudflare preview builds if enabled.
4. Merge into `main` to trigger the production deployment automatically.

Cloudflare dashboard production build settings:
- Build command: None
- Deploy command: `npx wrangler deploy`
- Root directory: `/`
- Production branch: `main`
- Cloudflare Worker name: `astral-bureau-site`

The dedicated asset directory prevents files like `README.md`, `.gitignore`, and Wrangler configuration from being uploaded as website content. `public/_headers` applies basic security headers and a temporary noindex header.

## Booking and privacy
The site is an **informational catalogue with disabled, service-specific intake previews** at `/intake.html?service=five-card`, `?service=outlook`, `?service=written`, and `?service=live`. It does not accept client details or perform submission requests. `src/intake-worker.js` is a staged, disabled checkout/Google Sheets backend; see `docs/checkout-setup.md` for required configuration and safety review. Do not enable payments, appointment booking, or birth-data intake until a legitimate business contact address, finalized policies, secure data storage, retention rules, payment verification, and appropriate providers are configured, reviewed, and sandbox tested. Stripe Checkout Sessions are separate from previously created sandbox Payment Links.

Keep `noindex` in pages and security headers until the user expressly approves search indexing. Do not commit secrets, personal documents, or client birth records.

The backend may be deployed as code, but **real orders remain disabled until D1, secrets, a verified webhook, approved client policies, and `INTAKE_ENABLED=true` are configured**. The checkout return page verifies fulfillment status using the backend; the redirect by itself never proves payment.

See Cloudflare Workers documentation:
- https://developers.cloudflare.com/workers/static-assets/
- https://developers.cloudflare.com/workers/static-assets/headers/
- https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/

## Launch readiness

See [`docs/launch-readiness.md`](docs/launch-readiness.md) for confirmed versus reported configuration, remaining legal/retention requirements, and explicit go-live gates. `INTAKE_ENABLED=false` remains the checkout kill switch.
