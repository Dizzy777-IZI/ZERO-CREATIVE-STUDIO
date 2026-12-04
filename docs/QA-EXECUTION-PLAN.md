# ZERO Creative Studio — QA Execution Plan

Status date: 2026-12-04  
Target branch: `feat/zero-studio-workspace-shell`  
Target PR: [#25](https://github.com/Dizzy777-IZI/ZERO-CREATIVE-STUDIO/pull/25)  
Current audited code head before this documentation update: `16f41f84e7969a35196aa9b95a85e47efb37896d`

## Verification rules

- Automated Node/Python tests and HTTP smoke checks are not real-browser visual QA.
- A passing CI job does not prove media import/export on physical devices or browser codec compatibility.
- Do not mark a manual check complete without recording browser/version, viewport/device, test asset characteristics, observed result, and any console/network errors.
- Test only with synthetic or non-sensitive sample media. Keep network inspection open to confirm media bytes are not transmitted.
- No paid test service, AI API, production deployment, merge, or media upload to a server is permitted.

## Current verified state

| Area | Verified evidence | Status |
|---|---|---|
| Python routing tests | Current head run #47283939680, Python 3.11 and 3.12 jobs | In progress |
| Node regression tests | Current head run #47283939680, complete Node suite | In progress |
| Dependency audit | Current head run #47283939680, pip-audit and npm audit steps | Pending |
| Wrangler static bundle validation | Current head run #47283939680, build dry-run | Pending |
| Preview HTTP routes and CSP headers | Latest run pending; preview smoke now checks nonce policy and HEAD behavior | Pending |
| CodeQL | Current head run #47283939585, Python and JavaScript/TypeScript | In progress |
| Desktop visual QA | No authorized real-browser session or browser automation evidence available in this execution | Not run |
| Mobile visual QA | No authorized real-device/emulated-browser session evidence available in this execution | Not run |
| Real photo/video assets | Current automated editor tests use controlled mocks; no physical-device media QA recorded | Not run |
| Large-media memory/performance | Resource lifecycle now has dynamic mocked replacement/unload tests; no browser heap, task-manager, timing, or repeated-import measurements recorded | Not run |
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

1. HTML responses receive a cryptographically random per-response nonce for inline script and style blocks. The CSP does not include `'unsafe-inline'`; `script-src-attr 'none'` and `style-src-attr 'none'` explicitly block inline event-handler and style attributes. A source audit and regression test cover all five HTML pages.
2. When the Worker rewrites HTML to inject nonces, it removes representation metadata that would otherwise become stale: content length/encoding, content digests, ETag, Last-Modified, and byte-range headers. A regression test supplies these headers and verifies they are absent from the rewritten response.
3. Bodyless HTML responses (including HEAD) receive a restrictive CSP without a nonce and retain an empty body. API responses remain GET-only/read-only with a restrictive CSP and no-store cache policy.
4. Automated tests validate Worker logic and markup. The preview HTTP smoke workflow now also checks the live nonce policy, inline-attribute restrictions, and HEAD response policy. These HTTP checks do not replace a real browser CSP-console check. Desktop/mobile browser QA remains outstanding.
5. Browser editors use object URLs for local media. Dynamic mocked tests now exercise photo/video source URL revocation on replacement and page exit; video page-exit cleanup also detaches the media source and calls load() before revocation. These tests do not measure browser RAM. Real memory recovery after repeated import/edit/export must still be measured.
6. A source-level scan of the five browser HTML pages found no eval/Function constructor, document.write, innerHTML assignment, XMLHttpRequest, external HTTP URL, fetch call, inline event handler, or style attribute. This is a scoped static scan, not a complete penetration test.
7. No antivirus/malware scan is claimed. CodeQL and dependency audits do not inspect arbitrary user media as antivirus.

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
4. Verify the nonce CSP and response headers in a real browser against the PR preview; investigate any CSP console violations.
5. Measure actual browser/task-manager memory across repeated large-media imports, edits, exports, and resets on desktop and mobile; never substitute static source assertions for measured RAM.
6. Update this document with measured results; never mark unrun checks as passed.
