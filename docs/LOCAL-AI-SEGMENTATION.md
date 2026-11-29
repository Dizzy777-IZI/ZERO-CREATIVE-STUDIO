# ZERO Local AI Person Segmentation

## What it does

The Background panel can run **Detect person locally**. It uses the MediaPipe Image Segmenter task with Google's Selfie Segmenter model to produce an initial person/background confidence mask. The result is placed underneath the existing manual brush layer, so Add, Erase, Restore, Invert, Edge Feather, Undo, Redo, and transparent export continue to work.

The pinned Selfie Segmenter model exposes a single person-confidence channel in the real v1.2.3 browser run (mask index **0**). Some multi-class packaging variants can return separate confidence masks; when two are present, ZERO selects **person (index 1)** rather than **background (index 0)**. The worker therefore chooses index 1 only when multiple masks are returned and otherwise uses the single foreground/person mask at index 0.

This v1 model is specifically trained for people and portrait-style images. It is not a general object-removal model and should not be presented as detecting pets, vehicles, products, furniture, or arbitrary foreground objects.

## Privacy and network boundary

- The user must press **Detect person locally** before the AI runtime or model is requested.
- The browser starts the same-origin classic `/ai/segmenter.worker.js` dedicated worker.
- The selected image is rendered to a capped preview canvas and transferred to that same-origin worker using `ImageBitmap`.
- The worker performs inference locally with MediaPipe Tasks Vision using the CPU delegate.
- The only cross-origin downloads in this path are the pinned MediaPipe JS/WASM runtime and the pinned model file. Requests use GET, omit credentials, and send no photo bytes.
- The downloaded model is rejected unless its byte length and SHA-256 match the pinned values below.
- MediaPipe's published privacy notice says the task runs on-device and does not send input images to Google, but the SDK can send API usage/performance metrics. ZERO requires an explicit, per-page-session checkbox before loading the SDK or model. See the [MediaPipe privacy notice](https://developers.google.com/edge/mediapipe/solutions/privacy).
- ZERO's Content Security Policy only allows the pinned jsDelivr runtime and Google model host for cross-origin script/connect requests; other destinations are not allowlisted. The exact destinations and fields for MediaPipe metrics are not fully documented, so do not describe the integration as telemetry-free.
- Manual selection continues to work if the CDN, model download, WASM runtime, or AI initialization fails.

## Pinned dependencies and provenance

| Asset | Pinned source | Size / integrity |
|---|---|---|
| MediaPipe Tasks Vision JS | `@mediapipe/tasks-vision@1.2.3` via jsDelivr | Version-pinned; loaded only on user action |
| MediaPipe Tasks Vision WASM | Same package version, `/wasm` directory | Version-pinned; loaded only on user action |
| Selfie Segmenter model | Google MediaPipe model bucket, version `/1/` | 249,537 bytes |
| Model SHA-256 | `191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b` | Verified before task initialization |

Model URL:
`https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/1/selfie_segmenter.tflite`

Model source and metadata identify it as a 256 × 256 FP16 selfie/person segmentation model. The model is distributed under Apache License 2.0. MediaPipe Tasks Vision is also Apache License 2.0.

## Performance and memory

- The model itself is 249,537 bytes (~250 KB). The pinned MediaPipe 1.2.3 WASM runtime is much larger (the package's published WebAssembly artifacts are about 14.7 MB each); it is lazy-loaded only after explicit consent and a click on Detect person locally.
- First-use download size is therefore not limited to the 250 KB model and depends on which WASM binary the browser selects.
- Inference is isolated in a classic dedicated worker to avoid running the model synchronously on the editor's UI thread. This is intentional: MediaPipe's Emscripten WASM loader uses `importScripts`, which is unavailable in module workers; a real Chromium run exposed `ModuleFactory not set` with the module-worker approach.
- The inference input uses the editor's capped preview dimensions, not the original full-resolution file.
- The worker transfers a one-byte-per-pixel confidence map back to the editor.
- The editor stores the AI confidence map as a compact byte array and composites it with the manual vector brush layer.
- The model is cached in the worker for the current editor page. It is not loaded for users who never request AI detection.

## Operational notes

The security policy intentionally permits only the pinned runtime host and Google model host for this feature. Do not add broad remote origins, cloud inference endpoints, image uploads, analytics, or telemetry to this path without a separate privacy and security review.

The AI result is a starting selection, not a guaranteed perfect cutout. Refine hair, transparent objects, overlapping subjects, and difficult edges with the existing manual tools.

## Scope and verification status

This is a **browser-local editor capability**, not the separately managed Private Local-Inference Engine in the dual-engine architecture. It consumes the user's browser CPU/memory and requires first-use network downloads for the pinned runtime, WASM, and model. The image is processed inside the browser; MediaPipe usage/performance metrics may still be sent to Google after the user's explicit consent.

The source tests include Node VM simulations with a mocked MediaPipe runtime/model, including valid-mask conversion, resource disposal, and oversized-stream rejection. GitHub Actions and Wrangler dry-run passed for the current PR head. These checks do **not** verify a real browser download, CORS/CSP behavior, actual model execution, browser compatibility, or inference performance. Those remain Preview browser-QA gates.
