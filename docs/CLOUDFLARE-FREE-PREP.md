# Cloudflare Free — ZERO Creative Studio

## Deployment architecture

ZERO uses one Cloudflare Worker with Static Assets for the first public test deployment.

- Worker name: `zero-creative-studio`.
- Worker entry point: `src/cloudflare/worker.js`.
- Static asset directory: `web/cloudflare`.
- Root page: `index.html`.
- Photo editor: `editor.html`.
- Video editor: `video-editor.html`.
- API: read-only `GET /healthz` and `GET /api/status`.
- Wrangler config: root `wrangler.toml`.
- Deploy script: `npm run deploy`.
- Preview script: `npm run preview`.

Static Assets use `binding = "ASSETS"` and `run_worker_first = true`. Every request passes through the Worker so the dashboard, editors, and Prompt Studio receive the same security headers; the Worker then serves files through `env.ASSETS.fetch(request)`. This adds one lightweight Worker hop to static requests, which is the deliberate trade-off for consistent response hardening. The static workspace does not require a separate Pages project.

## Required Workers Builds settings

For the existing Worker connected to this GitHub repository, verify:

| Setting | Required value |
|---|---|
| Repository | `Dizzy777-IZI/ZERO-CREATIVE-STUDIO` |
| Production branch | `main` |
| Root directory | `/` |
| Build command | Leave empty |
| Deploy command | `npm run deploy` |
| Preview command | `npm run preview` |
| Wrangler config | `wrangler.toml` at repository root |
| Worker name | `zero-creative-studio` |

The repository declares Wrangler in `devDependencies`; Cloudflare Workers Builds uses the project-local Wrangler version. The dependency range starts at `4.135.0`, the minimum version required by the current Worker Preview workflow. Do not replace the Preview command with the production Deploy command.

CI installs the dependency and validates the complete bundle using `npm run deploy -- --dry-run`; this is a local validation only and does not deploy. Preview builds are isolated from production, but their URL is public by default unless a Preview host is protected. Keep Preview Builds disabled until the account's preview host and access policy have been reviewed. If enabled, use the Preview command above and test the generated Preview URL before sharing it. Do not enable paid features or add a payment method to make previews work.

Protect preview deployments with Cloudflare Access only when an Access application/policy is already configured and tested; otherwise avoid locking out the owner.

## Optional Pages deployment

Pages is not required for the first test. If a separate Pages project is created later, configure:

| Setting | Value |
|---|---|
| Repository | `Dizzy777-IZI/ZERO-CREATIVE-STUDIO` |
| Production branch | `main` |
| Root directory | `web/cloudflare` |
| Build command | Leave empty |
| Build output directory | `.` |

Do not point Pages at the Worker root or use `wrangler deploy` as the Pages build command.

## Rp0 guardrails

- Keep the account and Worker on the Free plan.
- Do not enable Workers Paid, paid add-ons, paid storage, or usage-based services.
- Do not add a payment method just to proceed.
- If the console requires a payment method, shows a charge, or proposes an upgrade, stop.
- Do not use paid APIs, paid GPU services, or trial credits.

Official references:
- https://developers.cloudflare.com/workers/static-assets/
- https://developers.cloudflare.com/workers/static-assets/binding/
- https://developers.cloudflare.com/workers/ci-cd/builds/configuration/
- https://developers.cloudflare.com/workers/previews/get-started/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers/platform/pricing/

## Smoke tests

1. Open the Worker root URL and confirm the ZERO dashboard loads.
2. Open `/editor.html` and confirm the photo editor loads.
3. Open `/video-editor.html` and confirm the video editor loads.
4. Open `/prompt-studio.html`, switch Image/Video modes, load the example, generate a prompt, and copy it. Confirm the page does not call external APIs.
5. `GET /healthz`: HTTP 200 and JSON service `zero-creative-studio`.
6. `GET /api/status`: HTTP 200; cloud inference, private inference, and media upload must all be `false`.
7. `POST /api/status`: HTTP 405.
8. Unknown API path: HTTP 404.
9. Review account plan/billing; stop if any paid plan or charge appears.

Never paste API tokens, passwords, or account credentials into chat or GitHub.

## Privacy and runtime boundaries

- Static editor pages and Prompt Studio process user input in the browser; no automatic media upload or external AI call exists.\n- The Worker adds CSP, HSTS, frame-denial, MIME-sniffing, referrer, and Permissions-Policy headers to static and API responses.\n- `connect-src 'self'` prevents these static tools from silently calling third-party endpoints.
- Public status endpoints must never expose credentials, personal data, user media, job payloads, or private metadata.
- Private/sensitive media must never be routed to cloud.
- The user's personal PC is not a worker.
- Cloudflare Workers is not a Linux VPS, GPU host, or long-running video renderer.
- AI inference remains disabled until a separate approved engine is actually provisioned and tested.
- GitHub CI success does not prove Cloudflare deployment success. A live URL and successful endpoint/browser checks are required.
