# Audio Boost

Browser Guard includes a Volume Master-style tab audio tool in the popup.

It supports:

- Active-tab volume from 0% to 600%.
- Bass boost from 0 dB to 24 dB.
- Per-tab reset.
- Live slider updates after the active tab has been captured.
- Quick switching to tabs Chrome reports as audible.

The implementation uses Chrome tab capture plus an offscreen document. When you click Apply, the background service worker requests a captured audio stream for the active tab, passes the stream id to `src/audio/offscreen.html`, and the offscreen document routes the tab's mixed audio through Web Audio gain and lowshelf bass nodes before playing it back.

## Limits

Chrome does not provide a simple extension API for arbitrary per-tab output gain, so the extension has to capture the tab audio and replay the processed stream. This works on normal HTTP and HTTPS tabs and avoids page-player issues where audio is hidden behind cross-origin iframes or custom elements.

Chrome will show its tab-capture indicator while audio is being processed. Some protected pages, DRM media, Chrome internal pages, and extension pages may still block capture.
