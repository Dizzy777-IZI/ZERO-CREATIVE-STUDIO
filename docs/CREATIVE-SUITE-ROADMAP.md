# ZERO Creative Suite — Product Scope and Delivery Gates

This document is the implementation contract for the unified ZERO editing website. It is intentionally explicit about what works, what is only a prototype, and what is blocked by compute or infrastructure.

## Product direction

Build one simple creative workspace with a prompt-first entry point and dedicated editors. Higgsfield is a product reference for workflow breadth (image, video, prompt-driven editing, inpainting, image/video generation, effects, and short-form workflows), not a source of copied code, branding, assets, or proprietary models.

## Product modules and current truth

| Module | Target capability | Current repository state | Completion gate |
|---|---|---|---|
| Dashboard | One entry point, clear tool status, responsive navigation | Static dashboard exists | All links resolve, current feature status is truthful |
| Prompt Studio | Natural-language direction, prompt templates, editable plan, route into tools | Deterministic parser supports basic English/Indonesian photo adjustments and video trim; automated parser tests added, awaiting CI execution | Unit tests for supported grammar, clear rejection for unsupported requests, no false AI claims |
| Photo Studio | Adjustments, crop/transform, masks, undo/redo, export | Browser-local editor exists; manual mask and optional person segmentation are implemented | Real-device QA for import, editing, masking, export, recovery and memory limits |
| Creative Lab | Local procedural art and prompt composition | Canvas-based procedural artwork and prompt composer exist | Seed reproducibility, export QA, accessibility and mobile QA |
| AI image generation | Text-to-image, image variations, inpainting, background/object editing, upscale | Not connected; no inference engine enabled | Select a legally usable model, verify browser/hardware requirements, run actual local inference, document limits |
| Video Studio | Trim, preview, export | Single-clip browser-native trim foundation exists | Fix and pass Chromium export E2E; test audio sync, Safari/Firefox, large files |
| Video Editor | Multi-clip timeline, tracks, transitions, captions, keyframes, audio controls | Not implemented | Timeline model, project persistence, playback/render tests, export QA |
| AI video | Text/image-to-video, motion/camera controls, consistent subjects, effects, upscale | Not connected; no inference engine enabled | Requires a tested local video model and suitable hardware or an explicitly approved inference host |
| Projects and assets | Reopenable projects, source references, export history, storage management | Photo IndexedDB recovery exists; no unified project library | Versioned project schema, quota handling, migration, deletion and recovery tests |
| Engine orchestration | Private/local first, cloud only after explicit consent, progress/cancel | Routing policy foundations exist; inference engines disabled | End-to-end job lifecycle, queue, cancel, progress, consent and no silent fallback |
| Security and privacy | Local-first processing, strict CSP, bounded inputs, safe downloads, explicit external requests | Security headers, file limits, AI model integrity checks and consent exist | Threat review, browser testing, dependency review and data-flow verification |

## Delivery order

### Gate 0 — Stabilize the existing Preview
1. Confirm the exact deployed Preview commit; never assume a branch update has reached Preview.
2. Resolve the failing Chromium video export test without weakening or deleting the test.
3. Run Python 3.11/3.12, Worker smoke, editor safety, prompt parser, Chromium E2E and Wrangler dry-run checks.
4. Verify photo import/export, IndexedDB recovery, AI model download/inference, video import/trim/export and mobile layout in a real browser.
5. Publish a Preview link only after the exact commit is confirmed deployed.

### Gate 1 — Make the prompt workflow useful
1. Expand the supported bilingual grammar only where the underlying editor has a real control.
2. Validate ranges and show the exact proposed settings before applying.
3. Add preset templates for portrait, product, cinematic, social post and basic video trim.
4. Persist prompt history locally with clear delete controls.
5. Unsupported generative requests must be labeled as unavailable, not simulated as generated results.

### Gate 2 — Build the editing workspace
1. Introduce a versioned project document and local asset registry.
2. Add layer and mask operations to the photo workflow.
3. Add resize and platform aspect-ratio presets.
4. Add video timeline data structures, multiple clips, audio tracks and captions.
5. Implement undo/redo and project recovery for every supported edit operation.

### Gate 3 — Evaluate real local AI
1. Benchmark candidate image models on supported browsers and ordinary consumer hardware.
2. Record model size, license, VRAM/RAM, startup time, generation time and output limits.
3. Use WebGPU/WebAssembly only when supported; provide a deterministic no-AI fallback.
4. Do not download large models without an explicit user action and clear size disclosure.
5. Do not send media to a third party or cloud host without separate per-job consent.

### Gate 4 — Video AI and advanced generation
1. Evaluate text/image-to-video and motion models only after hardware feasibility is demonstrated.
2. Require a tested local runtime or an explicitly approved private host.
3. Keep cloud inference disabled under the Rp0/month operating policy.
4. Never represent a prompt composer, procedural canvas, mock output or queued job as real generative inference.

### Gate 5 — Release readiness
1. Complete security, privacy, accessibility, mobile, browser and performance testing.
2. Test cancellation, tab close, memory pressure, corrupt media, oversized media and failed model downloads.
3. Add export provenance and local project cleanup.
4. Keep the release on Preview until the owner explicitly approves any production action.

## Non-negotiable operating constraints

- Rp0/month: no paid APIs, paid GPU, paid storage, paid automation or paid fallback.
- No production deploy, merge, account changes or secrets without explicit approval.
- Media remains local unless a future, separate per-job consent flow explicitly states otherwise.
- Never store provider credentials in the public repository or client-side source.
- No false claim of browser inference based only on mocks, static checks, or Wrangler dry-run.
- A feature is complete only when implementation, tests, privacy disclosure and a usable Preview all agree.

## Current next actions

1. Run the newly added bilingual prompt parser tests in CI and fix any failures.
2. Re-run the full CI suite on the latest PR head.
3. Resolve the Chromium video metadata/export failure if it persists.
4. Verify and publish a Preview for the latest commit.
5. Continue with project persistence and the multi-track video timeline only after Gate 0 passes.
