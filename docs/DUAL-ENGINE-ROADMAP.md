# ZERO Dual-Engine Roadmap

This roadmap tracks implementation gates, not promises or assumed completion.

| Phase | Deliverable | Exit criteria | Status |
|---|---|---|---|
| A | Dual-engine architecture and privacy policy | Privacy, fallback, and deployment semantics documented | Complete |
| B | Routing core, job schema, and config integration | Deterministic router, validated job schema, config-driven capabilities, and unit tests | Complete — merged to main; CI passed |
| C1 | Oracle Always Free preparation | OCI profile, strict zero-cost guardrails, and documentation validated | Preparation complete — no OCI resources created |
| C2 | Private inference worker | Separate owner-controlled server, model license review, health and offline-inference tests | Blocked — no worker or verified zero-cost compute |
| C3 | Cloudflare free control plane | Static dashboard served by named Worker; read-only API and Wrangler bundle validated | Repository implementation merged; live account deployment still unverified |
| D1 | Browser photo editor | Local photo adjustments, preview, export, privacy checks | Implemented — local browser foundation; device QA still required |
| D2 | Browser video editor | Local video preview, trim range, WebM export, privacy checks | Implemented — beta; codec and real-device QA still required |
| D3 | AI editing adapter contract | Job contract, privacy gates, engine-disabled behavior, capability reporting | Specified; executable adapter not connected |\n| D4 | Prompt Studio | Local image/video prompt builder, copy/export, no external calls | Implemented — prompt composition only; no AI generation API |
| E | Orchestration | Queue, progress, cancellation, previews, and exports tested end-to-end | Planned |
| F | Production hardening | Authentication, quotas, retention, monitoring, recovery, and end-to-end tests | In progress — edge response hardening and regression tests |

## Browser editing foundation

- Photo editor: local JPEG/PNG/WebP/AVIF selection, up to 30 MB and 40 megapixels, brightness/contrast/saturation, 90-degree rotation, PNG export.
- Video editor beta: local MP4/WebM/MOV selection up to 200 MB, preview, one trim range, and WebM export via browser MediaRecorder where supported.
- Both browser tools preserve the source file and do not upload media.
- Browser codec support, memory behavior, and real-device exports require manual QA.
- Video editing is not yet a multi-track timeline and does not include transitions, captions, audio mixing, or advanced effects.\n- Prompt Studio builds structured English image/video prompts locally, including camera, lens, lighting, movement, aspect ratio, and negative prompts. It does not generate media or call an AI service.

## AI editing foundation

- `docs/AI-EDITING-PIPELINE.md` defines operation catalogues, job contract, provider adapter interface, privacy gates, and Rp0 activation rule.
- Actual AI inference remains disabled. No model weights are downloaded and no cloud API is called.
- A future engine must pass license, capacity, privacy, cost, cancellation, and output-quality review before activation.

## Cloudflare and Rp0 constraints

- Cloudflare Workers is a lightweight control plane, not a Linux VPS, GPU host, or long-running video renderer.
- No paid GPU server, hosted inference API, or cloud media upload is enabled.
- Both AI engines remain disabled under Rp0/month.
- No paid plan, card, billing, usage-based service, or trial-credit dependency may be enabled.

## Operating rule

Never route private media to cloud automatically. If an engine is unavailable, report it explicitly; do not simulate successful AI output or silently fall back to another engine.
