# The Astral Bureau — website infrastructure

Public site: https://astralbureau.com
Deployment: Cloudflare Workers Static Assets connected to GitHub, branch `main`.

## Layout
- `public/` — **the only public asset directory**. Contains HTML, CSS, and Worker asset headers. All four service-specific intake pages are previewable. `/business.html` discloses the sole-proprietor trade-name structure and business contacts without exposing a private address.
- `wrangler.jsonc` — Worker entry point, static-assets binding, and an explicit `INTAKE_ENABLED` operator-controlled switch.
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
The site supports three written-reading intakes at `/intake.html?service=five-card`, `?service=outlook`, and `?service=written`. The `?service=live` intake remains disabled because the $53 live consultation is Coming Soon. `src/intake-worker.js` generates Stripe Checkout Sessions with fixed server prices. The written-reading switch is enabled in source at the operator’s request, but production availability remains conditional on deployed Cloudflare secrets and bindings. See `docs/checkout-setup.md`. Stripe Checkout Sessions are separate from sandbox Payment Links.

Keep `noindex` in pages and security headers until the user expressly approves search indexing. Do not commit secrets, personal documents, or client birth records.

The backend enables written checkout only when `INTAKE_ENABLED=true` **and** the D1, Stripe and Google service-account bindings/secrets exist. Production availability cannot be inferred without checking the deployed endpoint. The checkout return page verifies fulfillment status using the backend; the redirect by itself never proves payment.

See Cloudflare Workers documentation:
- https://developers.cloudflare.com/workers/static-assets/
- https://developers.cloudflare.com/workers/static-assets/headers/
- https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/

## Launch readiness

See [`docs/launch-readiness.md`](docs/launch-readiness.md) for confirmed versus reported configuration, remaining legal/retention requirements, and explicit go-live gates. Set `INTAKE_ENABLED=false` to pause checkout. The source switch was enabled December 1, 2026 at the operator’s request.
