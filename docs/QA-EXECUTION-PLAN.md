# ZERO Creative Studio — QA Execution Plan

Status date: 2026-12-05  
Target branch: `feat/zero-studio-workspace-shell`  
Target PR: [#25](https://github.com/Dizzy777-IZI/ZERO-CREATIVE-STUDIO/pull/25)  
Latest verified test head: `8985ce07a32e5389c5c14c29d4969bfa6990e22c` (Router Tests, CodeQL, Browser QA, and ClamAV repository scan completed successfully on 2026-12-05)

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
| Mobile viewport smoke QA | Chromium, Firefox, and WebKit Playwright at 360×800 and 390×844; layout, main visibility, overflow, native control visibility | Passed — viewport emulation only, not physical-device QA |
| Real browser media files | Browser-generated 12 MP PNG and 1080p WebM fixtures; import, edit/trim, undo/redo, and export in Chromium | Passed — synthetic fixtures only |
| Large-media memory/performance | Chromium process RSS and JS heap sampled during 12 MP image and 1080p video workflows; see measured results below | Measured — aggregate RSS is approximate |
| Firefox browser QA | Playwright Firefox desktop and 360×800/390×844 route, layout, and CSP suite; CI run #47513866178 | Passed |
| WebKit browser QA | Playwright WebKit desktop and 360×800/390×844 route, layout, and CSP suite; native-control CSP quirk narrowly classified; CI run #47513866178 | Passed — WebKit is not Safari on Apple hardware |
| Repeated image memory cycles | Three 12 MP import/edit/replacement cycles with RSS/PSS/JS heap samples; page-close memory sample | Passed — samples fluctuate; not a formal leak guarantee |
| Near-limit image checks | 39,992,976-pixel image accepted; >40 MP rejected; 30 MiB boundary and >30 MiB rejection | Passed |
| Video size boundary | 200 MiB + 1 byte rejected while preserving the loaded preview | Passed |
| Long video and export recovery | 60-second synthetic WebM source; trim/export; forced MediaRecorder-constructor failure recovery | Passed |
| Scoped source security audit | Five HTML pages plus Worker CSP, inline attributes/sinks, stale headers, HTTP method and CORS assertions | Passed |
| ClamAV repository malware scan | ClamAV signatures refreshed; repository worktree scanned; no detections; log artifact retained | Passed — repository files only, not uploaded media or production runtime |
| Physical iPhone/Android, Safari, and manual device QA | No physical devices or interactive device session available in this execution | Not run — requires owner/device session |
| Independent antivirus/malware scanning | No AV scanner or isolated malware-analysis environment connected | Not run — CodeQL/dependency audits are not antivirus |
| Production deployment | Not part of this validation | Not performed |

## Latest PR CI results (2026-12-05)

All three workflows completed successfully for head `e7546fa898f8de6b56dd5769c3d55b73ae1508f6`:

- [ZERO Router Tests #47513866136](https://github.com/Dizzy777-IZI/ZERO-CREATIVE-STUDIO/actions/runs/47513866136): Python 3.11/3.12, Node regression, dependency audits, Wrangler validation, and preview HTTP smoke test passed.
- [ZERO CodeQL Security Scan #47513866187](https://github.com/Dizzy777-IZI/ZERO-CREATIVE-STUDIO/actions/runs/47513866187): Python and JavaScript/TypeScript analysis passed.
- [ZERO Browser QA #47513866178](https://github.com/Dizzy777-IZI/ZERO-CREATIVE-STUDIO/actions/runs/47513866178): Chromium media stress QA, Firefox smoke QA, and WebKit smoke QA passed.

Chromium media evidence from this run:
- 200 MiB + 1 byte video rejected while preserving the currently loaded source.
- Forced `MediaRecorder` constructor failure recovered cleanly: full-video range restored, export button re-enabled, and source preview remained visible.
- A 60-second synthetic video imported; one-second trim/export passed. The 1080p trim/export workflow also passed.
- Three repeated image import/edit/replace cycles completed. JS heap samples remained at 35.1 MB; process PSS varied between cycles and returned to about 220 MiB after closing the editor page. This is useful evidence, not proof of zero leaks.
- 39,992,976-pixel image accepted; the >40 MP boundary was rejected. Peak process RSS/PSS reached approximately 1.31 GiB/979 MiB, so large-image memory pressure remains a real device-compatibility concern.

WebKit produced `style-src-attr` events only on pages containing native select controls. The same minimal native-control probe reproduces the behavior; raw HTML style attributes and runtime inline-style nodes were absent, and all controls remained visible/usable. The test narrowly classifies this known engine behavior; CSP remains strict with `style-src-attr 'none'` and no `unsafe-inline`.

## Scoped manual source review (not a penetration test)

Reviewed the current Worker and inline application scripts in `editor.html`, `video-editor.html`, and `prompt-studio.html` at the verified PR head. No `innerHTML`/`outerHTML` assignment, `insertAdjacentHTML`, `eval`, `Function` constructor, string-based timer execution, `document.write`, `XMLHttpRequest`, `postMessage`, cookie access, or hard-coded external URL was found in the reviewed client scripts. Dynamic object URLs are used for local media and have explicit revocation paths. The Worker keeps API endpoints GET-only, returns no-store JSON, rejects unknown API paths, and serves only the read-only status/health surface.

Limitations: this is a source review plus automated regression/security checks, not dynamic penetration testing, fuzzing, dependency exploitability assessment, malware analysis, or antivirus scanning. No AV scanner, real Safari installation, or physical iPhone/Android device session was available. Do not interpret CodeQL or dependency audit success as proof that uploaded media is malware-free.

## Chromium browser QA results

Automated run: [ZERO Browser QA #47513866178](https://github.com/Dizzy777-IZI/ZERO-CREATIVE-STUDIO/actions/runs/47513866178).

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
4. Automated tests validate Worker logic and markup. The preview HTTP smoke workflow checks live nonce policy, inline-attribute restrictions, and HEAD response policy. On current PR head `ec0410c6b0ec5c6af8397647fc03cbaa6f4fda98`, Playwright Firefox and WebKit completed desktop (1366×768) and mobile-emulation (360×800, 390×844) route/layout/CSP checks across five routes. Chromium desktop/mobile media QA also passed. WebKit is a Safari-engine approximation, not Safari on Apple hardware; physical-device checks remain outstanding.
5. Browser editors use object URLs for local media. Dynamic mocked tests exercise photo/video source URL revocation on replacement and page exit; Chromium browser QA also records aggregate RSS and JS heap for one synthetic 12 MP image and one 1080p video cycle. Repeat runs, larger boundary files, and physical-device measurements remain required.
6. A source-level scan of the five browser HTML pages found no eval/Function constructor, document.write, innerHTML assignment, XMLHttpRequest, external HTTP URL, fetch call, inline event handler, or style attribute. This is a scoped static scan, not a complete penetration test.
7. ClamAV repository-source scan passed on current PR head with no detections. This does not scan user-uploaded media or production runtime, and does not replace an independent security assessment.

## Exit criteria

- Desktop and mobile browser matrix has recorded evidence and no unresolved P0/P1 defects.
- Real-file import/edit/export tests pass for supported formats; unsupported formats fail clearly without stale UI.
- Exported media opens and has expected dimensions/duration/audio behavior.
- Repeated import/export/reset does not show unbounded memory growth or leaked active tracks/object URLs.
- CSP hardening follow-up is implemented and regression-tested before enabling any user-generated remote content or server-side upload.
- All fixes are committed to the PR branch and relevant GitHub Actions checks pass.

## Additional malware scanning gate

- Added `.github/workflows/malware-scan.yml` to run ClamAV against checked-out repository files on PR #25 and feature-branch pushes.
- The workflow refreshes ClamAV signatures, scans the repository worktree, and retains the scan log as a short-lived artifact. Latest PR run [#47513866153](https://github.com/Dizzy777-IZI/ZERO-CREATIVE-STUDIO/actions/runs/47513866153) completed successfully with **no detections**.
- This is a repository-source malware scan only. It does not scan arbitrary user-uploaded media or running production infrastructure, and it does not replace an independent penetration test.

## Emulator QA results — 2026-12-05

- Current PR head `ec0410c6b0ec5c6af8397647fc03cbaa6f4fda98`: Router Tests, CodeQL, Browser QA, and ClamAV workflows all passed.
- Browser QA run [#47514036759](https://github.com/Dizzy777-IZI/ZERO-CREATIVE-STUDIO/actions/runs/47514036759): Playwright WebKit and Firefox passed desktop plus mobile viewport emulation (360×800 and 390×844) on `/`, `/studio.html`, `/editor.html`, `/video-editor.html`, and `/prompt-studio.html`. Checks cover visible main content, horizontal overflow, native select visibility, page errors, and CSP violations with the narrow WebKit native-control classifier.
- Chromium desktop/mobile media QA and scoped source security audit passed in the same run. This is PC-hosted browser automation; mobile viewport emulation does not exercise physical iOS/Android hardware, and WebKit does not establish Safari-on-device compatibility.
- Remaining: physical-device QA if required, and independent external penetration testing. No emulator can substitute for an independent external assessor.

## Current next actions

1. Arrange physical Safari/iPhone/Android QA only if/when access to those devices becomes available; current PC emulator coverage has passed.
2. Measure large-media behavior and memory on representative physical desktop/mobile devices; the near-40 MP image test showed substantial peak memory use.
3. Arrange an independent authorized penetration test before enabling untrusted uploads or remote processing. ClamAV repository scan has passed but is not an independent penetration test.
4. Keep PR #25 Draft/unmerged until the remaining device and independent security checks are reviewed. No production deployment or merge is authorized.
