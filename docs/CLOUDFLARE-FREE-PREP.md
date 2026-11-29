# Cloudflare Free — ZERO Worker status and guardrails

## Current state — 29 November 2026

The repository is connected to the Cloudflare Worker service `zero-creative-studio`. The last confirmed branch Preview for PR #14 was reported by Cloudflare's GitHub integration as **Build: Success** and **Deployment: Success** for commit `3225f157526aba173de7c3b701547001dc3c5917` on 28 November 2026. The branch has since advanced to `91d0ecc0d756d031ec5b3aa403eb108a9d752c48`; a newer Preview deployment matching that head has not yet been confirmed.

- [Open the branch Preview URL (last confirmed deployment: `3225f15`)](https://feat-serve-static-photo-editor-zero-creative-studio.jayagitasuryacandra98.workers.dev)
- [Open PR #14](https://github.com/Dizzy777-IZI/ZERO-CREATIVE-STUDIO/pull/14)
- The Preview serves `web/cloudflare/` as static assets through Wrangler's `ASSETS` binding.
- The Worker exposes read-only health/status routes. It does not receive user media, run server-side models, or host the video renderer.
- PR #14 remains a draft and is not merged. No Production deployment was performed as part of this work.
- Live browser behavior, first-use model inference, and the actual Cloudflare account billing plan have not been independently verified in this audit.

This is a Cloudflare Worker with static assets, not a Linux VPS, Oracle VM, GPU host, or long-running inference worker. Do not describe it as Pages hosting.

## Repository build contract

- Repository: `Dizzy777-IZI/ZERO-CREATIVE-STUDIO`
- Production branch: `main`
- Feature branch: `feat/serve-static-photo-editor`
- Wrangler config: `wrangler.toml`
- Worker name: `zero-creative-studio`
- Entry point: `src/cloudflare/worker.js`
- Static asset directory: `web/cloudflare`
- Asset binding: `ASSETS`
- Deploy script: `npm run deploy`
- Wrangler version: pinned in root `package.json`

GitHub Actions runs the Worker/editor tests and `wrangler deploy --dry-run`; that CI step does not publish a deployment. The last confirmed Preview deployment above is reported separately by the Cloudflare GitHub integration. Do not assume the latest source branch head is deployed until a deployment record for that exact commit is available.

## Free-tier guardrails

The repository's intent remains Rp0/month. The current Cloudflare account plan and billing state must be checked directly by the account owner; this document does not certify that the account is on Free.

Do not enable Workers Paid, paid add-ons, paid storage, paid AI, or any usage-based service. Do not add a payment method just to proceed. If Cloudflare asks for an upgrade, payment method, or shows an unexpected charge, stop and review before continuing.

Recheck official limits before relying on a free-tier quota:
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers/platform/pricing/

## Post-build and Preview checks

1. `GET /healthz` returns HTTP 200 and identifies `zero-creative-studio`.
2. `GET /api/status` returns HTTP 200 and reports server-side cloud/private inference and media-upload flags as false. Browser-local segmentation is a separate editor capability.
3. `HEAD` health/status requests return headers without a response body.
4. POST requests are rejected with HTTP 405.
5. Unknown paths return HTTP 404.
6. `/`, `/editor.html`, and `/ai/segmenter.worker.js` are served from the static asset binding.
7. Open the Preview in desktop and mobile browsers. Exercise image loading, edits, manual masking, AI consent, AI inference, undo/redo, and export.
8. Check the Cloudflare account's plan and billing page before any further configuration.

## Runtime and privacy boundaries

- The dashboard and photo editor are static browser assets.
- Standard image editing and export happen on the user's device.
- Optional person segmentation runs in a browser worker after explicit consent. It downloads a pinned MediaPipe runtime/WASM and model from external hosts on first use; the image itself is not uploaded, but MediaPipe may transmit API usage/performance metrics.
- The server-side private inference worker and cloud provider adapter remain disabled.
- No automatic image upload or silent cloud fallback is permitted.
- The user's personal PC is not a server-side inference worker.
- Video timeline editing and rendering are not deployed.

Never paste Cloudflare API tokens, passwords, or account credentials into chat or GitHub.
