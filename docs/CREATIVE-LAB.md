# ZERO Creative Lab

## Available in this Preview

- Procedural generative artwork rendered in a browser canvas.
- Four visual systems: aurora flow, orbital geometry, topographic lines, and organic bloom.
- Four color palettes, adjustable detail density, and reproducible numeric seeds.
- PNG export generated locally with the Canvas API.
- A prompt composer for subject, art direction, lighting, composition, aspect ratio, and additional details.
- Copy-to-clipboard when the browser grants clipboard access.

## AI capability boundary

The prompt composer is a deterministic local template builder. It is not an LLM and does not generate text through model inference. The procedural canvas is algorithmic generative art, not a text-to-image diffusion model. Direct AI image synthesis is not connected in this release.

A genuine image-generation engine requires an approved model, runtime, device compatibility tests, model-license review, and memory/performance guardrails. Under the current Rp0 constraint, ZERO must not call paid APIs or silently upload prompts/media to third parties. A future local model integration must run on-device or on an explicitly approved private server and expose clear capability and privacy states.

## Privacy and performance

- No source image is required by this page.
- No network calls are made by `creative-lab.js`.
- Artwork is drawn to a 1200 × 900 canvas and exported as PNG.
- Complexity is bounded by the UI slider; the page does not allocate model weights or perform inference.
- The seed makes output reproducible for a given theme, palette, and complexity.

## QA

The browser E2E suite verifies page routing, canvas initialization, theme/seed interaction, and prompt composition. It does not verify any AI image model because none is connected.
