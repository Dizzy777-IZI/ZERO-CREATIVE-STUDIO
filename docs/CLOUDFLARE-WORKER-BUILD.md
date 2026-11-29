# Cloudflare Worker build contract

This repository's Worker is a read-only control plane. The checked-in Worker service name, Wrangler config, npm script, and Cloudflare Builds settings must agree.

## Repository contract

- Repository: `Dizzy777-IZI/ZERO-CREATIVE-STUDIO`
- Production branch: `main`
- Root directory: repository root (`/`)
- Wrangler config: `wrangler.toml`
- Worker name: `zero-creative-studio`
- Entry point: `src/cloudflare/worker.js`
- Deploy command: `npm run deploy`
- Build command: leave empty (no separate compile step)
- Version command: leave empty unless Cloudflare requires a supported default
- Preview Builds: the Cloudflare GitHub integration produced a successful branch Preview for PR #14 commit `3225f15`; the branch has since advanced beyond that commit, and a newer Preview for the current head is not yet confirmed. Retain branch-only Preview behavior while PR #14 is under review. The exact dashboard toggles and billing plan have not been independently inspected.

The root `package.json` pins Wrangler and defines the deploy script. Cloudflare must install project dependencies before running the deploy command. CI runs the same deploy script with `--dry-run`, which validates the bundle without publishing it.

## Required post-build checks

1. `GET /healthz` returns HTTP 200 and identifies `zero-creative-studio`.
2. `GET /api/status` returns HTTP 200 with inference and media-upload flags all false.
3. POST requests return HTTP 405.
4. Unknown routes return HTTP 404.
5. Confirm the Worker deployment in the correct Cloudflare account and inspect its build log.
6. Confirm the account remains on the Free plan. Stop if the dashboard requires an upgrade, payment method, or paid add-on.

Cloudflare's GitHub integration last reported a successful branch Preview build and deployment for commit `3225f15` on 28 November 2026. The branch has advanced since that deployment; no matching newer deployment record has been confirmed. This is not a Production deployment and does not prove browser-level functionality or confirm the account billing plan. The account owner must verify the dashboard settings and billing state before further configuration. Never commit API tokens, passwords, or Cloudflare credentials.
