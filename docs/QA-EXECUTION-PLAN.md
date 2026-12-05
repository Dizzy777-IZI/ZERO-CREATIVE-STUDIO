# ZERO Creative Studio — QA Execution Plan

Status date: 2026-12-05  
Target branch: `feat/zero-studio-workspace-shell`  
Target PR: [#25](https://github.com/Dizzy777-IZI/ZERO-CREATIVE-STUDIO/pull/25)  
Current test expansion head: `1b61e129d5d0446fa4fcf42e49fdfbaa4e43be36` (CI queued at documentation time)

## Verification rules

- Automated Node/Python tests and HTTP smoke checks are not real-browser visual QA.
- A passing CI job does not prove media import/export on physical devices or browser codec compatibility.
- Do not mark a manual check complete without recording browser/version, viewport/device, test asset characteristics, observed result, and any console/network errors.
- Test only with synthetic or non-sensitive sample media. Keep network inspection open to confirm media bytes are not transmitted.
- No paid test service, AI API, production deployment, merge, or media upload to a server is permitted.

## Current verified state

| Area | Verified evidence | Status |
|---|---|---|
| Python routing tests | Run #47285986436, Python 3.11 and 3.12 jobs | Passed |
| Node regression tests | Run #47285986436, complete Node suite | Passed |
| Dependency audit | Run #47285986436, pip-audit and npm audit steps | Passed |
| Wrangler static bundle validation | Run #47285986436, build dry-run | Passed |
| Preview HTTP routes and CSP headers | PR run #47285992369; live preview nonce policy, inline-attribute restrictions, and HEAD behavior | Passed |
| CodeQL | Run #47285986389, Python and JavaScript/TypeScript | Passed |
| Desktop browser QA | Chromium headless at 1366×768; navigation, layout, media import/edit/export, and CSP runtime checks | Passed |
| Mobile visual QA | No authorized real-device/emulated-browser session evidence available in this execution | Not run |
| Real browser media files | Browser-generated 12 MP PNG and 1080p WebM fixtures; import, edit/trim, undo/redo, and export in Chromium | Passed — synthetic fixtures only |
| Large-media memory/performance | Chromium process RSS and JS heap sampled during 12 MP image and 1080p video workflows; see measured results below | Measured — aggregate RSS is approximate |
| Firefox browser QA | New Playwright Firefox desktop/narrow-viewport route, layout, and CSP suite; CI run #47454403415 | Queued — result pending |
| WebKit browser QA | New Playwright WebKit desktop/mobile-emulation route, layout, and CSP suite; CI run #47454403415 | Queued — WebKit is not Safari on Apple hardware |
| Repeated image memory cycles | Three 12 MP import/edit/replacement cycles with RSS/PSS/JS heap samples | Queued — CI result pending |
| Near-limit image checks | 39,992,976-pixel image acceptance, >40 MP rejection, and >30 MiB rejection/recovery | Queued — CI result pending |
| Video size boundary | >200 MiB rejection while preserving the loaded preview | Queued — CI result pending |
| Long video and export recovery | 60-second synthetic WebM source and forced MediaRecorder-constructor failure recovery | Queued — CI result pending |
| Scoped source security audit | Five HTML pages plus Worker CSP, inline attributes/sinks, stale headers, HTTP method and CORS assertions | Queued — CI result pending |
| Physical iPhone/Android, Safari, and manual device QA | No physical devices or interactive device session available in this execution | Not run — requires owner/device session |
| Independent antivirus/malware scanning | No AV scanner or isolated malware-analysis environment connected | Not run — CodeQL/dependency audits are not antivirus |
| Production deployment | Not part of this validation | Not performed |

## Chromium browser QA results

Automated run: [ZERO Browser QA #47285986430](https://github.com/Dizzy777-IZI/ZERO-CREATIVE-STUDIO/actions/runs/47285986430).

- Desktop Chromium headless: 1366×768; all five routes loaded and exposed visible main content without horizontal overflow.
- Mobile Chromium emulation: 360×800 and 390×844; workspace, Image Studio, Video Studio, and Prompt Studio passed layout checks.
- Runtime CSP: no browser `securitypolicyviolation` events on the tested pages.
- Image fixture: synthetic 4,000×3,000 PNG (12 MP, 11.84 MB); import, brightness adjustment, undo/redo, 2,048 px maximum-edge PNG export (2,048×1,536, about 2.16 MB), and replacement with a 128×96 image passed.
- Video fixture: synthetic 1,920×1,080 WebM (about 1.36 s); import, preview, trim, and WebM export (about 175 KB) passed. The MediaRecorder fixture is remuxed to include duration metadata before import.

### Measured Chromium memory samples

These are summed RSS samples from the Chromium process tree, not a device-level memory profiler. Summed RSS can double-count shared pages; use as approximate comparative measurements, not exact physical RAM consumption.

| Workflow | Before | Peak | After replacement | After page close |
|---|---:|---:|---:|---:|
| 12 MP image import/edit/export | 517.7 MiB | 1,192.3 MiB | 837.1 MiB | 396.1 MiB |
| 1080p video preview/trim/export | 554.7 MiB | 1,050.1 MiB | — | 400.0 MiB |

- Image JavaScript heap sample: 47.4 MB after import and after replacing with the small image.
- RSS returned below the initial sample after closing each editor page in this run.
- The peak is high and merits repeat testing on representative physical devices. A single run does not establish a memory-leak threshold or guarantee behavior for 40 MP images, 200 MB video, Firefox, Safari, or lower-memory phones.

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
4. Automated tests validate Worker logic and markup. The preview HTTP smoke workflow checks live nonce policy, inline-attribute restrictions, and HEAD response policy. Chromium browser QA also observed no CSP runtime violations. Firefox/Safari and physical-device CSP checks remain outstanding.
5. Browser editors use object URLs for local media. Dynamic mocked tests exercise photo/video source URL revocation on replacement and page exit; Chromium browser QA also records aggregate RSS and JS heap for one synthetic 12 MP image and one 1080p video cycle. Repeat runs, larger boundary files, and physical-device measurements remain required.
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
