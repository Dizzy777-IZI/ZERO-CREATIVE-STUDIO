# ZERO Video Workspace — v0.1

## Available now

The first video workspace is a browser-local, single-source-clip trimming foundation:

- Select one local MP4, WebM, Ogg, or QuickTime video.
- Load metadata and preview in a native browser video element.
- Set start and end points with bounded range controls.
- Preview the selected range.
- Export a trimmed WebM using `HTMLMediaElement.captureStream()` and `MediaRecorder` when the browser supports the required APIs and codecs.
- Revoke the local object URL on page exit and enforce a 500 MB source-file cap.

The source file is not uploaded. The implementation does not call fetch, XMLHttpRequest, WebSocket, or sendBeacon.

## Browser compatibility and limitations

This is not yet a multi-track editor. It does not provide clip sequencing, transitions, captions, keyframes, audio mixing, proxy media, frame-accurate codec-level cuts, or project-file persistence. Output format and audio-track availability depend on browser MediaRecorder and captureStream support. The current export records playback in real time, so a 60-second trim can take about 60 seconds to export. Browser-native recording can re-encode the clip and may change quality or codec.

If captureStream, MediaRecorder, or a supported WebM codec is unavailable, export is disabled with an explanatory status. Do not claim universal browser support.

## Performance and memory guardrails

- Source file limit: 500 MB.
- Media is previewed through the native video element rather than decoded into a full-resolution canvas.
- No frame arrays or full-file copies are created by the editor's JavaScript.
- Export is streamed by the browser's MediaRecorder event chunks; chunks are accumulated until stop, so very long exports can still consume substantial memory. Keep clips short and close the tab after export.
- A future version should write chunks incrementally to a file sink where supported and implement proxy previews, multi-clip timelines, and explicit audio controls.

## QA gates

Chromium end-to-end tests cover page loading, editor self-test, local AI model/WASM inference, mobile viewport layout, and video workspace startup. Actual device coverage, Safari/Firefox behavior, large-file stress tests, export quality, and audio sync remain separate manual QA requirements.
