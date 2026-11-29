# ZERO Creative Studio

**Owner:** Dizzy777-IZI  
**Visibility:** Public  
**Purpose:** A privacy-first creative workspace for photo, video, graphic design, and social-media production.

## Mission

Turn creative briefs into reviewable, high-quality deliverables through repeatable workflows, careful quality control, and honest reporting of what was actually created and verified.

## Processing architecture

ZERO's planned server-side architecture has two engines:

- **Cloud Engine:** optional hosted generative services for capabilities that benefit from large hosted models or specialized APIs. It is disabled and no provider is configured.
- **Private Local-Inference Engine:** models execute on a separately managed, owner-controlled worker. This worker is not provisioned.

Source media must not be sent to a cloud provider without explicit per-job consent. There is no silent cloud fallback. "Offline inference" refers only to a provisioned private worker running without outbound internet during inference; it does not mean the complete web application works without a network.

The current photo editor also has a separate **browser-local processing path**. Its optional person-segmentation feature runs in the browser using a same-origin worker after the user explicitly consents. The pinned MediaPipe runtime/WASM and model are downloaded from external hosts on first use; the image itself is processed on-device and is not uploaded to ZERO or Google. MediaPipe may send API usage/performance metrics to Google. This browser feature is not the separately managed Private Local-Inference Engine and does not enable the server-side routing engines.

## Current status — 29 November 2026

- Repository visibility is **Public**.
- PR [#14](https://github.com/Dizzy777-IZI/ZERO-CREATIVE-STUDIO/pull/14) is an open draft from `feat/serve-static-photo-editor` to `main`. Its current working branch is `feat/serve-static-photo-editor` (see PR activity for the current commit).
- Cloudflare's last confirmed **Preview build and deployment** in the PR bot record is for the earlier commit `3225f157526aba173de7c3b701547001dc3c5917` (28 November 2026). The branch has since advanced beyond that commit; a newer Preview deployment for the current branch head has not yet been confirmed. [Open the branch Preview URL](https://feat-serve-static-photo-editor-zero-creative-studio.jayagitasuryacandra98.workers.dev).
- The Preview serves the static dashboard and photo editor through the Worker's `ASSETS` binding. The Worker exposes read-only `GET/HEAD /healthz` and `GET/HEAD /api/status` endpoints; writes, media uploads, and server-side inference are not enabled.
- The browser photo editor includes local adjustments, creative looks, crop/rotate/flip, resize, undo/redo, manual masking, export, optional person segmentation, and browser-local IndexedDB session recovery. Recovery stores the source photo and edit state on the current browser profile and can be cleared from the editor.
- A first Video Studio is available for one local source clip: preview, in/out trimming, and browser-native WebM recording where captureStream/MediaRecorder codecs are supported. It is not yet a multi-track editor and records in real time.
- GitHub Actions passed on Python 3.11 and 3.12, including routing tests, Worker smoke tests, editor safety tests, and Wrangler bundle dry-run validation.
- Chromium end-to-end checks are now part of GitHub Actions. They exercise the editor self-test, mobile layout, local session recovery, video workspace startup, and an actual browser-local AI worker/model/WASM inference attempt. The latest run is pending; do not treat these as passed until its jobs finish. Safari/Firefox and physical-device behavior remain unverified.
- PR #14 has **not** been merged. No Production deployment was performed as part of this work.
- The separate private inference worker, hosted cloud engine, job queue/orchestrator, multi-track video timeline/rendering pipeline, and production creative pipeline are not deployed. The two server-side engines remain disabled under the Rp0/month constraint.

See [Dual-Engine Architecture](docs/DUAL-ENGINE-ARCHITECTURE.md), [Routing Policy](ai-workflows/engine-routing.yaml), [Implementation Roadmap](docs/DUAL-ENGINE-ROADMAP.md), [Cloudflare Worker Build Contract](docs/CLOUDFLARE-WORKER-BUILD.md), and [Local AI Segmentation](docs/LOCAL-AI-SEGMENTATION.md).

## Workstreams

- **Photo editing:** analysis, retouching, enhancement, compositing, object/background edits, and generative editing.
- **Video editing:** story structure, selects, cuts, pacing, captions, audio, color, and export.
- **Social media:** TikTok, Instagram Reels, covers, captions, and content packages.
- **AI workflows:** model/tool selection, prompt design, evaluation, privacy, and local/cloud trade-offs.
- **Tools and automation:** scripts and applications that support creative production.
- **Commercial operations:** briefs, scope, revisions, licensing, quality standards, and cost estimation.

## Repository map

```text
.
├── AGENTS.md
├── README.md
├── docs/
├── infra/
├── src/
│   ├── cloudflare/worker.js
│   └── zero_router/
├── web/cloudflare/
├── wrangler.toml
├── tests/
├── tools/
├── automation/
└── changelog/
```

Directories receive executable implementation as concrete workflows and tools are built. Do not add private client media or personal source files without explicit approval.

## Production principles

1. Inspect the brief, source assets, metadata, project instructions, dependencies, and available tools before making changes.
2. Preserve original media; write derivatives and exports separately.
3. Match the requested platform, format, language, and creative direction.
4. Distinguish actual edits from generative reconstruction and recommendations.
5. Respect privacy, licensing, copyright, and commercial usage rights.
6. Verify current platform specifications when exact technical limits matter.
7. Never claim an edit, render, build, test, deployment, or runtime behavior was completed unless it was actually performed and checked.
8. Do not describe a workflow as offline unless all required models, runtimes, and dependencies have been verified on the designated compute.
