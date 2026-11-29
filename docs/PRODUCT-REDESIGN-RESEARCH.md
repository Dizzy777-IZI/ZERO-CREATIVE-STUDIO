# ZERO Creative Studio — Product & Engineering Rebuild Research

Status: Research baseline / proposal
Date: 2026-11-29
Constraint: Rp0 operating budget; no paid APIs, billing activation, paid GPU, or AI model downloads to the user's PC.

## 1. Executive decision

Stop styling the current pages independently. Rebuild the experience as one coherent creative application with shared navigation, shared design tokens, reusable components, explicit feature states, and dedicated editing workspaces.

The current product is a prototype, not yet a professional creative suite:
- Dashboard: one static HTML page with sidebar, hero, tool cards and status panel.
- Image, video and prompt tools: independent HTML documents with separate CSS and interaction patterns.
- Image editor: basic deterministic adjustments and PNG export.
- Video editor: single-segment trim/export; not a multi-track nonlinear editor.
- Prompt Studio: local prompt text builder; not an image/video generator.
- Cloud and private inference: disabled; no private inference host exists.

Improve coherence without implying unavailable AI or advanced editing features already work.

## 2. Product research: lessons from mature creative suites

Higgsfield describes a suite organized around specialized jobs: image generation, cinematic video, ads, character consistency, node-based workflows and agent-led production. The lesson is to organize ZERO around clear jobs-to-be-done and a connected production workflow, not to copy its branding or claim feature parity.

References:
- https://higgsfield.ai/creator-hub/help-center/getting-started/what-is-higgsfield
- https://higgsfield.ai/creator-hub/help-center/tools/which-higgsfield-tool-should-i-use
- https://higgsfield.ai/creator-hub/changelog

Product principles:
1. Start from the user's intended outcome, not a disconnected list of utilities.
2. Separate stages into understandable workspaces: Projects, Image, Video, Prompt, Assets and Export.
3. Use one consistent application shell and interaction language.
4. Make the primary canvas the visual focus; keep controls contextual.
5. Show honest capability states: Available, Beta, Planned, Disabled, Requires engine.
6. Treat AI generation as future capability until a real, tested inference engine is connected.
7. Provide a beginner path with progressive disclosure for advanced controls.

## 3. Proposed information architecture

### Global application shell
- Left navigation: Home, Projects, Image Studio, Video Studio, Prompt Studio, Settings.
- Contextual project panel: current project, assets and recent actions where relevant.
- Top command bar: breadcrumbs, project name, undo/redo when supported, save state and export.
- Main workspace: page-specific canvas and tools.
- Status area: privacy classification, processing route, capability state and error feedback.

### Home / Projects
- Primary action: New project.
- Recent projects with thumbnail, type, last edited time and local-only indicator.
- Quick-start actions for image editing, video trimming and prompt drafting.
- No fake activity, fake AI generations, fabricated metrics or placeholder projects presented as real.

### Image Studio
- Center: large checkerboard-backed canvas with fit, zoom and before/after.
- Left: import, assets and tool navigation.
- Right inspector: Adjust, Transform, Effects (only implemented effects), Export.
- Visible original-vs-edited state and non-destructive edit parameters.
- Keep decoding, rendering and export local by default.
- Evaluate future segmentation/inpainting separately for memory, model footprint and privacy. Never silently download a model to the user's device.

### Video Studio
- Center: preview monitor with explicit playback state.
- Bottom: timeline and trim range; only show tracks/features that actually work.
- Side panel: clip properties and export.
- Clearly label current single-clip trimming as Beta.
- Do not present multi-track editing, transitions, captions, audio mixing or AI video tools as available until implemented and tested.

### Prompt Studio
- Treat as a prompt-writing workbench, not a generator.
- Support reusable drafts, structured fields, copy/export, examples and validation.
- State prominently that output is text only and no external AI service is called.

## 4. Visual design direction

Create an original ZERO visual language. Do not copy Higgsfield branding, layouts, icons or assets.

Art direction:
- Premium, restrained, tool-first interface.
- Deep graphite workspace, neutral elevated surfaces, crisp typography, one restrained ZERO accent.
- Reduce decorative gradients, oversized marketing hero sections, generic emoji icons and unnecessary cards.
- Prioritize canvas area over decorative dashboard content.
- Use local/system fonts and local assets to avoid external network calls and recurring costs.

Initial design tokens:
- Background: #0B0D10
- Sidebar/chrome: #101318
- Surface: #171B22
- Raised surface: #1D232C
- Border: #2B323D
- Primary text: #F2F4F7
- Secondary text: #A0A8B5
- Accent: one controlled lime/green accent for primary action and positive state
- Warning and danger: semantic amber/red, never decorative

Final values must be checked for contrast, focus visibility and real device rendering.

## 5. Recommended frontend architecture

Decision proposal: React + TypeScript + Vite, built as static assets and served by Cloudflare Workers Static Assets.

Why:
- React's component/state model supports a shared shell and independently testable workspaces.
- TypeScript makes editor state, media metadata, job state and capability flags explicit.
- Vite produces optimized static assets suitable for Cloudflare static hosting.
- Cloudflare documents a React SPA workflow and static asset hosting on Workers.

References:
- https://react.dev/learn/thinking-in-react
- https://vite.dev/guide/
- https://vite.dev/guide/build
- https://developers.cloudflare.com/workers/static-assets/

Proposed source layout:
- src/app: application entry, routing and providers
- src/components: shell, navigation, command bar, inspector, canvas, timeline, dialogs and toasts
- src/features: projects, image, video, prompts and settings
- src/engines: browser, cloud and private adapters
- src/domain: media, project, capability and privacy schemas
- src/styles: design tokens and global styles
- src/workers: image and video workers
- src/cloudflare: edge API
- tests: unit, integration and browser E2E

Do not create empty scaffolding. Add modules only when a real feature requires them.

State and data rules:
- Keep domain state separate from view-only state.
- Derive values instead of duplicating them in state.
- Define schemas for projects, assets, edits, exports and capability status.
- Persist only necessary data; browser-local projects should use IndexedDB with clear controls.
- Never store credentials, API keys, authentication secrets or sensitive media metadata in localStorage.
- Every asynchronous media operation needs cancellation, cleanup, progress and failure handling.

## 6. Media-engine strategy

### Image
- Keep the original file immutable.
- Represent adjustments as a non-destructive edit recipe.
- Use Canvas 2D for deterministic basic adjustments.
- Evaluate OffscreenCanvas and Web Workers for heavy rendering so the main UI remains responsive.
- Handle dimensions, memory limits, EXIF orientation, color profiles and export failures explicitly.
- Do not promise RAW editing, layers, masks, generative fill or professional retouching until those operations exist.

Reference: https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas

### Video
- Separate demuxing, frame decoding, timeline state, audio, encoding and muxing.
- MediaRecorder is suitable for a limited real-time capture/export path, but container and codec support vary by browser.
- WebCodecs provides lower-level frame/audio encode/decode and can run in dedicated workers. It does not itself demux or mux MP4/WebM containers; a compatible mux/demux layer is also required.
- Feature-detect APIs and codecs; never assume every browser supports the same formats.
- Use explicit duration, resolution, frame-rate, audio and memory limits.
- Test output by reopening files and verifying duration, seek, audio and playback.

References:
- https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API
- https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder
- https://developer.mozilla.org/en-US/docs/Web/API/MediaStream_Recording_API

### AI engine boundary
- Cloud and private engines remain disabled under the Rp0 constraint.
- PRIVATE/SENSITIVE content must never route to cloud.
- PUBLIC content still requires explicit per-job consent before cloud routing.
- No silent cloud fallback.
- Local inference is not an acceptable default if it requires downloading large models or consuming the user's PC RAM/VRAM/storage.
- A private server is a separate future project and requires a confirmed free operating budget before provisioning.

## 7. Security and privacy baseline

- Treat imported files, filenames, metadata, prompt text, URLs and API responses as untrusted input.
- Validate file size, MIME hints, decoded format, dimensions, duration and codec. Client checks improve usability but are not server security boundaries.
- Use restrictive Content Security Policy and security headers; avoid unsafe inline scripts as the app is modularized.
- Keep API routes allowlisted, read-only by default and method-restricted.
- Never expose secrets in browser bundles, repository files, logs or test fixtures.
- No automatic media uploads, analytics beacons or third-party scripts.
- Revoke object URLs and close ImageBitmap/VideoFrame resources when no longer needed.
- Add a dependency lockfile, dependency review and security checks to CI.

References:
- https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html
- https://cheatsheetseries.owasp.org/cheatsheets/Web_Frontend_Security_Cheat_Sheet.html

## 8. Accessibility and performance quality gates

Target WCAG 2.2 AA:
- Keyboard operation for every core control.
- Visible focus states.
- Semantic landmarks and accessible names.
- Contrast that does not rely on color alone.
- Responsive reflow and usable touch targets.
- Reduced-motion support and readable status/error announcements.

Target Core Web Vitals:
- LCP <= 2.5 seconds
- INP <= 200 milliseconds
- CLS <= 0.1

These targets are not considered passed until measured on a deployed build and real device conditions.

References:
- https://www.w3.org/TR/WCAG22/
- https://developers.google.com/search/docs/appearance/core-web-vitals
- https://web.dev/articles/defining-core-web-vitals-thresholds

## 9. Testing strategy

Every release must pass:
1. Type checking and linting.
2. Unit tests for domain rules and media utilities.
3. Component tests for controls, loading, error, disabled and empty states.
4. Integration tests for import -> edit -> preview -> export.
5. Browser E2E tests at desktop and mobile breakpoints.
6. Security tests: no unexpected network requests, no file upload, no credential exposure, correct CSP and API method/path behavior.
7. Media output tests: reopen exported files, verify format, dimensions/duration, seek and audio where supported.
8. Accessibility checks: keyboard, focus, contrast and automated audit.
9. Production smoke tests for every route and API endpoint.
10. Manual visual review at common desktop/mobile sizes.

A passing source test is not a substitute for a live browser test. A successful deployment build is not proof that the production URL works.

## 10. Rebuild phases and acceptance criteria

### Phase 0 — Audit and freeze
Record current behavior and known defects. Mark current deployment as prototype. Preserve working local editors and privacy constraints. Avoid production-breaking refactors.

### Phase 1 — Design system and application shell
Create shared tokens, typography, buttons, inputs, panels, menus, dialogs and feedback components. Build responsive navigation and command bar, then Home / Projects.
Acceptance: every route looks and behaves like the same application; keyboard and mobile navigation work.

### Phase 2 — Image Studio
Rebuild around a large canvas and contextual inspector. Preserve basic adjustments and export. Add undo/redo only when backed by a tested edit-history model.
Acceptance: import/edit/export works on representative images without corrupting the original.

### Phase 3 — Video Studio
Improve preview, trim controls, timeline presentation and export feedback. Keep advanced timeline features marked as future work.
Acceptance: exported clips play, seek, report duration and retain audio when supported.

### Phase 4 — Prompt Studio and project persistence
Unify prompt drafts and project metadata. Add local persistence only after import/export and privacy controls are tested.
Acceptance: drafts survive refresh, can be deleted/exported, and never leave the browser.

### Phase 5 — Hardening and release
Complete responsive, accessibility, performance and security tests. Deploy Preview first, test it, then promote to Production.
Acceptance: live route/API smoke tests and manual visual QA pass.

## 11. Non-goals

- No paid API, subscription, GPU, card authorization or billing activation.
- No production deployment before Preview QA.
- No claim of AI generation without a connected, tested inference engine.
- No downloading AI models to the user's personal PC.
- No feature-parity claim against commercial creative suites.
- No copied brand assets, proprietary layouts or copyrighted visual material.

## 12. Research references

- Higgsfield product overview: https://higgsfield.ai/creator-hub/help-center/getting-started/what-is-higgsfield
- Higgsfield tool selection: https://higgsfield.ai/creator-hub/help-center/tools/which-higgsfield-tool-should-i-use
- React component/state design: https://react.dev/learn/thinking-in-react
- Vite production builds: https://vite.dev/guide/build
- Cloudflare Static Assets: https://developers.cloudflare.com/workers/static-assets/
- WCAG 2.2: https://www.w3.org/TR/WCAG22/
- Core Web Vitals: https://developers.google.com/search/docs/appearance/core-web-vitals
- OffscreenCanvas: https://developer.mozilla.org/en-US/docs/Web/API/OffscreenCanvas
- WebCodecs: https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API
- MediaRecorder: https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder
- OWASP CSP: https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html
- OWASP HTML5 security: https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html
