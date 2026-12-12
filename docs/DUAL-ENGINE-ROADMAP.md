# ZERO Dual-Engine Roadmap

This roadmap tracks implementation gates, not promises or assumed completion. Status is based on repository code and CI evidence; device QA is tracked separately.

| Phase | Deliverable | Exit criteria | Status |
|---|---|---|---|
| A | Dual-engine architecture and privacy policy | Privacy, fallback, and deployment semantics documented | Complete |
| B | Routing core, job schema, and config integration | Deterministic router, validated job schema, config-driven capabilities, and unit tests | Complete — implementation and CI evidence recorded |
| C1 | Oracle Always Free preparation | OCI profile, strict zero-cost guardrails, and documentation validated | Preparation complete — no OCI resources created |
| C2 | Private inference worker | Separate owner-controlled server, model license review, health and offline-inference tests | Blocked — no worker or verified zero-cost compute |
| C3 | Cloudflare free control plane | Static dashboard served by named Worker; read-only API and Wrangler bundle validated | Repository implementation present; live account deployment not verified by this audit |
| D1 | Browser photo editor | Local photo adjustments, preview, export, privacy checks | Implemented — browser-local foundation; real-device QA outstanding |
| D2 | Browser video editor | Local multi-clip timeline, sequential preview, per-clip trim, real WebM export, privacy checks | Implemented — beta; codec and real-device QA outstanding |
| D3 | AI editing adapter contract | Job contract, privacy gates, engine-disabled behavior, capability reporting | Specified and tested; executable adapter not connected |
| D4 | Prompt Studio | Local image/video prompt builder, copy/export, no external calls | Implemented — prompt composition only; no AI generation API |
| E | Orchestration | Queue, progress, cancellation, previews, and exports tested end-to-end | Planned — no live queue or worker |
| F | Production hardening | Authentication, quotas, retention, monitoring, recovery, and end-to-end tests | In progress — nonce-based CSP, inline-attribute blocking, rewritten-response header cleanup, Chromium media QA passed; Firefox/WebKit, repeated/near-limit media, long-video/failure-recovery, and scoped source-audit CI added; physical-device QA remains open |

## Browser editing foundation

- Image Studio supports local JPEG/PNG/WebP/AVIF selection where supported, up to 30 MB and 40 megapixels, brightness/contrast/saturation, 90-degree rotation, horizontal/vertical flip, centered crop ratios, original comparison, undo/redo (up to 40 states), reset, and PNG/JPEG/WebP export with quality and output-size controls.
- Video Studio beta supports local MP4/WebM/MOV sources where supported, up to 200 MB per source, add/remove/reorder, per-clip 0.01-second trim, sequential timeline playback, and real-time WebM rendering through canvas capture and browser MediaRecorder.
- Prompt Studio builds structured image/video prompts locally; it does not generate media or call an AI service.
- Media stays in the browser; the source is not overwritten and no automatic server upload is implemented.
- Timeline model regressions run in Node; real Chromium QA verifies sequential playback and decodes a multi-clip export with FFmpeg. Codec variation, memory pressure on near-limit sources, and physical-device QA remain concerns.
- Video Studio provides one sequential video track; transitions, captions, audio mixing controls, and advanced effects are not available.

## AI editing foundation

- `docs/AI-EDITING-PIPELINE.md` defines operation catalogues, job contract, provider adapter interface, privacy gates, and Rp0 activation rule.
- Actual AI inference remains disabled. No model weights are downloaded and no cloud API is called.
- Resource limits and audit events are validation primitives only; they are not connected to a live worker or persistent log sink.
- A future engine must pass license, capacity, privacy, cost, cancellation, and output-quality review before activation.

## Cloudflare and Rp0 constraints

- Cloudflare Workers is a lightweight control plane, not a Linux VPS, GPU host, or long-running video renderer.
- No paid GPU server, hosted inference API, or cloud media upload is enabled.
- Both AI engines remain disabled under Rp0/month.
- No paid plan, card, billing, usage-based service, or trial-credit dependency may be enabled.

## Operating rule

Never route private media to cloud automatically. If an engine is unavailable, report it explicitly; do not simulate successful AI output or silently fall back to another engine.

## QA evidence

See [QA Execution Plan](QA-EXECUTION-PLAN.md) for the desktop/mobile matrix, real-media cases, performance measurements, security follow-ups, and explicit distinction between CI checks and manual browser QA.
