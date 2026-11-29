# ZERO Photo Session Recovery

## Storage model

The photo editor can store one latest recovery session in the browser's IndexedDB database `zero-photo-recovery`, object store `sessions`, key `latest`. The record contains the original selected File/Blob, editor state (adjustments, transforms, crop, brush strokes, AI confidence bytes and mask settings), file name, and save timestamp.

Autosave is debounced after history snapshots and state restoration. On a later page load, the editor asks before restoring the local photo and edits. The editor exposes **Clear local recovery** to delete the stored record. This is browser-profile-local storage; it does not sync to an account or another device.

## Privacy and safety

- No network request is used for recovery.
- The source file and edit state remain in the browser's IndexedDB.
- The user can clear the recovery record from the editor.
- Browser storage can be evicted or unavailable (private browsing/quota restrictions); in that case recovery reports an error and normal editing/export remains available.
- The recovery store keeps only the latest session, not a versioned project library.
- The app does not guarantee recovery if the tab or browser process is killed before the debounce write completes.

## Performance limits

The source image remains subject to the editor's existing 30 MB and 24 MP limits. IndexedDB stores the original Blob and compact editor state; it does not store rendered preview canvases or duplicate full-resolution exports. AI confidence data is a compact byte array (at most the model's 256 × 256 mask). The save operation is asynchronous and debounced to avoid writing on every pointer movement.

## QA

The Chromium E2E suite opens a local PNG, edits it, waits for IndexedDB autosave, reloads the page, accepts the restore prompt, verifies the adjustment is restored, and clears the recovery record. Browser storage quotas and cross-browser eviction policies still vary.
