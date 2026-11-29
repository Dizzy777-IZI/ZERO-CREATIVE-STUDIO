# ZERO Prompt Edit Workspace — v0.1

## Purpose

The Prompt Edit page is a unified entry point for natural-language editing instructions across photo and video. It translates a deliberately small command grammar into settings accepted by the existing local editors.

## Supported commands

### Photo

- Brightness, contrast, and saturation: absolute values from 0–200%, e.g. `contrast to 112%`.
- Brightness, contrast, and saturation relative adjustments from the default 100%, e.g. `increase brightness by 15%`, `decrease saturation by 10%`.
- Warmth/temperature: -50 to +50, e.g. `warmth +8`.

The generated URL carries validated settings into Photo Studio. Values are applied to the existing controls; the user still selects the source image, reviews the edit, and exports manually.

### Video

- Trim range in seconds, e.g. `trim from 1.5 to 8 seconds`.
- Requires non-negative start, end greater than start, at least 0.1 seconds, and maximum end of 3600 seconds in the prompt parser.
- Video Studio applies the requested IN/OUT values only if the loaded clip duration contains the range. The user reviews and exports manually.

## Safety and capability boundary

- This is a deterministic browser-side parser, not an LLM, diffusion model, generative AI, or remote inference service.
- It does not remove objects, replace backgrounds, synthesize new image regions, generate video, create subtitles, mix audio, or perform commands outside the supported grammar.
- No media upload or inference request is made by the Prompt Edit page.
- Prompt values are validated and bounded before being passed to the editors.
- The original source file remains unchanged; the existing editors continue to control preview and export.
- Cloud AI and private server inference remain disabled under the Rp0/month constraint.

## Next implementation gates

1. Add a versioned JobManifest and local job history with queued/running/completed/failed/cancelled states.
2. Expand command coverage only when the destination editor can perform and test the requested operation.
3. Add photo/video preview thumbnails and revision comparison.
4. Integrate a genuinely capable model only after license, runtime, privacy, hardware, and zero-cost feasibility are verified. Never silently upload media or pretend a deterministic parser is generative AI.

## QA

The Chromium E2E suite checks prompt parsing for photo and video examples and verifies that the correct editor URLs receive the validated settings. It does not validate generative model inference.
