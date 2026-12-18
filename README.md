# ZIRO Creative Studio

**Owner:** Dizzy777-IZI  
**Purpose:** Privacy-first creative workspace for photo, video, and social-media production.

## Mission

Turn creative briefs into reviewable, high-quality deliverables through repeatable workflows, careful quality control, and honest reporting of what was actually created and verified.

## Architecture and operating mode

ZIRO is designed for two future processing paths: an optional cloud engine and a separately managed private inference worker. Private processing is the intended default; no source media may be sent to a cloud provider without explicit per-job consent, and PRIVATE/SENSITIVE media must never be routed to cloud.

**Current operating constraint: Rp0/month.** Both AI engines, server media upload, and cloud provider calls remain disabled. The Cloudflare Worker is a lightweight static workspace host and read-only status API. It is not a Linux VPS, GPU host, or long-running video renderer. No AI inference capability is currently deployed.

## Available browser tools

- **Image Studio:** local image import (JPEG/PNG/WebP/AVIF where supported), brightness, contrast, saturation, 90-degree rotation, original-versus-edited preview comparison, reset, up to 40 undo/redo edit states, and PNG export. Limits: 30 MB and 40 megapixels. Browsers without Canvas 2D filter support disable the color sliders with a clear notice; rotation and export remain available.
- **Video Studio (beta):** local MP4/WebM/MOV import where supported, add/remove/reorder multiple clips, per-clip 0.01-second trim, sequential timeline preview, and real-time WebM export through canvas capture and browser MediaRecorder. Each source is limited to 200 MB. Codec support depends on browser; export performance scales with timeline duration and device speed.
- **Prompt Studio:** build structured image/video prompts locally with camera, lens, lighting, motion, aspect ratio, and negative prompt fields. Copy the result into a separately chosen generative service; ZIRO does not call an AI API.
- Media stays in the browser; source files are not overwritten and no automatic media upload is implemented.

These are browser editing foundations, not yet a full multi-track creative suite. Generative image/video, retouch AI, object removal, captions, transitions, audio mixing, and advanced timeline features are not connected.

## Repository map

- `web/cloudflare/`: dashboard and browser editors.
- `src/cloudflare/worker.js`: read-only API and hardened static-asset gateway.
- `src/zero_router/`: job schema, privacy policy, and engine routing.
- `ai-workflows/`: engine policy and future adapter contracts.
- `docs/`: architecture, deployment, QA, and implementation roadmap. See [`docs/QA-EXECUTION-PLAN.md`](docs/QA-EXECUTION-PLAN.md) for the real-browser, media, performance, and security test matrix.
- `tests/`: Python policy tests and Node browser/Worker/configuration tests.

## Production principles

1. Preserve source media; export derivatives separately.
2. Do not upload media or call external APIs without explicit future consent and verified policy.
3. Keep private/sensitive media out of cloud processing.
4. Distinguish actual edits from generative reconstruction and recommendations.
5. Never claim a build, test, deployment, or runtime behavior was completed unless it was performed and checked.
6. Stop before any paid plan, card, billing, usage charge, or trial-credit dependency.

## Current verified repository status

- Cloudflare Worker + Static Assets configuration is in `main`; actual Cloudflare account deployment remains unverified from this repository.
- On PR #25 head `7bbe28e08a4adb949b7576f798a48c3f3c8fc393`, GitHub Actions Router Tests run `47172920763` and CodeQL run `47172920795` completed successfully. This verifies CI only; desktop/mobile visual QA and real-media device tests remain outstanding. See [`docs/QA-EXECUTION-PLAN.md`](docs/QA-EXECUTION-PLAN.md).
- Wrangler is declared locally; CI validates the bundle with a dry-run, not a production deployment.
- AI inference, media upload, private worker provisioning, and production job orchestration remain unavailable.
- A successful GitHub CI run does not prove the Cloudflare dashboard deployment is live. See [Cloudflare Free Preparation](docs/CLOUDFLARE-FREE-PREP.md) and [the roadmap](docs/DUAL-ENGINE-ROADMAP.md).

## Naming and infrastructure

The product name is **ZIRO Creative Studio**. Existing GitHub repository, Cloudflare service, Worker bindings, paths, and deployment identifiers retain their current technical names until a separately validated migration plan is approved. This avoids breaking CI, preview URLs, or deployment wiring during the product rename.
