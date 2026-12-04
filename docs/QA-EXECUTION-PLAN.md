# ZERO Creative Studio — QA Execution Plan

Status date: 2026-12-04  
Target branch: `feat/zero-studio-workspace-shell`  
Target PR: [#25](https://github.com/Dizzy777-IZI/ZERO-CREATIVE-STUDIO/pull/25)  
Current audited head before this documentation update: `7bbe28e08a4adb949b7576f798a48c3f3c8fc393`

## Verification rules

- Automated Node/Python tests and HTTP smoke checks are not real-browser visual QA.
- A passing CI job does not prove media import/export on physical devices or browser codec compatibility.
- Do not mark a manual check complete without recording browser/version, viewport/device, test asset characteristics, observed result, and any console/network errors.
- Test only with synthetic or non-sensitive sample media. Keep network inspection open to confirm media bytes are not transmitted.
- No paid test service, AI API, production deployment, merge, or media upload to a server is permitted.

## Current verified state

| Area | Verified evidence | Status |
|---|---|---|
| Python routing tests | GitHub Actions run #47172920763, Python 3.11 and 3.12 jobs | Passed |
| Node regression tests | Same run, complete Node suite | Passed |
| Dependency audit | Same run, pip-audit and npm audit steps | Passed |
| Wrangler static bundle validation | Same run, build dry-run | Passed |
| Preview HTTP routes | Same run, Cloudflare Preview HTTP smoke job | Passed |
| CodeQL | Run #47172920795, Python and JavaScript/TypeScript | Passed |
| Desktop visual QA | No real-browser session evidence recorded | Not run |
| Mobile visual QA | No real-device/emulated-browser session evidence recorded | Not run |
| Real photo/video assets | Current automated editor tests use controlled mocks; no physical-device media QA recorded | Not run |
| Large-media memory/performance | No browser heap, task-manager, timing, or repeated-import measurements recorded | Not run |
| Production deployment | Not part of this validation | Not performed |

## Manual browser QA matrix

Run against the PR preview, not production:

- Preview base: `https://feat-zero-studio-workspace-shell-zero-creative-studio.jayagitasuryacandra98.workers.dev/`
- Workspace: `/studio.html`
- Image Studio: `/editor.html`
- Video Studio: `/video-editor.html`
- Prompt Studio: `/prompt-studio.html`

Record actual browser/version and viewport for every run.

### Desktop layout and interaction
- Chromium-based browser at 1366×768 and 1920×1080.
- Firefox and Safari/WebKit where available.
- Verify navigation, focus order, visible focus, skip link, keyboard controls, labels, contrast, responsive overflow, and browser console.
- Confirm inspector controls remain usable at short viewport heights and browser zoom 200%.

### Mobile layout and interaction
- Narrow viewport at 360×800 and 390×844, plus one tablet width.
- Verify no horizontal page overflow, controls remain reachable, file input works, video controls are not clipped, and touch targets are usable.
- Check portrait/landscape rotation and safe-area behavior where applicable.

### Image Studio real-file checks
Use synthetic JPEG, PNG with transparency, WebP, and AVIF (if supported); include a small image, a large image below 40 MP, a file above 30 MB, and a file above 40 MP.
- Verify valid import, unsupported/corrupt/empty/oversized rejection, replacement import, and recovery after failed import.
- Exercise brightness/contrast/saturation, rotate, flips, crop ratios, original compare, undo/redo limit, reset, and keyboard shortcuts.
- Export PNG, JPEG, and WebP at each size cap; verify output opens, dimensions do not exceed selected cap, transparency behavior is correct, and original file bytes remain unchanged.
- Repeat imports/edits/exports and check memory returns toward baseline after source replacement/reset/page close.

### Video Studio real-file checks
Use short synthetic MP4 and WebM samples with known duration/audio; MOV only where browser supports it. Include a corrupt file, empty file, unsupported codec, file above 200 MB, and duration edge cases.
- Verify metadata load, replacement import, stale event protection, exact trim values, minimum-range validation, preview boundaries, reset, and export failure recovery.
- Confirm WebM export duration and playback in a second browser/player; inspect audio/video synchronization and whether audio is present as expected.
- Check recorder cleanup, stream track stopping, object URL revocation, and memory after repeated exports.
- Test background-tab behavior, interruption, and closing the page during export; ensure UI never reports a false success.

## Performance and memory measurements

For each supported browser, record:
- Device CPU/RAM and browser build.
- File size, dimensions or video duration, codec, and pixel count.
- Import/metadata time, first preview time, edit response, export wall time, output size.
- Peak memory if the browser exposes it; otherwise record browser/task-manager memory before import, peak, and after reset/replacement.
- Repeat three times; compare median and worst result.
- Verify UI remains responsive and failures are bounded. Do not infer memory safety solely from file-size limits.

Recommended initial stress tiers (synthetic media only):
- Image: 2 MP, 12 MP, 24 MP, near 40 MP; include 30 MB boundary.
- Video: 10 s, 60 s, 5 min; include files near 200 MB and high-resolution clips only on devices with sufficient free memory.
- Stop a run if browser memory pressure, tab crash, thermal throttling, or device instability appears.

## Security review findings / follow-up

1. Worker CSP currently permits `'unsafe-inline'` for scripts and styles because pages contain inline scripts/styles. This weakens XSS defense. Follow-up: migrate inline scripts/styles to same-origin assets or use per-response nonces/hashes, then remove `'unsafe-inline'` and add regression tests.
2. Worker static-asset gateway applies security headers to returned assets and restricts methods; API endpoints are GET-only and status is read-only. Keep tests for method rejection, unknown routes, missing asset binding, and all security headers.
3. Browser editors use object URLs for local media. Manual QA must verify old URLs are revoked on replacement/error/reset and recorder tracks/listeners are stopped after success, failure, or interruption.
4. Current automated tests use mocked DOM/media APIs. They do not validate actual browser codec, Canvas, memory, rendering, or mobile interaction behavior.
5. No antivirus/malware scan is claimed. Dependency audit and CodeQL do not inspect arbitrary user media as antivirus.

## Exit criteria

- Desktop and mobile browser matrix has recorded evidence and no unresolved P0/P1 defects.
- Real-file import/edit/export tests pass for supported formats; unsupported formats fail clearly without stale UI.
- Exported media opens and has expected dimensions/duration/audio behavior.
- Repeated import/export/reset does not show unbounded memory growth or leaked active tracks/object URLs.
- CSP hardening follow-up is implemented and regression-tested before enabling any user-generated remote content or server-side upload.
- All fixes are committed to the PR branch and relevant GitHub Actions checks pass.

## Current next actions

1. Run real-browser desktop/mobile QA using the matrix above.
2. Fix any confirmed P0/P1 editor defects and add a regression test per defect.
3. Measure large-media behavior on a representative desktop and mobile device.
4. Harden CSP by removing inline execution allowance only after the editor scripts/styles are migrated safely.
5. Update this document with measured results; never mark unrun checks as passed.
